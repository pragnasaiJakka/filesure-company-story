/**
 * Pure, deterministic parsing and normalization utilities for MCA-style filings.
 * Zero mutation of source records: original objects are always preserved under `raw`.
 */

const UNIT_TO_INR = {
  rupee: 1,
  rupees: 1,
  inr: 1,
  thousand: 1e3,
  thousands: 1e3,
  lakh: 1e5,
  lakhs: 1e5,
  lac: 1e5,
  lacs: 1e5,
  crore: 1e7,
  crores: 1e7,
  cr: 1e7,
};

export const MAX_RECOMMENDED_CHARS = 2_000_000;
export const MAX_RENDERED_TABLE_ROWS = 40;

/**
 * Parse YYYY-MM-DD, DD/MM/YYYY, or DD-MM-YYYY safely into canonical ISO date.
 * Rejects impossible calendar dates (e.g. 2020-02-31).
 */
export function parseFilingDate(input) {
  if (typeof input !== "string" || !input.trim()) {
    return { iso: null, format: "missing", valid: false, raw: input ?? "" };
  }
  const s = input.trim();

  // ISO: YYYY-MM-DD
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const [, y, mo, d] = m.map(Number);
    if (isValidCalendarDate(y, mo, d)) {
      return { iso: `${m[1]}-${m[2]}-${m[3]}`, format: "ISO", valid: true, raw: s };
    }
    return { iso: null, format: "invalid-iso", valid: false, raw: s };
  }

  // Indian DMY: DD/MM/YYYY or DD-MM-YYYY
  m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (isValidCalendarDate(y, mo, d)) {
      return {
        iso: `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        format: "DMY",
        valid: true,
        raw: s,
      };
    }
    return { iso: null, format: "invalid-dmy", valid: false, raw: s };
  }

  // Fallback for ISO timestamps
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    const dt = new Date(parsed);
    const iso = dt.toISOString().slice(0, 10);
    return { iso, format: "other", valid: true, raw: s };
  }

  return { iso: null, format: "unrecognized", valid: false, raw: s };
}

function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Convert a financial year string like "2021-22" into its starting calendar year (2021).
 */
export function parseFinancialYearStart(fy) {
  if (typeof fy !== "string") return null;
  const m = fy.trim().match(/^(\d{4})[-–](\d{2,4})$/);
  return m ? Number(m[1]) : null;
}

export function formatFinancialYear(startYear) {
  const endShort = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}-${endShort}`;
}

export function getUnitMultiplier(unit) {
  if (typeof unit !== "string") return null;
  const key = unit.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(UNIT_TO_INR, key) ? UNIT_TO_INR[key] : null;
}

export function extractNumericId(id) {
  if (typeof id !== "string") return null;
  const m = id.match(/(\d+)$/);
  return m ? Number(m[1]) : null;
}

/**
 * Format an INR amount cleanly in Indian numbering ("lakhs" or "crores").
 */
export function formatMoney(inr, displayUnit = "lakhs", { signed = false, compact = false } = {}) {
  if (inr === null || inr === undefined || Number.isNaN(inr)) return "—";
  const sign = inr < 0 ? "−" : signed && inr > 0 ? "+" : "";
  const abs = Math.abs(inr);

  if (displayUnit === "crores") {
    const val = abs / 1e7;
    if (compact) return `${sign}₹${val >= 10 ? val.toFixed(1) : val.toFixed(2)} Cr`;
    return `${sign}₹${val.toFixed(2)} Cr`;
  }

  // Lakhs (default)
  const val = abs / 1e5;
  if (compact) return `${sign}₹${val >= 100 ? val.toFixed(0) : val.toFixed(1)} L`;
  return `${sign}₹${val.toLocaleString("en-IN", { minimumFractionDigits: val < 10 ? 2 : 1, maximumFractionDigits: 2 })} L`;
}

export function formatInrExact(inr) {
  if (inr === null || inr === undefined || Number.isNaN(inr)) return "—";
  const sign = inr < 0 ? "−" : "";
  return `${sign}₹${Math.abs(inr).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function formatDisplayDate(iso) {
  if (!iso) return "Unknown date";
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[m - 1]} ${y}`;
}

/**
 * Validate and parse raw JSON input safely. Never throws.
 */
export function parseRawInput(text) {
  if (typeof text !== "string" || !text.trim()) {
    return {
      ok: false,
      kind: "empty",
      title: "No filings data provided",
      message: "Paste a company filings JSON object or upload a .json file to generate its story, charts, and audit ledger.",
      payload: null,
    };
  }

  if (text.length > MAX_RECOMMENDED_CHARS) {
    return {
      ok: false,
      kind: "too_large",
      title: "Input exceeds safe browser limit",
      message: `This input is ${(text.length / 1e6).toFixed(2)} MB (limit: 2.00 MB). Trim older filings or split by financial year to keep analysis responsive.`,
      payload: null,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      kind: "invalid_json",
      title: "That doesn’t look like valid JSON",
      message: `Parser error: ${err.message}. Check for missing commas, quotes, or brackets.`,
      payload: null,
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      kind: "bad_schema",
      title: "Unexpected JSON shape",
      message: 'Expected a JSON object with { "company": "...", "filings": [ ... ] }. Arrays or plain text cannot be audited directly.',
      payload: null,
    };
  }

  if (!Array.isArray(parsed.filings)) {
    return {
      ok: false,
      kind: "bad_schema",
      title: 'Missing "filings" array',
      message: 'Your JSON object parsed fine, but it does not contain a "filings" array of filing records.',
      payload: null,
    };
  }

  if (parsed.filings.length === 0) {
    return {
      ok: false,
      kind: "empty_filings",
      title: "No filings found for this company",
      message: `"${parsed.company || "This company"}" has an empty filings list (0 records). Upload a dataset with at least one filing to build a timeline.`,
      payload: parsed,
    };
  }

  return {
    ok: true,
    kind: "valid",
    title: "Valid filings JSON",
    message: `Loaded ${parsed.filings.length} filing records.`,
    payload: parsed,
  };
}

/**
 * Normalize every filing record without mutating the source object.
 */
export function normalizeFilings(payload) {
  const company = typeof payload.company === "string" && payload.company.trim()
    ? payload.company.trim()
    : "Unnamed Company";
  const note = typeof payload.note === "string" ? payload.note.trim() : "";

  const records = payload.filings.map((raw, index) => {
    const safeRaw = raw && typeof raw === "object" ? raw : {};
    const dateInfo = parseFilingDate(safeRaw.filed);
    const form = typeof safeRaw.form === "string" && safeRaw.form.trim() ? safeRaw.form.trim() : "Unknown form";
    const id = typeof safeRaw.id === "string" && safeRaw.id.trim() ? safeRaw.id.trim() : `ROW-${index + 1}`;
    const fy = typeof safeRaw.financial_year === "string" && safeRaw.financial_year.trim()
      ? safeRaw.financial_year.trim()
      : null;

    const unitRaw = typeof safeRaw.unit === "string" ? safeRaw.unit.trim() : null;
    const mult = getUnitMultiplier(unitRaw);
    const hasRevenue = typeof safeRaw.revenue === "number" && Number.isFinite(safeRaw.revenue);
    const hasProfit = typeof safeRaw.profit === "number" && Number.isFinite(safeRaw.profit);

    const revenueInr = hasRevenue && mult ? safeRaw.revenue * mult : null;
    const profitInr = hasProfit && mult ? safeRaw.profit * mult : null;

    return {
      rowIndex: index,
      id,
      idNum: extractNumericId(id),
      form,
      category: classifyForm(form),
      filedIso: dateInfo.iso,
      filedFormat: dateInfo.format,
      filedValid: dateInfo.valid,
      filedRaw: dateInfo.raw,
      fy,
      fyStart: parseFinancialYearStart(fy),
      unitRaw,
      revenueRaw: hasRevenue ? safeRaw.revenue : null,
      profitRaw: hasProfit ? safeRaw.profit : null,
      revenueInr,
      profitInr,
      capitalInr: typeof safeRaw.capital_inr === "number" ? safeRaw.capital_inr : null,
      raisedInr: typeof safeRaw.raised_inr === "number" ? safeRaw.raised_inr : null,
      amountInr: typeof safeRaw.amount_inr === "number" ? safeRaw.amount_inr : null,
      shares: typeof safeRaw.shares === "number" ? safeRaw.shares : null,
      shareholders: typeof safeRaw.shareholders === "number" ? safeRaw.shareholders : null,
      directors: Array.isArray(safeRaw.directors) ? safeRaw.directors.filter(Boolean) : [],
      personName: typeof safeRaw.name === "string" ? safeRaw.name.trim() : null,
      lender: typeof safeRaw.lender === "string" ? safeRaw.lender.trim() : null,
      note: typeof safeRaw.note === "string" ? safeRaw.note.trim() : null,
      status: "active", // active | duplicate | superseded
      flags: [],
      suspectUnitInr: null,
      raw: safeRaw,
    };
  });

  return { company, note, records, isLargeDataset: records.length > 50 };
}

function classifyForm(form) {
  const f = form.toLowerCase();
  if (f.includes("account")) return "financials";
  if (f.includes("annual return")) return "compliance";
  if (f.includes("incorporation") || f.includes("director") || f.includes("share")) return "people_equity";
  if (f.includes("loan") || f.includes("charge")) return "debt";
  return "other";
}
