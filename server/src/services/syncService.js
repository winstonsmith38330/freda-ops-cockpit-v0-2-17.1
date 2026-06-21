import { syncReportingSite } from '../connectors/reportingSiteConnector.js';
import { syncUber } from '../connectors/uberConnector.js';
import { syncSquare } from '../connectors/squareConnector.js';
import { syncFileImports } from '../importers/fileImportService.js';
import { currentDateInTimeZone, normalizeReportingDate } from '../utils/dateUtils.js';
import { boolEnv } from '../utils/safe.js';

export async function syncAll(env, fetchImpl, opts = {}) {
  const reportingDate = normalizeReportingDate(opts.reportingDate || opts.date || opts.today, env.TIMEZONE || 'Australia/Sydney');
  const startedAt = new Date().toISOString();
  const imports = await syncFileImports(env, { ...opts, reportingDate });

  const fallbackPolicy = buildFallbackPolicy(env, opts, imports, reportingDate);
  let pos = null, uber = null, square = null;

  if (fallbackPolicy.runLive) {
    if (fallbackPolicy.sources.includes('pos')) pos = await syncReportingSite(env, fetchImpl, { ...opts, reportingDate, liveFallback: true });
    if (fallbackPolicy.sources.includes('uber')) uber = await syncUber(env, fetchImpl, { ...opts, reportingDate, liveFallback: true });
    if (fallbackPolicy.sources.includes('square')) square = await syncSquare(env, fetchImpl, { ...opts, reportingDate, liveFallback: true });
  }

  const results = [imports, pos, uber, square].filter(Boolean);
  return {
    ok: results.some(r => r.ok),
    status: results.every(r => r.ok) ? 'success' : results.some(r => r.ok) ? 'partial_success' : 'not_synced',
    source: 'sync-all-file-first',
    mode: fallbackPolicy.runLive ? 'file-imports-plus-recent-live-fallback' : 'file-imports-only',
    reportingDate,
    startedAt,
    finishedAt: new Date().toISOString(),
    fallbackPolicy,
    fileImports: imports,
    pos,
    uber,
    square,
    warnings: [
      ...(imports.warnings || []),
      ...(fallbackPolicy.runLive ? [`Live fallback attempted for ${fallbackPolicy.sources.join(', ')} because ${fallbackPolicy.reason}.`] : [`Live fallback not run: ${fallbackPolicy.reason}.`])
    ],
    errors: [...(imports.errors || []), ...(pos?.errors || []), ...(uber?.errors || []), ...(square?.errors || [])]
  };
}

export async function syncRecentFallback(env, fetchImpl, opts = {}) {
  const days = Number(opts.days ?? env.LIVE_FALLBACK_DAYS ?? 2);
  const today = currentDateInTimeZone(env.TIMEZONE || 'Australia/Sydney');
  const dates = Array.from({ length: days + 1 }, (_v, i) => addDays(today, -i));
  const runs = [];
  let last = null;
  for (const reportingDate of dates.reverse()) {
    last = await syncAll(env, fetchImpl, { ...opts, reportingDate, forceLiveFallback: true });
    runs.push({ reportingDate, ok: last.ok, status: last.status, mode: last.mode, fallbackPolicy: last.fallbackPolicy, errors: last.errors, warnings: last.warnings });
  }
  return {
    ok: runs.some(r => r.ok),
    status: runs.every(r => r.ok) ? 'success' : runs.some(r => r.ok) ? 'partial_success' : 'not_synced',
    source: 'recent-live-fallback-window',
    mode: 'current-day-plus-lookback-live-fallback',
    reportingDate: today,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    runs,
    latestResult: last,
    warnings: [],
    errors: runs.flatMap(r => r.errors || [])
  };
}

function buildFallbackPolicy(env, opts, imports, reportingDate) {
  const explicitLive = boolEnv(env.ENABLE_LIVE_CONNECTORS, false) || boolEnv(opts.liveConnectors, false);
  const fallbackEnabled = boolEnv(env.ENABLE_LIVE_FALLBACK, true) || boolEnv(opts.forceLiveFallback, false);
  const force = boolEnv(opts.forceLiveFallback, false) || boolEnv(opts.liveFallback, false);
  const sources = String(env.LIVE_FALLBACK_SOURCES || 'pos,uber,square').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);

  const recent = isRecent(reportingDate, env);
  const missingSelectedData = !imports?.periodMatched;
  const afterLatest = reportingDateAfterLatestImport(reportingDate, imports?.importStatus?.lastImportedDates || {});

  if (explicitLive) return { runLive: true, reason: 'ENABLE_LIVE_CONNECTORS=true', sources, recent, missingSelectedData, afterLatest };
  if (!fallbackEnabled && !force) return { runLive: false, reason: 'ENABLE_LIVE_FALLBACK=false', sources, recent, missingSelectedData, afterLatest };
  if (force) return { runLive: true, reason: 'forced recent live fallback', sources, recent, missingSelectedData, afterLatest };
  if (recent && (missingSelectedData || afterLatest)) return { runLive: true, reason: recent ? 'selected date is recent and imports are missing/outdated' : 'imports are outdated', sources, recent, missingSelectedData, afterLatest };
  return { runLive: false, reason: 'uploaded files already cover selected date or date is outside recent fallback window', sources, recent, missingSelectedData, afterLatest };
}

function reportingDateAfterLatestImport(reportingDate, lastImportedDates = {}) {
  const dates = [];
  for (const value of Object.values(lastImportedDates.posHourly || {})) if (isIso(value)) dates.push(value);
  for (const value of Object.values(lastImportedDates.posHistory || {})) if (isIso(value)) dates.push(value);
  for (const value of Object.values(lastImportedDates.uber || {})) if (isIso(value)) dates.push(value);
  if (isIso(lastImportedDates.friedas)) dates.push(lastImportedDates.friedas);
  if (!dates.length) return true;
  const latest = dates.sort().at(-1);
  return reportingDate > latest;
}
function isIso(v) { return /^20\d{2}-\d{2}-\d{2}$/.test(String(v || '')); }
function isRecent(reportingDate, env) {
  const days = Number(env.LIVE_FALLBACK_DAYS || env.RECENT_SCRAPE_DAYS || 2);
  const today = currentDateInTimeZone(env.TIMEZONE || 'Australia/Sydney');
  const diff = daysBetween(reportingDate, today);
  return diff >= 0 && diff <= days;
}
function daysBetween(a, b) {
  const da = new Date(`${a}T00:00:00Z`);
  const db = new Date(`${b}T00:00:00Z`);
  return Math.round((db - da) / 86400000);
}
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
