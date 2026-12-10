import { TaskContextError } from '../errors.js';
import type { TaskContextOptions, TaskContextRequest } from '../types.js';
import { loadPassiveIntelligenceContribution } from './load.js';
import { packIntelligenceSection, reserveIntelligenceBudget } from './pack.js';
import type { IntelligenceContextSection, PassiveIntelligenceContribution } from './types.js';

export function resolveIntelligenceContribution(
  options: TaskContextOptions,
): PassiveIntelligenceContribution | null {
  if (options.includeIntelligence !== true) return null;
  if (options.intelligence) return options.intelligence;
  if (!options.intelligenceProjectRoot) {
    throw new TaskContextError(
      'includeIntelligence requires intelligenceProjectRoot or a preloaded intelligence contribution',
    );
  }
  return loadPassiveIntelligenceContribution({
    projectRoot: options.intelligenceProjectRoot,
    projectId: options.intelligenceProjectId,
  });
}

export function buildIntelligenceSectionForRequest(
  contribution: PassiveIntelligenceContribution,
  request: TaskContextRequest,
  intelligenceBudget: number,
  options: TaskContextOptions,
): IntelligenceContextSection {
  const symbols = (request.symbols ?? []).map((s) =>
    typeof s === 'string' ? s : s.name,
  );
  const operations = (request.operations ?? []).map((o) =>
    typeof o === 'string' ? o : `${o.method} ${o.path}`,
  );
  return packIntelligenceSection(
    contribution,
    {
      nodeIds: request.nodeIds,
      symbols,
      files: request.files,
      operations,
      description: request.description ?? null,
    },
    intelligenceBudget,
    options.intelligenceLimits,
  );
}

export { reserveIntelligenceBudget };
