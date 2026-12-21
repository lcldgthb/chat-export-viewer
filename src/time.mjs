// Timezone and calendar helpers. All bucketing uses local calendar parts, never millisecond offsets.

const formatterCache = new Map();

export function isValidTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 80) return false;
  if (/^[+-]/.test(tz.trim())) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch { return false; }
}

export function resolveDefaultTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidTimezone(tz)) return tz;
  } catch { /* fall through */ }
  return 'UTC';
}

function getFormatter(tz) {
  let f = formatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    formatterCache.set(tz, f);
  }
  return f;
}

/** Local calendar parts for a UTC millisecond timestamp in the given IANA timezone. */
export function localParts(ms, tz) {
  const parts = getFormatter(tz).formatToParts(new Date(ms));
  const get = type => parts.find(p => p.type === type)?.value;
  const year = get('year'), month = get('month'), day = get('day');
  const hour = Number(get('hour'));
  return {
    date: `${year}-${month}-${day}`,
    hour: hour === 24 ? 0 : hour,
    minute: Number(get('minute')),
    second: Number(get('second')),
  };
}

export function localDateTime(ms, tz) {
  if (!Number.isFinite(ms)) return '';
  const p = localParts(ms, tz);
  return `${p.date} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** Parse a message timestamp (Unix seconds, or numeric string of seconds). Returns ms or null. */
export function parseTimestamp(value) {
  let n = value;
  if (typeof n === 'string' && /^\d+(?:\.\d+)?$/.test(n.trim())) n = Number(n.trim());
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
  const ms = Math.round(n * 1000);
  if (!Number.isFinite(ms) || ms <= 0 || ms > 8.64e15) return null;
  return ms;
}

export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function utcMs(dateStr) {
  const m = DATE_RE.exec(dateStr);
  if (!m) throw new Error(`无效日期：${dateStr}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fromUtcMs(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear(), m = String(d.getUTCMonth() + 1).padStart(2, '0'), day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(dateStr, n) {
  return fromUtcMs(utcMs(dateStr) + n * 86400000);
}

/** Monday = 0 ... Sunday = 6, computed from the calendar date (DST-safe). */
export function weekdayIndex(dateStr) {
  const d = new Date(utcMs(dateStr)).getUTCDay(); // Sunday=0
  return (d + 6) % 7;
}

export function weekStart(dateStr) {
  return addDays(dateStr, -weekdayIndex(dateStr));
}

export function dateRange(start, end) {
  const out = [];
  if (!start || !end) return out;
  const s = utcMs(start), e = utcMs(end);
  if (s > e) return out;
  for (let t = s; t <= e; t += 86400000) out.push(fromUtcMs(t));
  return out;
}

export function monthOf(dateStr) { return dateStr.slice(0, 7); }

export function monthRange(start, end) {
  const out = [];
  if (!start || !end) return out;
  let y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
  const ey = Number(end.slice(0, 4)), em = Number(end.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}
