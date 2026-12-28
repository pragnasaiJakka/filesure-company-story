/**
 * Builds the 60-second executive narrative, KPIs, and year-by-year timeline
 * for both "as_filed" and "adjusted" views.
 */

import { formatFinancialYear, formatInrExact, formatMoney } from "./normalizer.js";

export function buildCompanyModel(normalized, audit, { mode = "as_filed", displayUnit = "lakhs" } = {}) {
  const { company, note, records, isLargeDataset } = normalized;
  const { officialAccounts, findings, counts, healthScore } = audit;

  // Determine FY span
  const fyStarts = officialAccounts.map((a) => a.fyStart);
  const minFy = fyStarts.length ? Math.min(...fyStarts) : null;
  const maxFy = fyStarts.length ? Math.max(...fyStarts) : null;

  // Map accounts rows with effective values based on mode ("as_filed" vs "adjusted")
  const accountsSeries = [];
  if (minFy !== null && maxFy !== null) {
    const byStart = new Map(officialAccounts.map((a) => [a.fyStart, a]));
    for (let y = minFy; y <= maxFy; y++) {
      const r = byStart.get(y);
      if (!r) {
        accountsSeries.push({
          fy: formatFinancialYear(y),
          fyStart: y,
          missing: true,
          revenueInr: null,
          profitInr: null,
          marginPct: null,
          adjusted: false,
          record: null,
        });
        continue;
      }
      const isAdjusted = mode === "adjusted" && Boolean(r.suspectUnitInr);
      const rev = isAdjusted ? r.suspectUnitInr.revenueInr : r.revenueInr;
      const prof = isAdjusted ? r.suspectUnitInr.profitInr : r.profitInr;
      const margin = rev && rev !== 0 ? (prof / rev) * 100 : null;
      accountsSeries.push({
        fy: r.fy,
        fyStart: y,
        missing: false,
        revenueInr: rev,
        profitInr: prof,
        marginPct: margin,
        adjusted: isAdjusted,
        suspect: Boolean(r.suspectUnitInr),
        record: r,
      });
    }
  }

  const validPoints = accountsSeries.filter((p) => !p.missing && p.revenueInr !== null);
  const firstAcct = validPoints[0] || null;
  const latestAcct = validPoints[validPoints.length - 1] || null;
  const prevAcct = validPoints.length >= 2 ? validPoints[validPoints.length - 2] : null;

  const multiple =
    firstAcct && latestAcct && firstAcct.revenueInr > 0
      ? latestAcct.revenueInr / firstAcct.revenueInr
      : null;

  const spanYears = firstAcct && latestAcct ? latestAcct.fyStart - firstAcct.fyStart : 0;
  const cagr =
    multiple && spanYears > 0 ? (Math.pow(multiple, 1 / spanYears) - 1) * 100 : null;

  const yoyRevPct =
    latestAcct && prevAcct && prevAcct.revenueInr > 0
      ? ((latestAcct.revenueInr - prevAcct.revenueInr) / prevAcct.revenueInr) * 100
      : null;

  // Incorporation, governance & debt facts
  const incorp = records.find((r) => r.form.toLowerCase().includes("incorporation"));
  const activeDirectors = new Set(incorp?.directors || []);
  const directorEvents = records
    .filter((r) => r.form.toLowerCase().includes("director") && r.personName)
    .sort((a, b) => (a.filedIso || "").localeCompare(b.filedIso || ""));
  for (const e of directorEvents) {
    if (e.form.toLowerCase().includes("left")) activeDirectors.delete(e.personName);
    if (e.form.toLowerCase().includes("joined")) activeDirectors.add(e.personName);
  }

  const allotments = records.filter((r) => r.form.toLowerCase().includes("share allotment"));
  const totalRaisedInr = allotments.reduce((acc, r) => acc + (r.raisedInr || 0), 0);

  // Executive 60-second summary sentences
  const bullets = [];
  if (incorp) {
    bullets.push(
      `Incorporated on ${incorp.filedIso} with ${formatInrExact(incorp.capitalInr)} paid-up capital and founding directors ${(incorp.directors || []).join(" & ") || "listed on record"}.`
    );
  }
  if (firstAcct && latestAcct) {
    bullets.push(
      `Revenue grew from ${formatMoney(firstAcct.revenueInr, displayUnit)} (FY ${firstAcct.fy}) to ${formatMoney(latestAcct.revenueInr, displayUnit)} (FY ${latestAcct.fy})` +
        (multiple ? ` — a ${multiple.toFixed(1)}× expansion${cagr ? ` (${cagr.toFixed(0)}% CAGR)` : ""}.` : ".")
    );
    const turnedText =
      firstAcct.profitInr < 0 && latestAcct.profitInr > 0
        ? `Swung from a ${formatMoney(firstAcct.profitInr, displayUnit)} loss to a ${formatMoney(latestAcct.profitInr, displayUnit)} profit`
        : `Latest net profit is ${formatMoney(latestAcct.profitInr, displayUnit)}`;
    bullets.push(`${turnedText} (${latestAcct.marginPct !== null ? `${latestAcct.marginPct.toFixed(1)}%` : "—"} margin).`);
  }
  if (counts.critical > 0 || counts.gap > 0) {
    bullets.push(
      `Audit caught ${findings.length} data issues (${counts.critical} critical, ${counts.warning} warning, ${counts.gap} gap) — review before relying on FY 2023–24 or loan dates.`
    );
  }

  // Year-by-year timeline events (by calendar year, plus explicit missing FY 2020-21 gap card)
  const timelineGroups = new Map();
  const pushToYear = (year, item) => {
    if (!timelineGroups.has(year)) timelineGroups.set(year, []);
    timelineGroups.get(year).push(item);
  };

  for (const r of records) {
    const yearKey = r.filedIso ? Number(r.filedIso.slice(0, 4)) : (r.fyStart || 0);
    pushToYear(yearKey, { kind: "record", record: r, sortDate: r.filedIso || "9999-99-99" });
  }

  // Insert explicit missing Accounts gap cards in the FY end year (e.g. FY 2020-21 -> 2021)
  for (const pt of accountsSeries) {
    if (pt.missing) {
      pushToYear(pt.fyStart + 1, {
        kind: "missing_accounts",
        fy: pt.fy,
        sortDate: `${pt.fyStart + 1}-10-15`,
      });
    }
  }

  const timeline = [...timelineGroups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, items]) => ({
      year,
      items: items.sort((a, b) => a.sortDate.localeCompare(b.sortDate)),
    }));

  return {
    company,
    note,
    isLargeDataset,
    mode,
    displayUnit,
    records,
    accountsSeries,
    validPoints,
    kpis: {
      latestRevenue: latestAcct?.revenueInr ?? null,
      latestFy: latestAcct?.fy ?? null,
      latestProfit: latestAcct?.profitInr ?? null,
      latestMargin: latestAcct?.marginPct ?? null,
      multiple,
      cagr,
      yoyRevPct,
      healthScore,
      totalFilings: records.length,
      totalIssues: findings.length,
      criticalCount: counts.critical,
      activeDirectors: [...activeDirectors],
      totalRaisedInr,
    },
    findings,
    counts,
    bullets,
    timeline,
  };
}
