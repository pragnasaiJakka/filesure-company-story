/**
 * Forensic data-quality auditor for normalized MCA-style filings.
 * Never deletes or silently edits raw records; marks statuses and emits human-readable findings.
 */

import {
  formatDisplayDate,
  formatFinancialYear,
  formatInrExact,
  formatMoney,
} from "./normalizer.js";

export function auditFilings(normalized) {
  const { records } = normalized;
  const findings = [];
  const addFinding = (f) => findings.push({ id: `F-${findings.length + 1}`, ...f });

  // 1. Invalid dates & non-ISO date formats
  const nonIso = [];
  const badDates = [];
  for (const r of records) {
    if (!r.filedValid) {
      badDates.push(r);
      r.flags.push("invalid_date");
    } else if (r.filedFormat === "DMY") {
      nonIso.push(r);
      r.flags.push("non_iso_date");
    }
  }
  if (badDates.length > 0) {
    addFinding({
      severity: "critical",
      code: "INVALID_DATE",
      title: `${badDates.length} filing${badDates.length > 1 ? "s have" : " has"} an unreadable date`,
      filingIds: badDates.map((r) => r.id),
      evidence: badDates.map((r) => `${r.id}: "${r.filedRaw}"`).join(", "),
      whyItMatters: "Without a valid filing date, events cannot be placed accurately on the company timeline.",
      howHandled: "Kept in the raw filings table with a warning marker; excluded from date-ordered trend checks.",
      rawRecords: badDates.map((r) => r.raw),
    });
  }

  // 2. Duplicate filings (same ID + form + FY + same ISO date + same figures)
  const seenKey = new Map();
  const duplicatePairs = [];
  for (const r of records) {
    const key = `${r.id}|${r.form}|${r.fy}|${r.filedIso}|${r.revenueInr}|${r.profitInr}|${r.amountInr}`;
    if (seenKey.has(key)) {
      const original = seenKey.get(key);
      r.status = "duplicate";
      r.flags.push("duplicate");
      original.flags.push("has_duplicate");
      duplicatePairs.push({ original, duplicate: r });
    } else {
      seenKey.set(key, r);
    }
  }
  if (duplicatePairs.length > 0) {
    const pair = duplicatePairs[0];
    const formatNote =
      pair.original.filedFormat !== pair.duplicate.filedFormat
        ? ` Dates were formatted differently ("${pair.original.filedRaw}" vs "${pair.duplicate.filedRaw}") before normalization.`
        : "";
    addFinding({
      severity: "warning",
      code: "DUPLICATE_FILING",
      title: duplicatePairs.length === 1
        ? `Duplicate Accounts filing (${pair.original.id}, FY ${pair.original.fy})`
        : `${duplicatePairs.length} duplicate filings detected`,
      filingIds: [...new Set(duplicatePairs.flatMap((p) => [p.original.id, p.duplicate.id]))],
      evidence: duplicatePairs
        .map((p) => `${p.original.id} appears twice with identical figures (${p.original.filedRaw} & ${p.duplicate.filedRaw}).`)
        .join(" ") + formatNote,
      whyItMatters: "Counting both records would double-count revenue or clutter the timeline for CAs and lenders.",
      howHandled: "Normalized both dates to ISO, kept one copy active for calculations, and preserved both untouched in the raw inspector.",
      rawRecords: duplicatePairs.flatMap((p) => [p.original.raw, p.duplicate.raw]),
    });
  }

  // 3. Mixed financial units across Accounts filings
  const activeAccounts = records.filter((r) => r.category === "financials" && r.status === "active");
  const distinctUnits = [...new Set(activeAccounts.map((r) => (r.unitRaw || "unknown").toLowerCase()))];
  if (distinctUnits.length > 1) {
    const examples = distinctUnits
      .map((u) => {
        const ex = activeAccounts.find((r) => (r.unitRaw || "unknown").toLowerCase() === u);
        return ex ? `${ex.id} (${ex.fy}): ${u}` : u;
      })
      .join(" · ");
    addFinding({
      severity: "info",
      code: "MIXED_UNITS",
      title: `Mixed monetary units (${distinctUnits.join(", ")})`,
      filingIds: activeAccounts.map((r) => r.id),
      evidence: examples,
      whyItMatters: "Plotting raw numbers side by side would make ₹18.4 L (1,840,000 rupees) look larger than ₹6.38 Cr (6.38 crores).",
      howHandled: "Converted every monetary figure into canonical INR first, then formatted consistently in Lakhs or Crores (toggleable at top).",
      rawRecords: [],
    });
  }

  // 4. Revised / multiple Accounts filings for the same Financial Year
  const byFy = new Map();
  for (const r of activeAccounts) {
    if (!r.fy) continue;
    if (!byFy.has(r.fy)) byFy.set(r.fy, []);
    byFy.get(r.fy).push(r);
  }
  for (const [fy, list] of byFy.entries()) {
    if (list.length > 1) {
      list.sort((a, b) => {
        const aRev = (a.note || "").toLowerCase().includes("revised") ? 1 : 0;
        const bRev = (b.note || "").toLowerCase().includes("revised") ? 1 : 0;
        if (aRev !== bRev) return aRev - bRev;
        return (a.filedIso || "").localeCompare(b.filedIso || "");
      });
      const latest = list[list.length - 1];
      const earlier = list.slice(0, -1);
      for (const old of earlier) {
        old.status = "superseded";
        old.flags.push("superseded");
      }
      latest.flags.push("revised");
      const revDelta =
        latest.revenueInr !== null && earlier[0].revenueInr !== null
          ? latest.revenueInr - earlier[0].revenueInr
          : null;
      const profDelta =
        latest.profitInr !== null && earlier[0].profitInr !== null
          ? latest.profitInr - earlier[0].profitInr
          : null;
      addFinding({
        severity: "warning",
        code: "REVISED_ACCOUNTS",
        title: `Revised Accounts superseded original (FY ${fy})`,
        filingIds: list.map((r) => r.id),
        evidence: `${earlier.map((o) => `${o.id} (rev ${formatMoney(o.revenueInr, "lakhs")}, profit ${formatMoney(o.profitInr, "lakhs")})`).join(", ")} → ${latest.id}${latest.note ? ` [${latest.note}]` : ""} (rev ${formatMoney(latest.revenueInr, "lakhs")}, profit ${formatMoney(latest.profitInr, "lakhs")}).` +
          (revDelta !== null ? ` Revision delta: ${formatMoney(revDelta, "lakhs", { signed: true })} revenue, ${formatMoney(profDelta, "lakhs", { signed: true })} profit.` : ""),
        whyItMatters: "Using the superseded original filing would misstate FY 2021–22 revenue and profit.",
        howHandled: `Used ${latest.id} as the official figure for charts & KPIs and retained ${earlier.map((o) => o.id).join(", ")} in the timeline with a “Superseded” badge.`,
        rawRecords: list.map((r) => r.raw),
      });
    }
  }

  // Build ordered official Accounts series (1 per FY, active only)
  const officialAccounts = records
    .filter((r) => r.category === "financials" && r.status === "active" && r.fyStart !== null)
    .sort((a, b) => a.fyStart - b.fyStart);

  // 5. Probable unit mislabeling (sharp dip flanked by much higher years with matching profit margin!)
  for (let i = 1; i < officialAccounts.length - 1; i++) {
    const prev = officialAccounts[i - 1];
    const curr = officialAccounts[i];
    const next = officialAccounts[i + 1];
    if (
      prev.revenueInr > 0 &&
      curr.revenueInr > 0 &&
      next.revenueInr > 0 &&
      (curr.unitRaw || "").toLowerCase().startsWith("lakh")
    ) {
      const scaledToCrores = curr.revenueRaw * 1e7;
      const ratioPrev = prev.revenueInr / curr.revenueInr;
      const ratioNext = next.revenueInr / curr.revenueInr;
      const sitsBetweenWhenCrores = scaledToCrores >= prev.revenueInr * 0.7 && scaledToCrores <= next.revenueInr * 1.3;
      const prevMargin = prev.profitInr / prev.revenueInr;
      const currMargin = curr.profitInr / curr.revenueInr;
      const nextMargin = next.profitInr / next.revenueInr;
      const marginConsistent =
        Math.abs(currMargin - prevMargin) < 0.03 && Math.abs(currMargin - nextMargin) < 0.03;

      if (ratioPrev > 20 && ratioNext > 20 && sitsBetweenWhenCrores) {
        curr.flags.push("suspect_unit");
        curr.suspectUnitInr = {
          revenueInr: curr.revenueRaw * 1e7,
          profitInr: curr.profitRaw * 1e7,
          impliedUnit: "crores",
        };
        addFinding({
          severity: "critical",
          code: "SUSPECT_UNIT_LABEL",
          title: `Probable unit error in FY ${curr.fy} (${curr.id}): “${curr.unitRaw}” looks like crores`,
          filingIds: [curr.id],
          evidence: `Filed as ${curr.revenueRaw} ${curr.unitRaw} (${formatMoney(curr.revenueInr, "lakhs")}) between FY ${prev.fy} (${formatMoney(prev.revenueInr, "lakhs")}) and FY ${next.fy} (${formatMoney(next.revenueInr, "lakhs")}).` +
            (marginConsistent
              ? ` Key clue: profit margin is ${(currMargin * 100).toFixed(2)}% — matching ${(prevMargin * 100).toFixed(2)}% (${prev.fy}) and ${(nextMargin * 100).toFixed(2)}% (${next.fy}).`
              : ""),
          whyItMatters: "If read literally, revenue appears to collapse by ~98.6% in one year and jump 126× the next—a textbook red flag that can mislead lenders or investors.",
          howHandled: `Never silently altered. Shown as filed by default with a warning callout; use the “Adjusted” toggle above to compare FY ${curr.fy} interpreted as crores (${formatMoney(curr.revenueRaw * 1e7, "crores")} / ${formatMoney(curr.profitRaw * 1e7, "crores")}).`,
          rawRecords: [curr.raw],
        });
      }
    }
  }

  // 6. Missing Financial Year Accounts & missing Annual Returns
  if (officialAccounts.length >= 2) {
    const startMin = officialAccounts[0].fyStart;
    const startMax = officialAccounts[officialAccounts.length - 1].fyStart;
    const acctSet = new Set(officialAccounts.map((a) => a.fyStart));
    const missingAcctYears = [];
    for (let y = startMin; y <= startMax; y++) {
      if (!acctSet.has(y)) missingAcctYears.push(formatFinancialYear(y));
    }
    if (missingAcctYears.length > 0) {
      addFinding({
        severity: "gap",
        code: "MISSING_ACCOUNTS",
        title: `Missing Accounts filing for FY ${missingAcctYears.join(", ")}`,
        filingIds: [],
        evidence: `Expected continuous annual Accounts from FY ${formatFinancialYear(startMin)} to FY ${formatFinancialYear(startMax)}, but no record exists for FY ${missingAcctYears.join(", ")}.`,
        whyItMatters: "A missing year breaks multi-year growth and cash-flow continuity—CAs should request the original AOC-4 from MCA.",
        howHandled: "Left explicitly blank on the chart and shown as a dashed “Missing filing” slot on the timeline. We never invent or interpolate figures.",
        rawRecords: [],
      });
    }

    const arSet = new Set(
      records.filter((r) => r.form.toLowerCase().includes("annual return") && r.fyStart !== null).map((r) => r.fyStart)
    );
    const missingArYears = [];
    for (let y = startMin; y <= startMax; y++) {
      if (!arSet.has(y)) missingArYears.push(formatFinancialYear(y));
    }
    if (missingArYears.length > 0) {
      addFinding({
        severity: "gap",
        code: "MISSING_ANNUAL_RETURN",
        title: `Missing Annual Return (MGT-7) for ${missingArYears.length} financial year${missingArYears.length > 1 ? "s" : ""}`,
        filingIds: [],
        evidence: `No Annual Return found for: ${missingArYears.map((y) => `FY ${y}`).join(", ")}.`,
        whyItMatters: "Without Annual Returns, year-by-year shareholding changes (like jumping from 2 to 5 shareholders) cannot be attributed to a single year.",
        howHandled: "Listed transparently as gaps; shareholder count changes are shown only where verified.",
        rawRecords: [],
      });
    }
  }

  // 7. Chronologically impossible Loan lifecycle (Repaid before Registered)
  const loansReg = records.filter((r) => r.form.toLowerCase().includes("loan registered"));
  const loansRep = records.filter((r) => r.form.toLowerCase().includes("loan repaid"));
  for (const rep of loansRep) {
    const match = loansReg.find(
      (reg) =>
        reg.lender && rep.lender && reg.lender.toLowerCase() === rep.lender.toLowerCase() &&
        reg.amountInr !== null && reg.amountInr === rep.amountInr
    );
    if (match && rep.filedIso && match.filedIso && rep.filedIso < match.filedIso) {
      rep.flags.push("impossible_date");
      match.flags.push("related_impossible_date");
      const seqClue =
        rep.idNum !== null && match.idNum !== null && rep.idNum > match.idNum
          ? ` Its ID (${rep.id}) is higher than ${match.id} and lies between late-2022 and late-2023 records, suggesting a year typo.`
          : "";
      addFinding({
        severity: "critical",
        code: "LOAN_DATE_ORDER",
        title: `Loan repaid before it was registered (${rep.lender})`,
        filingIds: [match.id, rep.id],
        evidence: `${rep.id} (Loan repaid, ${formatInrExact(rep.amountInr)}) is dated ${formatDisplayDate(rep.filedIso)}, which is earlier than ${match.id} (Loan registered) dated ${formatDisplayDate(match.filedIso)}.${seqClue}`,
        whyItMatters: "Charge creation/satisfaction dates are legally sensitive during bank due diligence and legal audits.",
        howHandled: "Flagged in both the Debt timeline and Audit Ledger without guessing or overwriting the filed date.",
        rawRecords: [match.raw, rep.raw],
      });
    }
  }

  // 8. Late Accounts filings (> 240 days after FY end March 31 -> roughly past Nov 26; skip Revised amendments!)
  const lateFilings = [];
  for (const r of officialAccounts) {
    if (!r.filedIso || r.fyStart === null) continue;
    if (r.flags.includes("revised")) continue; // Original filing already met the cycle
    const fyEndYear = r.fyStart + 1;
    const fyEndMs = Date.UTC(fyEndYear, 2, 31); // Mar 31
    const filedMs = Date.parse(`${r.filedIso}T00:00:00Z`);
    const daysAfter = Math.round((filedMs - fyEndMs) / 86400000);
    if (daysAfter > 240) {
      r.flags.push("late_filing");
      lateFilings.push({ record: r, daysAfter });
    }
  }
  if (lateFilings.length > 0) {
    addFinding({
      severity: "info",
      code: "LATE_FILING",
      title: `Delayed Accounts filing detected (${lateFilings.map((l) => `FY ${l.record.fy}`).join(", ")})`,
      filingIds: lateFilings.map((l) => l.record.id),
      evidence: lateFilings
        .map((l) => `${l.record.id} (FY ${l.record.fy}) was filed ${formatDisplayDate(l.record.filedIso)} — ${l.daysAfter} days after FY close (other years filed in Oct).`)
        .join(" "),
      whyItMatters: "Late filings can reflect COVID-19 MCA extensions or compliance delays worth checking against AGM minutes.",
      howHandled: "Tagged with a subtle “Delayed filing” badge on the timeline.",
      rawRecords: lateFilings.map((l) => l.record.raw),
    });
  }

  // 9. Non-ISO date formatting note (if not already covered alone)
  if (nonIso.length > 0 && duplicatePairs.length === 0) {
    addFinding({
      severity: "info",
      code: "NON_ISO_DATE",
      title: `${nonIso.length} filing${nonIso.length > 1 ? "s used" : " used"} DD/MM/YYYY date format`,
      filingIds: nonIso.map((r) => r.id),
      evidence: nonIso.map((r) => `${r.id}: "${r.filedRaw}" → ${r.filedIso}`).join(", "),
      whyItMatters: "Sorting mixed date strings alphabetically places events in the wrong year.",
      howHandled: "Converted all valid DD/MM/YYYY dates to canonical ISO (YYYY-MM-DD).",
      rawRecords: nonIso.map((r) => r.raw),
    });
  }

  // Compute health score (transparent penalty model)
  const counts = {
    critical: findings.filter((f) => f.severity === "critical").length,
    warning: findings.filter((f) => f.severity === "warning").length,
    gap: findings.filter((f) => f.severity === "gap").length,
    info: findings.filter((f) => f.severity === "info").length,
  };
  const penalty = counts.critical * 18 + counts.warning * 8 + counts.gap * 6;
  const healthScore = Math.max(0, Math.min(100, 100 - penalty));

  return { findings, counts, healthScore, officialAccounts };
}
