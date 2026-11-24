import type { TaskContextEnvelope } from './types.js';

/**
 * Labels for one task. These are independent of graph distance.
 * A short semantic distance does not make a node relevant, and a relevant
 * operation can sit several edges away from the seed.
 */
export interface TaskRelevance {
  operations: readonly string[];
  nodeNames: readonly string[];
  /** `file:line` of diagnostics that belong to the task. */
  diagnostics: readonly string[];
}

export interface BudgetRetention {
  characterBudget: number;
  serializedCharacters: number;
  budgetTruncated: boolean;
  boundedByDepth: boolean;
  unretrievedBeyondDepth: number;
  returnedNodes: number;
  omittedNodes: number;
  omittedRelationships: number;
  globalDiagnostics: number;
  taskScopedDiagnostics: number;
  returnedDiagnostics: number;
  omittedDiagnostics: number;
  returnedOperations: readonly string[];
  retainedOperations: readonly string[];
  missingOperations: readonly string[];
  retainedRelevantNodes: readonly string[];
  missingRelevantNodes: readonly string[];
  proximateNodes: readonly string[];
  retainedRelevantDiagnostics: readonly string[];
  missingRelevantDiagnostics: readonly string[];
  nearestRetrievedDistance: number | null;
  farthestRetrievedDistance: number | null;
}

export function operationKey(method: string, path: string): string {
  return `${method} ${path}`;
}

export function diagnosticKey(file: string, line: number): string {
  return `${file}:${line}`;
}

/** Scores one assembled envelope. It does not retrieve or rerank. */
export function scoreBudgetRetention(
  envelope: TaskContextEnvelope,
  relevance: TaskRelevance,
): BudgetRetention {
  const returnedOperations = envelope.operations.map((operation) =>
    operationKey(operation.method, operation.path),
  );
  const operationSet = new Set(returnedOperations);
  const relevantOperations = new Set(relevance.operations);
  const retainedOperations = relevance.operations.filter((operation) =>
    operationSet.has(operation),
  );
  const names = new Set(envelope.nodes.map((node) => node.name));
  const retainedRelevantNodes = relevance.nodeNames.filter((name) => names.has(name));
  const relevantNames = new Set(relevance.nodeNames);
  const proximateNodes = envelope.nodes
    .filter(
      (node) =>
        node.role !== 'seed' &&
        !relevantNames.has(node.name) &&
        !(node.type === 'API_OPERATION' && relevantOperations.has(node.name)),
    )
    .map((node) => node.name);
  const diagnosticSet = new Set(
    envelope.diagnostics.map((item) => diagnosticKey(item.file, item.line)),
  );
  const retainedRelevantDiagnostics = relevance.diagnostics.filter((key) => diagnosticSet.has(key));
  const distances = envelope.nodes
    .filter((node) => node.role !== 'seed')
    .map((node) => node.distance);
  return {
    characterBudget: envelope.retrieval.characterBudget,
    serializedCharacters: envelope.retrieval.serializedCharacters,
    budgetTruncated: envelope.retrieval.budgetTruncated,
    boundedByDepth: envelope.retrieval.boundedByDepth,
    unretrievedBeyondDepth: envelope.retrieval.unretrievedBeyondDepth,
    returnedNodes: envelope.nodes.length,
    omittedNodes: envelope.retrieval.omittedByBudget.nodes,
    omittedRelationships: envelope.retrieval.omittedByBudget.relationships,
    globalDiagnostics: envelope.diagnosticSummary.globalCount,
    taskScopedDiagnostics: envelope.diagnosticSummary.taskScopedCount,
    returnedDiagnostics: envelope.diagnosticSummary.returnedCount,
    omittedDiagnostics: envelope.diagnosticSummary.excludedByBudget,
    returnedOperations,
    retainedOperations,
    missingOperations: relevance.operations.filter((operation) => !operationSet.has(operation)),
    retainedRelevantNodes,
    missingRelevantNodes: relevance.nodeNames.filter((name) => !names.has(name)),
    proximateNodes,
    retainedRelevantDiagnostics,
    missingRelevantDiagnostics: relevance.diagnostics.filter((key) => !diagnosticSet.has(key)),
    nearestRetrievedDistance: distances.length === 0 ? null : Math.min(...distances),
    farthestRetrievedDistance: distances.length === 0 ? null : Math.max(...distances),
  };
}
