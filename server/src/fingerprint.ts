import { createHash } from 'node:crypto';

/** Returns the first stack frame with line/column numbers and query strings removed. */
function topFrame(stack: string | null): string {
  if (!stack) return '';
  const frame = stack
    .split('\n')
    .map((line) => line.trim())
    .find((line) => /^at\s/.test(line) || line.includes('@'));
  if (!frame) return '';
  return frame.replace(/\?[^)\s:]*/g, '').replace(/:\d+(?::\d+)?/g, '');
}

/**
 * Groups "the same" error together: same message (digits ignored) thrown from the same
 * function and file. Minified builds that rename files per deploy will start a new group
 * after each release.
 */
export function fingerprint(message: string, stack: string | null): string {
  const normalizedMessage = message.replace(/\d+/g, 'N').slice(0, 200);
  return createHash('sha1').update(`${normalizedMessage}|${topFrame(stack)}`).digest('hex').slice(0, 16);
}
