/**
 * Check intervals typed as text: "30s", "5m", "6hrs", "48 hours", "daily", "weekly", "monthly"...
 * A bare number is seconds, as before. Monthly means 30 days.
 */

export const MIN_INTERVAL = 15;
export const MAX_INTERVAL = 30 * 86_400;

const NAMED: Record<string, number> = {
  hourly: 3600,
  daily: 86_400,
  weekly: 7 * 86_400,
  monthly: 30 * 86_400,
};

const UNITS: [RegExp, number][] = [
  [/^(s|secs?|seconds?)$/, 1],
  [/^(m|mins?|minutes?)$/, 60],
  [/^(h|hrs?|hours?)$/, 3600],
  [/^(d|days?)$/, 86_400],
  [/^(w|wks?|weeks?)$/, 7 * 86_400],
  [/^(mo|mos|months?)$/, 30 * 86_400],
];

/** Suggestions shown under the field. */
export const INTERVAL_PRESETS = [
  '30s',
  '1m',
  '5m',
  '15m',
  'hourly',
  '6hrs',
  '12hrs',
  '24hrs',
  '48hrs',
  '72hrs',
  'daily',
  'weekly',
  'monthly',
];

/** Seconds, or null when the text can't be understood. Doesn't check the allowed range. */
export function parseInterval(input: string): number | null {
  const text = input.trim().toLowerCase().replace(/[\s,]+/g, '');
  if (!text) return null;
  if (NAMED[text]) return NAMED[text];
  const match = /^(\d+(?:\.\d+)?)([a-z]*)$/.exec(text);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!match[2]) return Number.isInteger(amount) ? amount : null;
  const unit = UNITS.find(([pattern]) => pattern.test(match[2]));
  if (!unit) return null;
  const seconds = Math.round(amount * unit[1]);
  return seconds > 0 ? seconds : null;
}

/** Short form for the input field: "daily", "6hrs", "5m", "30s". */
export function formatInterval(seconds: number): string {
  for (const [name, value] of Object.entries(NAMED)) if (value === seconds) return name;
  if (seconds % 86_400 === 0) {
    const days = seconds / 86_400;
    if (days <= 3) return `${days * 24}hrs`; // 24hrs, 48hrs, 72hrs
    return days % 7 === 0 ? `${days / 7}w` : `${days}d`;
  }
  if (seconds % 3600 === 0) return `${seconds / 3600}hrs`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

/** For sentences: "Checks every 6 hours", "every day", "every month (30 days)". */
export function describeInterval(seconds: number): string {
  const plural = (n: number, unit: string) => (n === 1 ? unit : `${n} ${unit}s`);
  if (seconds === NAMED.monthly) return 'month (30 days)';
  if (seconds % (7 * 86_400) === 0) return plural(seconds / (7 * 86_400), 'week');
  if (seconds % 86_400 === 0) return plural(seconds / 86_400, 'day');
  if (seconds % 3600 === 0) return plural(seconds / 3600, 'hour');
  if (seconds % 60 === 0) return plural(seconds / 60, 'minute');
  return plural(seconds, 'second');
}

/** Parses and range-checks, returning seconds or a message for the person who typed it. */
export function readInterval(input: string): { seconds: number } | { error: string } {
  const seconds = parseInterval(input);
  if (seconds === null) {
    return { error: `"Check every" should look like 30s, 5m, 6hrs, 48 hours, daily, weekly or monthly, not "${input}".` };
  }
  if (seconds < MIN_INTERVAL) return { error: '"Check every" must be at least 15 seconds.' };
  if (seconds > MAX_INTERVAL) return { error: '"Check every" can be at most monthly (30 days).' };
  return { seconds };
}
