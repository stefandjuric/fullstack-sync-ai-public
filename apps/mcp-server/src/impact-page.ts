import {
  redactText,
  type ChangeImpact,
  type ImpactedNode,
  type ProjectGraphDiagnostic,
} from '@fssync/core';

export interface ImpactTiming {
  cached: boolean;
  analysisDurationMs: number;
  queryDurationMs: number;
}

export interface ImpactPage extends ChangeImpact {
  ok: true;
  cached: boolean;
  analysisDurationMs: number;
  queryDurationMs: number;
}

export function presentImpact(impact: ChangeImpact, timing: ImpactTiming): ImpactPage {
  return {
    ok: true,
    ...impact,
    cached: timing.cached,
    analysisDurationMs: timing.analysisDurationMs,
    queryDurationMs: timing.queryDurationMs,
    message: impact.message === undefined ? undefined : redactText(impact.message),
    impacted: impact.impacted.map(publicImpacted),
    omissions: impact.omissions.map((item) => ({ ...item, detail: redactText(item.detail) })),
    diagnostics: impact.diagnostics.map(publicDiagnostic),
  };
}

function publicImpacted(node: ImpactedNode): ImpactedNode {
  return {
    ...node,
    edges: node.edges.map((edge) => ({
      ...edge,
      evidence: edge.evidence.map((item) => redactText(item)),
    })),
  };
}

function publicDiagnostic(item: ProjectGraphDiagnostic): ProjectGraphDiagnostic {
  return {
    ...item,
    detail: redactText(item.detail),
    ...(item.classificationEvidence
      ? { classificationEvidence: item.classificationEvidence.map((entry) => redactText(entry)) }
      : {}),
  };
}
