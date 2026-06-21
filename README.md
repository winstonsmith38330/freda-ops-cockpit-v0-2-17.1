# Freda Ops Cockpit - Beta 0.2.16

Lean Phase 1 prototype for L.A. Donuts / Frieda's Pies AI Operations Assistant.

## What changed in 0.2.16

- File imports remain the historical baseline.
- Added Monday-start WTD sales totals.
- POS, Uber and Frieda's/Square now display separately and also roll into total WTD.
- Date selector now reloads file imports for the selected date, so yesterday/previous days can be selected even when today has no sales yet.
- Hourly analysis now includes:
  - selected day
  - same day last week
  - WTD hourly average
  - last 4-week average
- POS source priority is now:
  1. `pos/product` product sales exports for product volume/mix when available
  2. `pos/hourly` hourly sales workbook for sales totals and hourly profile
  3. `pos/history` ticket history as fallback / allocation context
- Production plan handles Monday-start sheets. On Sunday, it shows Monday's plan for end-of-day planning.
- WhatsApp parser now normalises common WhatsApp export formats and fills visible action fields: store, title, body, owner, priority.
- Recent fallback scraping remains available for today + last 2 days, but full-history scraping stays off.

## Repo shape

Upload the unzipped contents to GitHub with this root shape:

```text
server/
web/
docs/
README.md
seed-data.json
```

Render settings:

```text
Runtime: Node
Root Directory: server
Build Command: rm -f package-lock.json && npm install --omit=optional
Start Command: npm start
Health Check Path: /health
```

## Import folders

```text
server/data/imports/pos/product/    optional product sales exports
server/data/imports/pos/history/    ticket/product history fallback
server/data/imports/pos/hourly/     hourly sales workbooks
server/data/imports/uber/           Uber daily workbook
server/data/imports/friedas/        Square/Frieda item exports
server/data/imports/production/     production plan and cook sheet
```

## Main endpoints

```text
GET  /health
GET  /api/config/status
GET  /api/import/status
GET  /api/live/summary?reportingDate=YYYY-MM-DD
POST /api/import/reload
POST /api/sync/all
POST /api/sync/recent
POST /api/sync/whatsapp
```

## Workflow

1. Upload fresh CSV/XLSX files to GitHub 2-3 times per week.
2. Render redeploys.
3. Use the date selector to choose today or a previous day.
4. Click `Use date` or `Reload uploaded files`.
5. Use `Sync current + last days` only for dates not covered by uploaded files.

## Security

Never commit real cookies, API tokens or `.env` files. Put credentials only in Render Environment variables.


## Beta 0.2.16 fast import patch

0.2.16 keeps 0.2.15 WTD/date/production features but makes imports Render-safe. Large ticket history CSVs are skipped by default because they can make Render return HTML 502 pages during API calls. POS daily/hourly totals use hourly files first; POS product sales files under `server/data/imports/pos/product/` are the preferred product-volume source. Set `IMPORT_PARSE_TICKET_HISTORY=true` only for a slower deliberate parse.
