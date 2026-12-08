import type {
  BusinessRuleRecord,
  ConditionComparisonResult,
  StructuredCondition,
} from '../types.js';

type Opaque = { readonly kind: 'opaque'; readonly evidenceIds: readonly string[] };

/**
 * Bounded deterministic comparator for structured conditions (F9.5).
 * Does not execute application expressions or unrestricted symbolic reasoning.
 */
export function compareStructuredConditions(
  previous: StructuredCondition | Opaque | undefined,
  current: StructuredCondition | Opaque | undefined,
): { readonly result: ConditionComparisonResult; readonly note: string } {
  if (!previous && !current) {
    return { result: 'equivalent', note: 'Both sides lack a structured condition.' };
  }
  if (!previous || !current) {
    return {
      result: 'unresolved',
      note: 'One side lacks a structured condition.',
    };
  }
  if (previous.kind === 'opaque' || current.kind === 'opaque') {
    return {
      result: 'unresolved',
      note: 'Opaque conditions are not machine-compared.',
    };
  }

  if (previous.kind !== current.kind) {
    // truthy vs falsy on same subject may be complements, not contradictions
    if (
      (previous.kind === 'truthy' && current.kind === 'falsy') ||
      (previous.kind === 'falsy' && current.kind === 'truthy')
    ) {
      if (normalize(previous.subject) === normalize(current.subject)) {
        return {
          result: 'contradictory',
          note: 'Truthy/falsy polarity flipped on the same subject (guard polarity).',
        };
      }
    }
    if (
      (previous.kind === 'equals' && current.kind === 'not-equals') ||
      (previous.kind === 'not-equals' && current.kind === 'equals')
    ) {
      if (
        normalize(previous.subject) === normalize(current.subject) &&
        normalize(previous.value) === normalize(current.value)
      ) {
        return {
          result: 'contradictory',
          note: 'Equality polarity flipped for the same subject/value.',
        };
      }
    }
    return {
      result: 'changed-not-directionally-comparable',
      note: `Condition kind changed from ${previous.kind} to ${current.kind}.`,
    };
  }

  if (previous.kind === 'custom' || current.kind === 'custom') {
    const a = normalize(previous.raw);
    const b = normalize(current.raw);
    if (a === b) return { result: 'equivalent', note: 'Custom raw conditions match after normalize.' };
    const directional = compareNumericBounds(a, b);
    if (directional) return directional;
    const membership = compareSetMembership(a, b);
    if (membership) return membership;
    const booleanCombo = compareBooleanCombo(a, b);
    if (booleanCombo) return booleanCombo;
    return {
      result: 'changed-not-directionally-comparable',
      note: 'Custom conditions differ; not directionally comparable.',
    };
  }

  const sameSubject = normalize(previous.subject) === normalize(current.subject);
  const sameValue = normalize(previous.value) === normalize(current.value);
  if (sameSubject && sameValue) {
    return { result: 'equivalent', note: 'Subject/value/kind match within supported semantics.' };
  }
  if (sameSubject && !sameValue) {
    const prevNum = parseNumber(previous.value);
    const curNum = parseNumber(current.value);
    if (prevNum !== undefined && curNum !== undefined) {
      if (previous.kind === 'equals') {
        return {
          result: 'changed-not-directionally-comparable',
          note: 'Equality target literal changed.',
        };
      }
    }
    // Enum/literal state change
    return {
      result: 'changed-not-directionally-comparable',
      note: 'Same subject, different compared value/literal.',
    };
  }

  return {
    result: 'unresolved',
    note: 'Subjects differ; operands may not share compatible semantics.',
  };
}

export function compareRuleConditions(
  previous: BusinessRuleRecord,
  current: BusinessRuleRecord,
): { readonly result: ConditionComparisonResult; readonly note: string } {
  return compareStructuredConditions(previous.condition, current.condition);
}

export function compareOutcomes(
  previous: BusinessRuleRecord,
  current: BusinessRuleRecord,
): { readonly changed: boolean; readonly note: string } {
  const a = normalize(previous.observedOutcome);
  const b = normalize(current.observedOutcome);
  const ra = normalize(previous.rejectionOutcome);
  const rb = normalize(current.rejectionOutcome);
  if (a === b && ra === rb) {
    return { changed: false, note: 'Outcomes unchanged.' };
  }
  return {
    changed: true,
    note: `Outcome delta: observed ${a || '(none)'}→${b || '(none)'}; rejection ${ra || '(none)'}→${rb || '(none)'}.`,
  };
}

function compareNumericBounds(
  previousRaw: string,
  currentRaw: string,
): { readonly result: ConditionComparisonResult; readonly note: string } | undefined {
  const prev = parseBound(previousRaw);
  const cur = parseBound(currentRaw);
  if (!prev || !cur) return undefined;
  if (prev.subject !== cur.subject || prev.op !== cur.op) return undefined;
  if (prev.value === cur.value) {
    return { result: 'equivalent', note: 'Numeric bounds match.' };
  }
  // For upper bounds ( <= / < ): lower threshold = strengthened; higher = weakened
  if (prev.op === '<=' || prev.op === '<') {
    if (cur.value < prev.value) {
      return { result: 'strengthened', note: 'Upper bound tightened.' };
    }
    if (cur.value > prev.value) {
      return { result: 'weakened', note: 'Upper bound relaxed.' };
    }
  }
  // For lower bounds ( >= / > ): higher threshold = strengthened
  if (prev.op === '>=' || prev.op === '>') {
    if (cur.value > prev.value) {
      return { result: 'strengthened', note: 'Lower bound raised.' };
    }
    if (cur.value < prev.value) {
      return { result: 'weakened', note: 'Lower bound lowered.' };
    }
  }
  return {
    result: 'changed-not-directionally-comparable',
    note: 'Numeric bound changed without clear strengthen/weaken direction.',
  };
}

function parseBound(
  raw: string,
): { subject: string; op: string; value: number } | undefined {
  const m = raw.match(/^([\w.]+)\s*(<=|>=|<|>)\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return undefined;
  return { subject: m[1]!.toLowerCase(), op: m[2]!, value: Number(m[3]) };
}

/** Bounded `subject in (a, b, …)` membership compare — no expression evaluation. */
function compareSetMembership(
  previousRaw: string,
  currentRaw: string,
): { readonly result: ConditionComparisonResult; readonly note: string } | undefined {
  const prev = parseMembership(previousRaw);
  const cur = parseMembership(currentRaw);
  if (!prev || !cur) return undefined;
  if (prev.subject !== cur.subject) return undefined;
  const prevSet = new Set(prev.values);
  const curSet = new Set(cur.values);
  const same =
    prevSet.size === curSet.size && [...prevSet].every((v) => curSet.has(v));
  if (same) {
    return { result: 'equivalent', note: 'Set membership conditions match.' };
  }
  const prevSubset = [...prevSet].every((v) => curSet.has(v));
  const curSubset = [...curSet].every((v) => prevSet.has(v));
  // Larger allowed set weakens a positive membership guard; smaller strengthens.
  if (curSubset && !prevSubset) {
    return { result: 'strengthened', note: 'Allowed membership set narrowed.' };
  }
  if (prevSubset && !curSubset) {
    return { result: 'weakened', note: 'Allowed membership set widened.' };
  }
  return {
    result: 'changed-not-directionally-comparable',
    note: 'Membership sets differ without subset relationship.',
  };
}

function parseMembership(
  raw: string,
): { subject: string; values: string[] } | undefined {
  const m = raw.match(/^([\w.]+)\s+in\s*\(([^)]+)\)$/i);
  if (!m) return undefined;
  const values = m[2]!
    .split(',')
    .map((v) => v.trim().toLowerCase().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  if (values.length === 0) return undefined;
  return { subject: m[1]!.toLowerCase(), values };
}

/**
 * Bounded AND/OR clause compare for explicit `a AND b` / `a OR b` custom raw forms.
 * Does not expand arbitrary boolean algebra.
 */
function compareBooleanCombo(
  previousRaw: string,
  currentRaw: string,
): { readonly result: ConditionComparisonResult; readonly note: string } | undefined {
  const prev = parseBooleanCombo(previousRaw);
  const cur = parseBooleanCombo(currentRaw);
  if (!prev || !cur) return undefined;
  if (prev.op !== cur.op) {
    return {
      result: 'changed-not-directionally-comparable',
      note: `Boolean combinator changed (${prev.op} → ${cur.op}).`,
    };
  }
  const prevParts = new Set(prev.parts);
  const curParts = new Set(cur.parts);
  const same =
    prevParts.size === curParts.size && [...prevParts].every((p) => curParts.has(p));
  if (same) {
    return { result: 'equivalent', note: `${prev.op.toUpperCase()} clauses match.` };
  }
  const prevSubset = [...prevParts].every((p) => curParts.has(p));
  const curSubset = [...curParts].every((p) => prevParts.has(p));
  if (prev.op === 'and') {
    // More conjuncts → stronger; fewer → weaker
    if (prevSubset && !curSubset) {
      return { result: 'strengthened', note: 'AND conjunction gained clauses.' };
    }
    if (!prevSubset && curSubset) {
      return { result: 'weakened', note: 'AND conjunction lost clauses.' };
    }
  }
  if (prev.op === 'or') {
    // More disjuncts → weaker acceptance; fewer → stronger
    if (!prevSubset && curSubset) {
      return { result: 'strengthened', note: 'OR disjunction narrowed.' };
    }
    if (prevSubset && !curSubset) {
      return { result: 'weakened', note: 'OR disjunction widened.' };
    }
  }
  return {
    result: 'changed-not-directionally-comparable',
    note: 'Boolean combination changed without clear strengthen/weaken direction.',
  };
}

function parseBooleanCombo(
  raw: string,
): { op: 'and' | 'or'; parts: string[] } | undefined {
  const andParts = raw.split(/\s+and\s+/i).map((p) => p.trim()).filter(Boolean);
  if (andParts.length >= 2 && !/\s+or\s+/i.test(raw)) {
    return {
      op: 'and',
      parts: andParts.map((p) => p.toLowerCase()).sort((a, b) => a.localeCompare(b)),
    };
  }
  const orParts = raw.split(/\s+or\s+/i).map((p) => p.trim()).filter(Boolean);
  if (orParts.length >= 2 && !/\s+and\s+/i.test(raw)) {
    return {
      op: 'or',
      parts: orParts.map((p) => p.toLowerCase()).sort((a, b) => a.localeCompare(b)),
    };
  }
  return undefined;
}

function parseNumber(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value.trim());
  return Number.isFinite(n) ? n : undefined;
}

function normalize(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}
