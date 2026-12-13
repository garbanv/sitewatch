/**
 * JSON checks for API endpoints, written one per line:
 *
 *   status == "ok"            equals (strings in double quotes; numbers, true, false, null bare)
 *   items.length > 0          > >= < <= compare numbers; .length works on arrays and strings
 *   data.items[0].id exists   the value is present (not undefined)
 *   error not exists          the value is absent
 *   message contains "ready"  substring for strings, element for arrays
 *   type != "error"           not equal
 *
 * A path starts at the root of the response. Use $ alone for the root itself, e.g. "$.length > 0".
 */

export type Operator = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains' | 'exists' | 'not exists';

export interface Assertion {
  source: string;
  path: (string | number)[];
  op: Operator;
  value?: unknown;
}

const BINARY: Operator[] = ['contains', '>=', '<=', '==', '!=', '>', '<'];

function parsePath(text: string): (string | number)[] | null {
  let rest = text.trim();
  if (rest === '$') return [];
  if (rest.startsWith('$.')) rest = rest.slice(2);
  else if (rest.startsWith('$[')) rest = rest.slice(1);
  if (!rest) return null;
  const path: (string | number)[] = [];
  const token = /^(?:\.?([A-Za-z_$][\w$-]*)|\[(\d+)\]|\["([^"]*)"\])/;
  let first = true;
  while (rest) {
    const m = token.exec(rest);
    if (!m || (first && rest.startsWith('.'))) return null;
    if (m[1] !== undefined) path.push(m[1]);
    else if (m[2] !== undefined) path.push(Number(m[2]));
    else path.push(m[3]);
    rest = rest.slice(m[0].length);
    first = false;
  }
  return path;
}

function parseValue(text: string): { value: unknown } | null {
  const t = text.trim();
  if (!t) return null;
  try {
    return { value: JSON.parse(t) };
  } catch {
    return null;
  }
}

/** Parses one line, or returns a message explaining what is wrong with it. */
export function parseAssertion(line: string): Assertion | { error: string } {
  const source = line.trim();
  const help = 'use e.g. items.length > 0, status == "ok" or data.id exists';

  for (const op of ['not exists', 'exists'] as const) {
    if (!source.endsWith(` ${op}`)) continue;
    const path = parsePath(source.slice(0, -op.length - 1));
    if (!path) return { error: `can't read the path in "${source}" (${help})` };
    return { source, path, op };
  }

  // The leftmost operator splits path from value, so operators inside a quoted value are ignored;
  // at the same position the longer one wins (">=" over ">")
  let best: { op: Operator; at: number; length: number } | null = null;
  for (const op of BINARY) {
    const needle = op === 'contains' ? ' contains ' : op;
    const at = source.indexOf(needle);
    if (at <= 0) continue;
    if (!best || at < best.at || (at === best.at && needle.length > best.length)) best = { op, at, length: needle.length };
  }
  if (!best) return { error: `can't understand "${source}" (${help})` };

  const path = parsePath(source.slice(0, best.at));
  if (!path) return { error: `can't read the path in "${source}" (${help})` };
  const value = parseValue(source.slice(best.at + best.length));
  if (!value) return { error: `can't read the value in "${source}" (strings need "double quotes")` };
  if (['>', '>=', '<', '<='].includes(best.op) && typeof value.value !== 'number') {
    return { error: `"${source}" compares with ${best.op}, so the value must be a number` };
  }
  return { source, path, op: best.op, value: value.value };
}

/** Parses all lines; returns the first problem found, numbered for the person who typed them. */
export function parseAssertions(lines: string[]): { assertions: Assertion[] } | { error: string } {
  const assertions: Assertion[] = [];
  for (const [i, line] of lines.entries()) {
    const parsed = parseAssertion(line);
    if ('error' in parsed) return { error: `JSON check ${i + 1}: ${parsed.error}` };
    assertions.push(parsed);
  }
  return { assertions };
}

function lookup(root: unknown, path: (string | number)[]): unknown {
  let current: unknown = root;
  for (const key of path) {
    if (current === null || current === undefined) return undefined;
    if (key === 'length' && (Array.isArray(current) || typeof current === 'string')) {
      current = current.length;
      continue;
    }
    if (typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

function show(value: unknown): string {
  if (value === undefined) return 'nothing';
  const text = JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Returns null when the check passes, or a message describing what was found instead. */
export function evaluate(assertion: Assertion, json: unknown): string | null {
  const actual = lookup(json, assertion.path);
  const expected = assertion.value;
  let pass: boolean;
  switch (assertion.op) {
    case 'exists':
      pass = actual !== undefined;
      break;
    case 'not exists':
      pass = actual === undefined;
      break;
    case '==':
      pass = equal(actual, expected);
      break;
    case '!=':
      pass = !equal(actual, expected);
      break;
    case 'contains':
      pass =
        (typeof actual === 'string' && typeof expected === 'string' && actual.includes(expected)) ||
        (Array.isArray(actual) && actual.some((item) => equal(item, expected)));
      break;
    default: {
      if (typeof actual !== 'number') {
        pass = false;
        break;
      }
      const n = expected as number;
      pass =
        assertion.op === '>' ? actual > n : assertion.op === '>=' ? actual >= n : assertion.op === '<' ? actual < n : actual <= n;
    }
  }
  return pass ? null : `${assertion.source} failed (got ${show(actual)})`;
}
