import {
  formatDisplayDate,
  formatInrExact,
  formatMoney,
  MAX_RENDERED_TABLE_ROWS,
  normalizeFilings,
  parseRawInput,
} from "./lib/normalizer.js";
import { auditFilings } from "./lib/auditor.js";
import { buildCompanyModel } from "./lib/story.js";
import { renderMarginChart, renderRevenueProfitChart } from "./components/charts.js";

const state = {
  rawText: "",
  sampleData: null,
  parseResult: null,
  normalized: null,
  audit: null,
  mode: "as_filed",       // "as_filed" | "adjusted"
  displayUnit: "lakhs",   // "lakhs" | "crores"
  timelineFilter: "all",  // all | financials | people_equity | debt | flagged
  searchQuery: "",
  tablePage: 1,
};

const els = {
  root: document.getElementById("appRoot"),
  btnAsFiled: document.getElementById("btnAsFiled"),
  btnAdjusted: document.getElementById("btnAdjusted"),
  btnLakhs: document.getElementById("btnLakhs"),
  btnCrores: document.getElementById("btnCrores"),
  btnToggleTester: document.getElementById("btnToggleTester"),
  btnCloseTester: document.getElementById("btnCloseTester"),
  testerPanel: document.getElementById("testerPanel"),
  jsonInput: document.getElementById("jsonInput"),
  fileInput: document.getElementById("fileInput"),
  btnAnalyze: document.getElementById("btnAnalyze"),
  drawer: document.getElementById("rawDrawer"),
  drawerBackdrop: document.getElementById("drawerBackdrop"),
  drawerTitle: document.getElementById("drawerTitle"),
  drawerMeta: document.getElementById("drawerMeta"),
  drawerJson: document.getElementById("drawerJson"),
  drawerClose: document.getElementById("drawerClose"),
};

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function init() {
  bindEvents();
  try {
    const res = await fetch("./data/filings.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    state.sampleData = text;
    els.jsonInput.value = text;
    loadRawText(text);
  } catch (err) {
    state.parseResult = {
      ok: false,
      kind: "load_error",
      title: "Could not load sample filings.json",
      message: `Fetch error: ${err.message}. Open "Test Custom JSON" above to paste or upload a JSON file directly.`,
    };
    render();
  }
}

function loadRawText(text) {
  state.rawText = text;
  state.tablePage = 1;
  state.timelineFilter = "all";
  state.searchQuery = "";
  const parsed = parseRawInput(text);
  state.parseResult = parsed;

  if (!parsed.ok) {
    state.normalized = null;
    state.audit = null;
  } else {
    state.normalized = normalizeFilings(parsed.payload);
    state.audit = auditFilings(state.normalized);
  }
  render();
}

function generateStressJson() {
  const filings = [
    {
      id: "S9000",
      form: "Incorporation",
      filed: "1995-04-01",
      financial_year: null,
      directors: ["Ananya Iyer", "Rohan Kulkarni"],
      capital_inr: 500000,
    },
  ];
  for (let i = 0; i < 499; i++) {
    const yr = 1996 + Math.floor(i / 20);
    const fy = `${yr}-${String((yr + 1) % 100).padStart(2, "0")}`;
    const mo = String((i % 12) + 1).padStart(2, "0");
    const day = String((i % 27) + 1).padStart(2, "0");
    if (i % 20 === 0) {
      filings.push({
        id: `S${9001 + i}`,
        form: "Accounts",
        filed: `${yr + 1}-10-28`,
        financial_year: fy,
        unit: i % 40 === 0 ? "lakhs" : "crores",
        revenue: i % 40 === 0 ? +(120 + i * 2.5).toFixed(1) : +(1.2 + i * 0.025).toFixed(2),
        profit: i % 40 === 0 ? +(10 + i * 0.2).toFixed(1) : +(0.1 + i * 0.002).toFixed(2),
      });
    } else if (i % 7 === 0) {
      filings.push({
        id: `S${9001 + i}`,
        form: "Annual return",
        filed: `${yr}-${mo}-${day}`,
        financial_year: fy,
        shareholders: 2 + (i % 9),
      });
    } else {
      filings.push({
        id: `S${9001 + i}`,
        form: "Director note",
        filed: `${yr}-${mo}-${day}`,
        financial_year: null,
        name: `Director #${(i % 12) + 1}`,
      });
    }
  }
  return JSON.stringify(
    {
      note: "Synthetic 500-record stress test to verify pagination and performance.",
      company: "LongForm StressTest Industries Pvt Ltd",
      filings,
    },
    null,
    2
  );
}

function bindEvents() {
  els.btnAsFiled.addEventListener("click", () => {
    state.mode = "as_filed";
    syncToggleUI();
    render();
  });
  els.btnAdjusted.addEventListener("click", () => {
    state.mode = "adjusted";
    syncToggleUI();
    render();
  });
  els.btnLakhs.addEventListener("click", () => {
    state.displayUnit = "lakhs";
    syncToggleUI();
    render();
  });
  els.btnCrores.addEventListener("click", () => {
    state.displayUnit = "crores";
    syncToggleUI();
    render();
  });

  els.btnToggleTester.addEventListener("click", () => {
    els.testerPanel.classList.toggle("hidden");
  });
  els.btnCloseTester.addEventListener("click", () => {
    els.testerPanel.classList.add("hidden");
  });

  els.btnAnalyze.addEventListener("click", () => {
    loadRawText(els.jsonInput.value);
    els.testerPanel.classList.add("hidden");
  });

  els.testerPanel.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-preset]");
    if (!btn) return;
    const preset = btn.dataset.preset;
    if (preset === "sample" && state.sampleData) els.jsonInput.value = state.sampleData;
    if (preset === "empty") els.jsonInput.value = "";
    if (preset === "empty_filings") {
      els.jsonInput.value = JSON.stringify({ company: "NewCorp Private Limited", filings: [] }, null, 2);
    }
    if (preset === "invalid") {
      els.jsonInput.value = '{ "company": "Broken JSON", "filings": [ { "id": "S1", "revenue": } ]';
    }
    if (preset === "long") els.jsonInput.value = generateStressJson();
    loadRawText(els.jsonInput.value);
  });

  els.fileInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      els.jsonInput.value = content;
      loadRawText(content);
      els.testerPanel.classList.add("hidden");
    };
    reader.readAsText(file);
  });

  els.drawerClose.addEventListener("click", closeDrawer);
  els.drawerBackdrop.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });
}

function syncToggleUI() {
  els.btnAsFiled.classList.toggle("active", state.mode === "as_filed");
  els.btnAdjusted.classList.toggle("active", state.mode === "adjusted");
  els.btnAdjusted.classList.toggle("warn-active", state.mode === "adjusted");
  els.btnLakhs.classList.toggle("active", state.displayUnit === "lakhs");
  els.btnCrores.classList.toggle("active", state.displayUnit === "crores");
}

function openDrawer(title, meta, rawObj) {
  els.drawerTitle.textContent = title;
  els.drawerMeta.textContent = meta;
  els.drawerJson.textContent = JSON.stringify(rawObj, null, 2);
  els.drawer.classList.add("open");
  els.drawerBackdrop.classList.add("open");
  els.drawer.setAttribute("aria-hidden", "false");
}

function closeDrawer() {
  els.drawer.classList.remove("open");
  els.drawerBackdrop.classList.remove("open");
  els.drawer.setAttribute("aria-hidden", "true");
}

function describeRecord(r, model) {
  const f = r.form.toLowerCase();
  if (f.includes("incorporation")) {
    return `Paid-up capital: <strong>${formatInrExact(r.capitalInr)}</strong> · Founding directors: <strong>${esc(r.directors.join(", "))}</strong>`;
  }
  if (f.includes("account")) {
    const isAdj = model.mode === "adjusted" && r.suspectUnitInr;
    const rev = isAdj ? r.suspectUnitInr.revenueInr : r.revenueInr;
    const prof = isAdj ? r.suspectUnitInr.profitInr : r.profitInr;
    const margin = rev ? ((prof / rev) * 100).toFixed(1) : "—";
    return `FY <strong>${esc(r.fy)}</strong> · Revenue: <strong class="num">${formatMoney(rev, model.displayUnit)}</strong> · Profit: <strong class="num">${formatMoney(prof, model.displayUnit)}</strong> (${margin}% margin) · <span style="color:var(--text-subtle)">Filed as ${r.revenueRaw} / ${r.profitRaw} ${esc(r.unitRaw)}</span>` +
      (isAdj ? ` <span class="pill amber">Adjusted to Cr*</span>` : "");
  }
  if (f.includes("annual return")) {
    return `FY <strong>${esc(r.fy)}</strong> · Total shareholders: <strong>${r.shareholders ?? "—"}</strong>`;
  }
  if (f.includes("share allotment")) {
    return `Issued <strong>${(r.shares ?? 0).toLocaleString("en-IN")}</strong> shares · Raised <strong>${formatMoney(r.raisedInr, model.displayUnit)}</strong> (${formatInrExact(r.raisedInr)})`;
  }
  if (f.includes("director left")) return `<strong>${esc(r.personName)}</strong> resigned / left the board`;
  if (f.includes("director joined")) return `<strong>${esc(r.personName)}</strong> appointed to the board`;
  if (f.includes("loan registered")) return `Lender: <strong>${esc(r.lender)}</strong> · Charge created: <strong>${formatMoney(r.amountInr, model.displayUnit)}</strong> (${formatInrExact(r.amountInr)})`;
  if (f.includes("loan repaid")) return `Lender: <strong>${esc(r.lender)}</strong> · Charge satisfied: <strong>${formatMoney(r.amountInr, model.displayUnit)}</strong>`;
  return esc(r.note || "Filing event recorded");
}

function badgesForRecord(r) {
  const b = [];
  if (r.status === "duplicate") b.push(`<span class="pill amber">Duplicate (excluded)</span>`);
  if (r.status === "superseded") b.push(`<span class="pill">Superseded</span>`);
  if (r.flags.includes("revised")) b.push(`<span class="pill emerald">Revised (active)</span>`);
  if (r.flags.includes("suspect_unit")) b.push(`<span class="pill crimson">⚠ Probable unit error</span>`);
  if (r.flags.includes("impossible_date")) b.push(`<span class="pill crimson">⚠ Date before loan start</span>`);
  if (r.flags.includes("late_filing")) b.push(`<span class="pill blue">Delayed filing</span>`);
  if (r.flags.includes("non_iso_date")) b.push(`<span class="pill">DMY normalized</span>`);
  return b.join(" ");
}

function render() {
  if (!state.parseResult || !state.parseResult.ok) {
    const pr = state.parseResult || { kind: "empty", title: "Loading…", message: "" };
    const isErr = pr.kind === "invalid_json" || pr.kind === "bad_schema" || pr.kind === "too_large" || pr.kind === "load_error";
    els.root.innerHTML = `
      <section class="state-card ${isErr ? "error" : ""}">
        <span class="pill ${isErr ? "crimson" : "blue"}">${esc(pr.kind.replace("_", " ").toUpperCase())}</span>
        <h2>${esc(pr.title)}</h2>
        <p>${esc(pr.message)}</p>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;justify-content:center;">
          <button class="btn btn-primary" id="btnRestoreSample" type="button">Load Tarangini Sample</button>
          <button class="btn" id="btnOpenTesterFromEmpty" type="button">Open JSON Tester</button>
        </div>
      </section>`;
    document.getElementById("btnRestoreSample")?.addEventListener("click", () => {
      if (state.sampleData) {
        els.jsonInput.value = state.sampleData;
        loadRawText(state.sampleData);
      }
    });
    document.getElementById("btnOpenTesterFromEmpty")?.addEventListener("click", () => {
      els.testerPanel.classList.remove("hidden");
    });
    return;
  }

  const model = buildCompanyModel(state.normalized, state.audit, {
    mode: state.mode,
    displayUnit: state.displayUnit,
  });

  const k = model.kpis;
  const hasSuspect = model.accountsSeries.some((p) => p.suspect);
  const suspectRow = model.accountsSeries.find((p) => p.suspect);

  // Filter timeline
  const filteredTimeline = model.timeline
    .map((group) => ({
      year: group.year,
      items: group.items.filter((item) => {
        if (state.timelineFilter === "all") return true;
        if (state.timelineFilter === "flagged") {
          return item.kind === "missing_accounts" || (item.record && item.record.flags.length > 0);
        }
        if (item.kind === "missing_accounts") return state.timelineFilter === "financials";
        if (state.timelineFilter === "financials") {
          return item.record.category === "financials" || item.record.category === "compliance";
        }
        return item.record.category === state.timelineFilter;
      }),
    }))
    .filter((g) => g.items.length > 0);

  // Filter & paginate table
  const q = state.searchQuery.trim().toLowerCase();
  const tableRowsAll = model.records.filter((r) => {
    if (!q) return true;
    return [r.id, r.form, r.fy, r.filedRaw, r.unitRaw, r.lender, r.personName, r.note]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
  const totalPages = Math.max(1, Math.ceil(tableRowsAll.length / MAX_RENDERED_TABLE_ROWS));
  state.tablePage = Math.min(state.tablePage, totalPages);
  const startIdx = (state.tablePage - 1) * MAX_RENDERED_TABLE_ROWS;
  const pageRows = tableRowsAll.slice(startIdx, startIdx + MAX_RENDERED_TABLE_ROWS);

  const healthClass = k.healthScore >= 80 ? "good" : k.healthScore >= 55 ? "warn" : "bad";

  els.root.innerHTML = `
    ${model.note ? `
      <div class="disclosure-bar">
        <span><strong>Dataset note:</strong> ${esc(model.note)} ${model.isLargeDataset ? `· <em>Large dataset mode active (${k.totalFilings} records, paginated cleanly).</em>` : ""}</span>
        <button id="btnQuickTest" type="button">Try empty / invalid / 500-row tests</button>
      </div>` : ""}

    ${hasSuspect && state.mode === "adjusted" ? `
      <div class="disclosure-bar" style="background:var(--amber-soft);border-color:var(--amber-border);color:var(--amber);">
        <span><strong>Adjusted preview active:</strong> FY ${esc(suspectRow.fy)} (<code>${esc(suspectRow.record.id)}</code>) is displayed as <strong>crores</strong> for comparison only. Raw filing still reads <code>${esc(suspectRow.record.revenueRaw)} ${esc(suspectRow.record.unitRaw)}</code> — confirm original AOC-4 before acting.</span>
        <button id="btnBackAsFiled" type="button" style="color:var(--amber);">Switch back to As Filed</button>
      </div>` : ""}

    <section class="hero">
      <div class="hero-top">
        <div>
          <p class="eyebrow">60-Second Filing Briefing</p>
          <h1>${esc(model.company)}</h1>
          <div class="hero-meta">
            <span class="pill">${k.totalFilings} raw records</span>
            <span class="pill">${model.validPoints.length} Accounts years</span>
            ${k.activeDirectors.length ? `<span class="pill">Active board: ${esc(k.activeDirectors.join(", "))}</span>` : ""}
            ${k.totalRaisedInr > 0 ? `<span class="pill emerald">Equity raised: ${formatMoney(k.totalRaisedInr, model.displayUnit)}</span>` : ""}
          </div>
        </div>
        <span class="pill ${k.criticalCount > 0 ? "crimson" : "emerald"}">
          ${k.criticalCount > 0 ? `⚠ ${k.criticalCount} Critical Finding${k.criticalCount > 1 ? "s" : ""}` : "Clean Data"}
        </span>
      </div>

      <div class="story-box">
        <h2>The story in plain English</h2>
        <ul class="story-list">
          ${model.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}
        </ul>
      </div>
    </section>

    <section class="kpi-grid" aria-label="Key financial and data health metrics">
      <div class="kpi-card">
        <span class="kpi-label">Latest Revenue (${k.latestFy ? `FY ${esc(k.latestFy)}` : "—"})</span>
        <span class="kpi-value num">${formatMoney(k.latestRevenue, model.displayUnit)}</span>
        <span class="kpi-sub ${k.yoyRevPct !== null && k.yoyRevPct > 0 ? "good" : ""}">
          ${k.yoyRevPct !== null
            ? state.mode === "as_filed" && hasSuspect
              ? `As-filed YoY distorted by ${suspectRow.record.id}`
              : `${k.yoyRevPct >= 0 ? "+" : ""}${k.yoyRevPct.toFixed(1)}% vs prior FY${state.mode === "adjusted" ? "*" : ""}`
            : "Latest filed Accounts"}
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Latest Net Profit</span>
        <span class="kpi-value num" style="color:${(k.latestProfit ?? 0) >= 0 ? "var(--emerald)" : "var(--crimson)"}">${formatMoney(k.latestProfit, model.displayUnit)}</span>
        <span class="kpi-sub">${k.latestMargin !== null ? `${k.latestMargin.toFixed(1)}% net margin` : "Margin unavailable"}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Multi-Year Expansion</span>
        <span class="kpi-value num">${k.multiple ? `${k.multiple.toFixed(1)}×` : "—"}</span>
        <span class="kpi-sub good">${k.cagr ? `${k.cagr.toFixed(0)}% CAGR over filed span` : "Need 2+ FYs"}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Data Health Score</span>
        <span class="kpi-value num">${k.healthScore}<span style="font-size:15px;font-weight:600;color:var(--text-subtle);">/100</span></span>
        <span class="kpi-sub ${healthClass}">${k.totalIssues} finding${k.totalIssues === 1 ? "" : "s"} flagged &amp; explained</span>
      </div>
    </section>

    <section class="charts-grid">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Revenue &amp; Net Profit (${model.displayUnit === "crores" ? "₹ Crores" : "₹ Lakhs"})</h2>
            <p class="card-desc">All figures normalized to INR before plotting.${model.records.some((r) => r.flags.includes("revised")) ? " Revised Accounts supersede originals." : ""}${model.records.some((r) => r.status === "duplicate") ? " Duplicates excluded from chart." : ""}</p>
          </div>
        </div>
        ${renderRevenueProfitChart(model.accountsSeries, model.displayUnit, model.mode)}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Net Profit Margin Trend (%)</h2>
            <p class="card-desc">Unit-independent check that reveals filing unit mistakes immediately.</p>
          </div>
        </div>
        ${renderMarginChart(model.accountsSeries)}
      </div>
    </section>

    <section class="card" aria-label="Data quality and forensic audit ledger">
      <div class="card-header">
        <div>
          <h2 class="card-title">Data Quality Findings &amp; How We Handled Them</h2>
          <p class="card-desc">Every anomaly we found in the filings — zero silent deletions, zero invented numbers.</p>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${model.counts.critical ? `<span class="pill crimson">${model.counts.critical} Critical</span>` : ""}
          ${model.counts.warning ? `<span class="pill amber">${model.counts.warning} Warning</span>` : ""}
          ${model.counts.gap ? `<span class="pill">${model.counts.gap} Gap</span>` : ""}
          ${model.counts.info ? `<span class="pill blue">${model.counts.info} Info</span>` : ""}
        </div>
      </div>

      ${model.findings.length === 0
        ? `<div class="chart-empty">No anomalies detected in this dataset.</div>`
        : `<div class="audit-grid">
            ${model.findings
              .map(
                (f) => `
              <article class="finding ${f.severity}">
                <div class="finding-head">
                  <span class="pill ${f.severity === "critical" ? "crimson" : f.severity === "warning" ? "amber" : f.severity === "info" ? "blue" : ""}">${f.severity.toUpperCase()}</span>
                  ${f.filingIds.length ? `<span class="num" style="font-size:11.5px;color:var(--text-subtle);font-weight:600;">${esc(f.filingIds.slice(0, 4).join(", "))}${f.filingIds.length > 4 ? ` +${f.filingIds.length - 4}` : ""}</span>` : ""}
                </div>
                <h3>${esc(f.title)}</h3>
                <p><strong class="lbl">Evidence:</strong> ${esc(f.evidence)}</p>
                <p><strong class="lbl">Why it matters:</strong> ${esc(f.whyItMatters)}</p>
                <p><strong class="lbl">How handled:</strong> ${esc(f.howHandled)}</p>
                ${f.rawRecords && f.rawRecords.length ? `
                  <div class="finding-actions">
                    <button class="link-btn" data-inspect-finding="${esc(f.id)}" type="button">Inspect raw JSON (${f.rawRecords.length})</button>
                  </div>` : ""}
              </article>`
              )
              .join("")}
          </div>`}
    </section>

    <section class="card" aria-label="Year by year company timeline">
      <div class="card-header">
        <div>
          <h2 class="card-title">Year-by-Year Story Timeline</h2>
          <p class="card-desc">Every event ordered by normalized ISO filing date, with missing years shown honestly.</p>
        </div>
        <div class="filter-row" role="group" aria-label="Filter timeline">
          ${[
            ["all", "All"],
            ["financials", "Financials"],
            ["people_equity", "People & Equity"],
            ["debt", "Debt"],
            ["flagged", "Flagged Only"],
          ]
            .map(([kVal, label]) => `<button class="chip ${state.timelineFilter === kVal ? "active" : ""}" data-tl-filter="${kVal}" type="button">${label}</button>`)
            .join("")}
        </div>
      </div>

      ${filteredTimeline.length === 0
        ? `<div class="chart-empty">No events match this filter.</div>`
        : `<div class="timeline">
            ${filteredTimeline
              .map(
                (group) => `
              <div class="year-block">
                <div class="year-marker num">${group.year || "—"}</div>
                <div class="year-events">
                  ${group.items
                    .map((item) => {
                      if (item.kind === "missing_accounts") {
                        return `
                          <div class="event-card missing">
                            <div class="event-top">
                              <span class="event-title">Missing Accounts Filing (FY ${esc(item.fy)}) <span class="pill">Gap</span></span>
                              <span class="event-date">Expected Oct ${item.fy.slice(0, 2)}${item.fy.slice(5)}</span>
                            </div>
                            <div class="event-detail">No Accounts (AOC-4) or Annual Return found for FY ${esc(item.fy)}. Left blank rather than guessing numbers.</div>
                          </div>`;
                      }
                      const r = item.record;
                      const flagCls =
                        r.flags.includes("impossible_date") || r.flags.includes("suspect_unit")
                          ? "critical-flag"
                          : r.flags.includes("duplicate") || r.flags.includes("revised")
                          ? "warn-flag"
                          : "";
                      return `
                        <div class="event-card ${r.status} ${flagCls}">
                          <div class="event-top">
                            <span class="event-title">
                              <span style="font-family:ui-monospace,monospace;font-size:11.5px;color:var(--text-subtle);">${esc(r.id)}</span>
                              ${esc(r.form)}
                              ${badgesForRecord(r)}
                            </span>
                            <span class="event-date num">${r.filedIso ? formatDisplayDate(r.filedIso) : esc(r.filedRaw)}</span>
                          </div>
                          <div class="event-detail">${describeRecord(r, model)}</div>
                        </div>`;
                    })
                    .join("")}
                </div>
              </div>`
              )
              .join("")}
          </div>`}
    </section>

    <section class="card" aria-label="Searchable raw vs normalized filings table">
      <div class="card-header">
        <div>
          <h2 class="card-title">Complete Filing Ledger (Raw vs Normalized)</h2>
          <p class="card-desc">Showing ${tableRowsAll.length} of ${model.records.length} records · click “JSON” on any row to inspect the untouched source.</p>
        </div>
        <div class="table-controls">
          <input id="tableSearch" class="search-input" type="search" placeholder="Search ID, form, FY, lender…" value="${esc(state.searchQuery)}" />
        </div>
      </div>

      <div class="table-scroll">
        <table class="filings-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Form</th>
              <th>FY</th>
              <th>Filed (Normalized)</th>
              <th>Original Value / Detail</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${pageRows
              .map((r) => {
                const orig = r.category === "financials"
                  ? `${r.revenueRaw ?? "—"} / ${r.profitRaw ?? "—"} ${r.unitRaw ?? ""}`
                  : r.lender
                  ? `${r.lender} (${formatInrExact(r.amountInr)})`
                  : r.personName
                  ? r.personName
                  : r.capitalInr
                  ? `Capital ${formatInrExact(r.capitalInr)}`
                  : r.raisedInr
                  ? `${r.shares} shares / ${formatInrExact(r.raisedInr)}`
                  : r.shareholders !== null
                  ? `${r.shareholders} shareholders`
                  : "—";
                return `
                  <tr>
                    <td class="num" style="font-family:ui-monospace,monospace;font-weight:600;">${esc(r.id)}</td>
                    <td><strong>${esc(r.form)}</strong></td>
                    <td class="num" style="white-space:nowrap;">${esc(r.fy || "—")}</td>
                    <td class="num">${esc(r.filedIso || "Invalid")}${r.filedFormat === "DMY" ? ` <small style="color:var(--text-subtle);">(${esc(r.filedRaw)})</small>` : ""}</td>
                    <td class="num">${esc(orig)}</td>
                    <td>${r.status === "active" ? `<span class="pill emerald">Active</span>` : r.status === "duplicate" ? `<span class="pill amber">Duplicate</span>` : `<span class="pill">Superseded</span>`}</td>
                    <td><button class="link-btn" data-inspect-row="${r.rowIndex}" type="button">JSON</button></td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>

      ${totalPages > 1 ? `
        <div class="pager">
          <span>Page ${state.tablePage} of ${totalPages} (paginated at ${MAX_RENDERED_TABLE_ROWS} rows/page for speed)</span>
          <div style="display:flex;gap:8px;">
            <button class="btn" id="btnPrevPage" type="button" ${state.tablePage <= 1 ? "disabled" : ""}>← Prev</button>
            <button class="btn" id="btnNextPage" type="button" ${state.tablePage >= totalPages ? "disabled" : ""}>Next →</button>
          </div>
        </div>` : ""}
    </section>
  `;

  wireDynamicHandlers(model);
}

function wireDynamicHandlers(model) {
  document.getElementById("btnQuickTest")?.addEventListener("click", () => {
    els.testerPanel.classList.remove("hidden");
    els.testerPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.getElementById("btnBackAsFiled")?.addEventListener("click", () => {
    state.mode = "as_filed";
    syncToggleUI();
    render();
  });

  els.root.querySelectorAll("[data-tl-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.timelineFilter = btn.dataset.tlFilter;
      render();
    });
  });

  els.root.querySelectorAll("[data-inspect-finding]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = model.findings.find((x) => x.id === btn.dataset.inspectFinding);
      if (f) openDrawer(f.title, `Untouched source records (${f.rawRecords.length})`, f.rawRecords);
    });
  });

  els.root.querySelectorAll("[data-inspect-row]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.inspectRow);
      const r = model.records.find((x) => x.rowIndex === idx);
      if (r) openDrawer(`${r.id} · ${r.form}`, `Normalized date: ${r.filedIso || "invalid"} · Status: ${r.status}`, r.raw);
    });
  });

  const search = document.getElementById("tableSearch");
  if (search) {
    search.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      state.tablePage = 1;
      render();
      const ref = document.getElementById("tableSearch");
      if (ref) {
        ref.focus();
        ref.setSelectionRange(ref.value.length, ref.value.length);
      }
    });
  }

  document.getElementById("btnPrevPage")?.addEventListener("click", () => {
    if (state.tablePage > 1) { state.tablePage--; render(); }
  });
  document.getElementById("btnNextPage")?.addEventListener("click", () => {
    state.tablePage++;
    render();
  });

  // Chart tooltips (hover + keyboard focus)
  els.root.querySelectorAll(".svg-wrap").forEach((wrap) => {
    const tip = wrap.querySelector(".chart-tooltip");
    if (!tip) return;
    wrap.querySelectorAll(".chart-slot").forEach((slot) => {
      const show = (ev) => {
        const title = slot.getAttribute("data-tip-title") || "";
        const body = slot.getAttribute("data-tip-body") || "";
        tip.innerHTML = `<strong>${esc(title)}</strong>${esc(body)}`;
        tip.classList.add("visible");
        const rect = wrap.getBoundingClientRect();
        const sRect = slot.getBoundingClientRect();
        const x = ev?.clientX ? ev.clientX - rect.left : sRect.left - rect.left + sRect.width / 2;
        const y = ev?.clientY ? ev.clientY - rect.top : sRect.top - rect.top + 20;
        tip.style.left = `${Math.max(110, Math.min(rect.width - 110, x))}px`;
        tip.style.top = `${Math.max(54, y)}px`;
      };
      const hide = () => tip.classList.remove("visible");
      slot.addEventListener("mousemove", show);
      slot.addEventListener("focus", () => show(null));
      slot.addEventListener("mouseleave", hide);
      slot.addEventListener("blur", hide);
    });
  });
}

init();
