# A Company’s Story — FileSure Filing Intelligence

A responsive, zero-dependency web app that transforms raw MCA-style company filings JSON into a clear 60-second briefing for CAs, lawyers, and business owners.

Built for the **FileSure AI Builder Intern** take-home project (*"A company’s story"*).

## What It Does
1. **60-Second Executive Story:** Plain-English briefing summarizing incorporation, revenue expansion, profitability swing, active board, equity raised, and data-quality health score.
2. **As Filed vs Adjusted\* Toggle:** Never silently overwrites raw filings. Defaults to **As Filed**; switching to **Adjusted\*** lets readers compare `FY 2023–24 (S1239)` interpreted as crores (matching its 8.64% net profit margin!).
3. **Interactive SVG Charts (Zero CDN Risk):**
   - **Revenue & Net Profit** grouped bar chart with hatched missing-year slots (`FY 2020–21`) and flagged-unit highlight (`FY 2023–24`).
   - **Net Profit Margin (%)** trend line proving the unit-independent forensic check (`8.46%` → `8.64%` → `9.10%`).
   - Live hover & keyboard-focus tooltips; toggle seamlessly between **₹ Lakhs** and **₹ Crores**.
4. **Forensic Data-Quality Audit Ledger:** Automatically flags and explains every anomaly with exact Filing IDs, evidence, why it matters, how it was handled, and a **Raw JSON Inspector** drawer:
   - `CRITICAL` — `S1190` loan repaid (`2019-06-30`) before `S1102` loan registered (`2020-01-20`), noting ID sequence placement between Dec 2022 and Oct 2023.
   - `CRITICAL` — `S1239` probable unit mislabeling (`8.91 lakhs` between `₹638 L` and `₹1,124.6 L`, with identical `8.64%` margin).
   - `WARNING` — `S1081` duplicate Accounts filing with mixed date format (`29/10/2019` vs `2019-10-29`).
   - `WARNING` — `S1166 → S1171` revised FY 2021–22 Accounts (`+₹10.0 L` revenue, `-₹1.7 L` profit).
   - `GAP` — Missing `FY 2020–21` Accounts and missing Annual Returns across 6 financial years.
   - `INFO` — Mixed units (`rupees`, `lakhs`, `crores`) and delayed FY 2019–20 filing (`S1129`, filed Jan 2021).
5. **Edge-Case Input Tester:** One-click presets for **Tarangini Sample (19)**, **Empty Input**, **Empty Filings `[]`**, **Corrupt JSON**, and a **500-Row Stress Test** (paginated table + capped chart window), plus paste box and `.json` file upload.

## Architecture
```text
filesure-company-story/
├── index.html                  # Semantic entry page & Raw JSON drawer
├── styles.css                  # Responsive editorial-fintech design system
├── data/
│   └── filings.json            # Verbatim fictional Tarangini dataset (19 records)
├── src/
│   ├── app.js                  # State management, UI rendering, events & tester
│   ├── components/
│   │   └── charts.js           # Pure inline SVG Revenue/Profit & Margin charts
│   └── lib/
│       ├── normalizer.js       # Safe JSON validation, date (ISO/DMY) & unit normalization
│       ├── auditor.js          # Forensic anomaly engine (non-destructive)
│       └── story.js            # KPIs, 60-second summary & year-by-year timeline
└── ai-chats/
    └── filesure-assignment-chat.md  # Verbatim unedited AI chat export
```

**Design principle:** Raw records are **never mutated or deleted**. Every calculation runs on canonical normalized values while retaining `record.raw` for auditability.

## Run Locally
Serve over HTTP (ES modules require HTTP, not `file://`):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serve.ps1
```
Then open `http://127.0.0.1:8780/`.

## Deploy Free (Public `https://`, No Login)
- **GitHub Pages:** Push this folder to a public GitHub repo → **Settings → Pages → Branch: `main` / `/ (root)` → Save**.
- **Vercel / Netlify:** Import the public GitHub repo with Framework Preset = **Other / Static** (no build command, output directory = `.`).

## Dataset Notice
Every company name, filing ID, and financial figure in `data/filings.json` is made up for the FileSure project.
