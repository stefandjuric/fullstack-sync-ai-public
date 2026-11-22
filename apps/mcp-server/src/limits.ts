/** Hard cap for one tool result. Agents can page with get_findings filters. */
export const DEFAULT_MAX_OUTPUT_CHARS = 256 * 1024;

export interface BoundedOutput {
  payload: Record<string, unknown>;
  text: string;
}

/**
 * Shrink a tool payload until its JSON fits. Findings are dropped first.
 * The summary and coverage objects are kept when they fit on their own.
 */
export function boundOutput(payload: Record<string, unknown>, maxChars: number): BoundedOutput {
  const direct = JSON.stringify(payload);
  if (direct.length <= maxChars) return { payload, text: direct };

  const findings = Array.isArray(payload.findings) ? payload.findings : null;
  if (!findings) {
    return overflow(maxChars);
  }

  let low = 0;
  let high = findings.length;
  let best: BoundedOutput | null = null;
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const candidate = {
      ...payload,
      findings: findings.slice(0, count),
      truncated: true,
      omittedFindings: findings.length - count,
    };
    const text = JSON.stringify(candidate);
    if (text.length <= maxChars) {
      best = { payload: candidate, text };
      low = count + 1;
    } else {
      high = count - 1;
    }
  }
  if (best) return best;

  const withoutFindings = {
    ...payload,
    findings: [],
    truncated: true,
    omittedFindings: findings.length,
    note: 'Result exceeded the output limit. Call get_findings with a filter or a smaller limit.',
  };
  const reduced = JSON.stringify(withoutFindings);
  if (reduced.length <= maxChars) return { payload: withoutFindings, text: reduced };
  return overflow(maxChars);
}

function overflow(maxChars: number): BoundedOutput {
  const payload = {
    ok: false,
    truncated: true,
    message: 'Result exceeded the output limit.',
  };
  const text = JSON.stringify(payload);
  if (text.length <= maxChars) return { payload, text };
  return { payload, text: text.slice(0, Math.max(0, maxChars)) };
}
