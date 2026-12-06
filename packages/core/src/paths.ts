export type PathSegment = { kind: 'static'; value: string } | { kind: 'param'; name: string };

export function splitSegments(input: string): PathSegment[] {
  const pathname = stripOrigin(input).split('?')[0]?.split('#')[0] ?? '';
  return pathname
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      const brace = /^\{([^{}]+)\}$/.exec(segment);
      if (brace?.[1]) return { kind: 'param', name: brace[1] };
      const colon = /^:([A-Za-z_][\w-]*)$/.exec(segment);
      if (colon?.[1]) return { kind: 'param', name: colon[1] };
      return { kind: 'static', value: segment };
    });
}

export function pathsMatch(contractPath: string, callPath: string): boolean {
  const contract = splitSegments(contractPath);
  const call = splitSegments(callPath);
  if (contract.length !== call.length) return false;
  for (let index = 0; index < contract.length; index += 1) {
    const left = contract[index];
    const right = call[index];
    if (!left || !right) return false;
    if (left.kind === 'static' && right.kind === 'static') {
      if (left.value !== right.value) return false;
      continue;
    }
    if (left.kind === 'param') continue;
    return false;
  }
  return true;
}

export function pathSpecificity(contractPath: string, callPath: string): number {
  const contract = splitSegments(contractPath);
  const call = splitSegments(callPath);
  let score = 0;
  for (let index = 0; index < contract.length; index += 1) {
    const left = contract[index];
    const right = call[index];
    if (left?.kind === 'static' && right?.kind === 'static' && left.value === right.value)
      score += 2;
  }
  return score;
}

function stripOrigin(value: string): string {
  if (/^https?:\/\//i.test(value) && !value.includes('{')) {
    try {
      return new URL(value).pathname;
    } catch {
      return value.replace(/^https?:\/\/[^/]+/i, '');
    }
  }
  return value.replace(/^https?:\/\/[^/]+/i, '');
}
