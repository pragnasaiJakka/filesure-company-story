/**
 * Dependency-free responsive inline SVG charts for Revenue, Net Profit, and Profit Margin %.
 * Zero external CDN risk; crisp at every DPR; interactive hover/focus tooltips.
 */

import { formatMoney } from "../lib/normalizer.js";

function niceMax(val) {
  if (!val || val <= 0) return 100;
  const exp = Math.floor(Math.log10(val));
  const frac = val / Math.pow(10, exp);
  let nice = 1;
  if (frac <= 1) nice = 1;
  else if (frac <= 1.2) nice = 1.2;
  else if (frac <= 2) nice = 2;
  else if (frac <= 2.5) nice = 2.5;
  else if (frac <= 5) nice = 5;
  else nice = 10;
  return nice * Math.pow(10, exp);
}

export function renderRevenueProfitChart(series, displayUnit = "lakhs", mode = "as_filed") {
  if (!series || series.length === 0) {
    return `<div class="chart-empty">No financial Accounts filings available to chart.</div>`;
  }

  // Cap dense charts cleanly so 500-record stress tests stay crisp & fast
  const visible = series.length > 18 ? series.slice(series.length - 18) : series;
  const truncatedNote =
    series.length > 18
      ? `<p class="chart-footnote">Showing latest 18 of ${series.length} financial years for readability.</p>`
      : "";

  const W = 760;
  const H = 300;
  const pad = { top: 26, right: 20, bottom: 48, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const divisor = displayUnit === "crores" ? 1e7 : 1e5;
  const vals = visible.flatMap((d) =>
    d.missing ? [] : [d.revenueInr / divisor, d.profitInr / divisor]
  );
  const rawMax = Math.max(1, ...vals, 0);
  const rawMin = Math.min(0, ...vals);
  const maxY = niceMax(rawMax * 1.12);
  const minY = rawMin < 0 ? -niceMax(Math.max(Math.abs(rawMin) * 1.25, rawMax * 0.14)) : 0;
  const rangeY = maxY - minY || 1;

  const yPos = (v) => pad.top + ((maxY - v) / rangeY) * plotH;
  const zeroY = yPos(0);

  // Gridlines (4 positive ticks + 0 + negative only when clearly separated from 0)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => maxY * t);
  if (minY < 0 && Math.abs(yPos(minY) - zeroY) >= 18) ticks.unshift(minY);

  const gridSvg = ticks
    .map((t) => {
      const y = yPos(t);
      const isZero = Math.abs(t) < 1e-9;
      const label =
        displayUnit === "crores"
          ? `${t < 0 ? "−" : ""}₹${Math.abs(t).toFixed(t % 1 === 0 ? 0 : 1)}Cr`
          : `${t < 0 ? "−" : ""}₹${Math.abs(t).toFixed(0)}L`;
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}"
              stroke="${isZero ? "#64748B" : "#E2E8F0"}" stroke-width="${isZero ? 1.2 : 1}"
              ${isZero ? "" : 'stroke-dasharray="3 3"'} />
        <text x="${pad.left - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end"
              class="chart-axis-text">${label}</text>`;
    })
    .join("");

  const slotW = plotW / visible.length;
  const barW = Math.min(28, Math.max(8, slotW * 0.34));
  const gap = Math.max(2, barW * 0.16);

  const barsSvg = visible
    .map((d, i) => {
      const cx = pad.left + slotW * i + slotW / 2;
      const fyLabel = `FY ${d.fy.slice(2)}`;
      if (d.missing) {
        const boxH = plotH * 0.72;
        const boxY = pad.top + 8;
        return `
          <g class="chart-slot" tabindex="0"
             data-tip-title="FY ${d.fy} · Missing Filing"
             data-tip-body="No Accounts (AOC-4) filing exists in the dataset for this financial year. Left blank — never interpolated.">
            <rect x="${(cx - barW).toFixed(1)}" y="${boxY.toFixed(1)}" width="${(barW * 2).toFixed(1)}" height="${boxH.toFixed(1)}"
                  rx="4" fill="url(#missingHatch)" stroke="#94A3B8" stroke-width="1" stroke-dasharray="4 3" />
            <text x="${cx.toFixed(1)}" y="${(boxY + boxH / 2 + 3).toFixed(1)}" text-anchor="middle"
                  class="chart-missing-text">Missing</text>
            <text x="${cx.toFixed(1)}" y="${H - 22}" text-anchor="middle" class="chart-x-text">${fyLabel}</text>
          </g>`;
      }

      const rev = d.revenueInr / divisor;
      const prof = d.profitInr / divisor;
      const revTop = yPos(Math.max(0, rev));
      const revH = Math.max(rev > 0 ? 3 : 0, Math.abs(zeroY - yPos(rev)));
      const profTop = prof >= 0 ? yPos(prof) : zeroY;
      const profH = Math.max(prof !== 0 ? 2.5 : 0, Math.abs(zeroY - yPos(prof)));

      const revFill = d.adjusted
        ? "url(#adjustedHatch)"
        : d.suspect
        ? "#D97706"
        : "#102A43";
      const revStroke = d.adjusted || d.suspect ? "#B45309" : "none";
      const profFill = prof >= 0 ? "#047857" : "#DC2626";

      const badgeText = d.adjusted ? "Est. Cr*" : d.suspect ? "⚠ Check" : d.record?.flags.includes("revised") ? "Rev." : "";
      const marginStr = d.marginPct !== null ? `${d.marginPct.toFixed(2)}%` : "—";
      const tipBody =
        `Revenue: ${formatMoney(d.revenueInr, displayUnit)}${d.adjusted ? " (if crores)" : ""} | ` +
        `Profit: ${formatMoney(d.profitInr, displayUnit)} | Margin: ${marginStr} | ` +
        `Filing: ${d.record.id} (as filed: ${d.record.revenueRaw} ${d.record.unitRaw})` +
        (d.suspect && !d.adjusted ? " — Probable unit mislabel (click Adjusted toggle above)" : "");

      return `
        <g class="chart-slot" tabindex="0"
           data-tip-title="FY ${d.fy}${d.adjusted ? " · Adjusted Estimate" : d.suspect ? " · Flagged Unit Error" : ""}"
           data-tip-body="${tipBody.replace(/"/g, "&quot;")}">
          <rect x="${(cx - slotW / 2).toFixed(1)}" y="${pad.top}" width="${slotW.toFixed(1)}" height="${plotH}"
                fill="transparent" class="chart-hit" />
          <rect x="${(cx - barW - gap / 2).toFixed(1)}" y="${revTop.toFixed(1)}"
                width="${barW.toFixed(1)}" height="${revH.toFixed(1)}" rx="3"
                fill="${revFill}" ${revStroke !== "none" ? `stroke="${revStroke}" stroke-width="1.2" stroke-dasharray="3 2"` : ""} />
          <rect x="${(cx + gap / 2).toFixed(1)}" y="${profTop.toFixed(1)}"
                width="${barW.toFixed(1)}" height="${profH.toFixed(1)}" rx="3"
                fill="${profFill}" />
          ${badgeText ? `<text x="${cx.toFixed(1)}" y="${Math.max(12, Math.min(revTop, profTop) - 6).toFixed(1)}" text-anchor="middle" class="chart-badge-text ${d.suspect ? "warn" : ""}">${badgeText}</text>` : ""}
          <text x="${cx.toFixed(1)}" y="${H - 22}" text-anchor="middle" class="chart-x-text">${fyLabel}</text>
        </g>`;
    })
    .join("");

  return `
    <div class="svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Revenue and net profit by financial year">
        <defs>
          <pattern id="missingHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="8" stroke="#CBD5E1" stroke-width="2" />
          </pattern>
          <pattern id="adjustedHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" fill="#FEF3C7" />
            <line x1="0" y1="0" x2="0" y2="7" stroke="#D97706" stroke-width="2.5" />
          </pattern>
        </defs>
        ${gridSvg}
        ${barsSvg}
      </svg>
      <div class="chart-tooltip" aria-live="polite"></div>
    </div>
    <div class="chart-legend">
      <span><i class="lg-dot" style="background:#102A43"></i>Revenue</span>
      <span><i class="lg-dot" style="background:#047857"></i>Net profit</span>
      <span><i class="lg-dot" style="background:#DC2626"></i>Net loss</span>
      <span><i class="lg-dot" style="background:${mode === "adjusted" ? "#FEF3C7;border:1.5px dashed #B45309" : "#D97706"}"></i>${mode === "adjusted" ? "Adjusted (crores est.)" : "Flagged unit check"}</span>
      <span><i class="lg-dot" style="background:#F1F5F9;border:1px dashed #94A3B8"></i>Missing filing</span>
    </div>
    ${truncatedNote}
  `;
}

export function renderMarginChart(series) {
  const valid = (series || []).filter((d) => !d.missing && d.marginPct !== null);
  if (valid.length < 2) {
    return `<div class="chart-empty">Need at least two Accounts filings to plot profit margin.</div>`;
  }

  const visible = valid.length > 18 ? valid.slice(valid.length - 18) : valid;
  const W = 760;
  const H = 195;
  const pad = { top: 22, right: 26, bottom: 38, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const vals = visible.map((d) => d.marginPct);
  const minY = Math.min(-5, Math.floor(Math.min(...vals) / 10) * 10);
  const maxY = Math.max(10, Math.ceil(Math.max(...vals) / 5) * 5);
  const rangeY = maxY - minY || 1;

  const xPos = (i) => pad.left + (visible.length === 1 ? plotW / 2 : (i / (visible.length - 1)) * plotW);
  const yPos = (v) => pad.top + ((maxY - v) / rangeY) * plotH;
  const zeroY = yPos(0);

  const tickVals = [minY, 0, Math.round(maxY / 2), maxY].filter((v, idx, arr) => arr.indexOf(v) === idx);
  const gridSvg = tickVals
    .map((t) => {
      const y = yPos(t);
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}"
              stroke="${t === 0 ? "#64748B" : "#E2E8F0"}" stroke-width="${t === 0 ? 1.1 : 1}"
              ${t === 0 ? "" : 'stroke-dasharray="3 3"'} />
        <text x="${pad.left - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="chart-axis-text">${t}%</text>`;
    })
    .join("");

  const pts = visible.map((d, i) => ({ x: xPos(i), y: yPos(d.marginPct), d, i }));
  const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const dotsSvg = pts
    .map((p) => {
      const color = p.d.suspect ? "#D97706" : p.d.marginPct >= 0 ? "#047857" : "#DC2626";
      const nearFloor = p.d.marginPct < 0 && p.d.marginPct <= minY + 6;
      const labelY = p.d.marginPct >= 0 || nearFloor ? p.y - 9 : p.y + 13;
      const anchor = p.i === 0 ? "start" : p.i === pts.length - 1 ? "end" : "middle";
      const lx = p.i === 0 ? p.x + 2 : p.i === pts.length - 1 ? p.x - 2 : p.x;
      return `
        <g class="chart-slot" tabindex="0"
           data-tip-title="FY ${p.d.fy} · Profit Margin"
           data-tip-body="Net margin: ${p.d.marginPct.toFixed(2)}%${p.d.suspect ? ` — Consistent with neighboring years, reinforcing that ${p.d.record.id} may have a unit label error.` : ""}">
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.d.suspect ? 6 : 4.5}" fill="${color}" stroke="#fff" stroke-width="2" />
          <text x="${lx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="${anchor}" class="chart-val-text">${p.d.marginPct.toFixed(1)}%</text>
          <text x="${p.x.toFixed(1)}" y="${H - 14}" text-anchor="middle" class="chart-x-text">FY ${p.d.fy.slice(2)}</text>
        </g>`;
    })
    .join("");

  const suspectPt = visible.find((d) => d.suspect);
  const footHtml = suspectPt
    ? `<p class="chart-footnote"><strong>Forensic clue:</strong> Margin is unaffected by unit scaling — FY ${suspectPt.fy} (${suspectPt.record.id}, amber dot) shows <strong>${suspectPt.marginPct.toFixed(1)}%</strong> margin, consistent with neighboring years and pointing to a unit label error.</p>`
    : `<p class="chart-footnote">Margin (%) is unit-independent, helping spot mislabeled revenue or profit units across years.</p>`;

  return `
    <div class="svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Profit margin percentage by financial year">
        ${gridSvg}
        <line x1="${pad.left}" y1="${zeroY.toFixed(1)}" x2="${W - pad.right}" y2="${zeroY.toFixed(1)}" stroke="#64748B" stroke-width="1" />
        <path d="${linePath}" fill="none" stroke="#102A43" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
        ${dotsSvg}
      </svg>
      <div class="chart-tooltip" aria-live="polite"></div>
    </div>
    ${footHtml}
  `;
}
