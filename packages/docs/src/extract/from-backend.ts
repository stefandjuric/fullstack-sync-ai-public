import type { AspNetUnifiedAnalysis } from '@fssync/core';
import type { BackendRawObservation } from './normalize.js';

function spanEnd(span: {
  line: number;
  column: number;
  endLine?: number | null;
  endColumn?: number | null;
}): { endLine: number; endColumn: number } {
  return {
    endLine: span.endLine ?? span.line,
    endColumn: span.endColumn ?? span.column,
  };
}

function mapBusinessRuleKind(
  kind: string,
  summary: string,
): BackendRawObservation['category'] {
  const k = `${kind} ${summary}`.toLowerCase();
  if (k.includes('auth') || k.includes('authorize') || k.includes('forbid')) return 'authorization';
  if (k.includes('owner') || k.includes('tenant')) return 'ownership';
  if (k.includes('status') || k.includes('published') || k.includes('transition')) {
    return 'state-transition';
  }
  if (k.includes('persist') || k.includes('duplicate') || k.includes('exist')) {
    return 'persistence-constraint';
  }
  if (
    k.includes('exception') ||
    k.includes('early-return') ||
    k.includes('guard') ||
    k.includes('isnull') ||
    k.includes('validation') ||
    k.includes('quantity') ||
    k.includes('required')
  ) {
    return 'validation';
  }
  if (k.includes('calc')) return 'calculation';
  return 'business-invariant';
}

/**
 * Map existing ASP.NET / Roslyn analyzer outputs into backend raw observations.
 * Does not invent enforcement for declared-only attributes.
 */
export function collectBackendRawObservations(
  analysis: AspNetUnifiedAnalysis,
): BackendRawObservation[] {
  const out: BackendRawObservation[] = [];

  for (const rule of analysis.roslyn?.businessRules ?? []) {
    const ends = spanEnd(rule.span);
    const provenance = (rule.provenance ?? 'observed') as string;
    out.push({
      id: rule.id,
      source: 'roslyn-business-rule',
      category: mapBusinessRuleKind(rule.kind, rule.summary),
      classification:
        provenance === 'observed'
          ? 'observed'
          : provenance === 'inferred'
            ? 'inferred'
            : 'unresolved',
      confidence: provenance === 'observed' ? 'high' : 'medium',
      description: `Backend ${rule.kind}: ${rule.summary}`,
      conditionText: rule.summary,
      rejectionOutcome: rule.kind.includes('exception') ? 'exception' : 'early-return',
      ownerSymbol: rule.ownerSymbol,
      file: rule.span.file,
      startLine: rule.span.line,
      startColumn: rule.span.column,
      endLine: ends.endLine,
      endColumn: ends.endColumn,
      evidenceLines: rule.evidence.length > 0 ? rule.evidence : [rule.summary],
      limitations: [
        'Static control-flow observation; does not prove all alternate paths.',
        'Does not prove runtime exception propagation or HTTP mapping.',
      ],
    });
  }

  for (const auth of analysis.roslyn?.authDeclarations ?? []) {
    const ends = spanEnd(auth.span);
    const namedPolicyOnly = auth.policies.length > 0 && auth.roles.length === 0;
    out.push({
      id: `auth:${auth.target}:${auth.kind}:${auth.span.line}`,
      source: 'roslyn-auth',
      category: 'authorization',
      classification: 'observed',
      confidence: namedPolicyOnly ? 'medium' : 'high',
      description: namedPolicyOnly
        ? `Authorization metadata references named policy without inlined definition.`
        : `Authorization metadata ${auth.kind} on ${auth.target}.`,
      conditionText:
        auth.roles.length > 0
          ? `roles=${auth.roles.join(',')}`
          : auth.policies.length > 0
            ? `policies=${auth.policies.join(',')}`
            : auth.kind,
      actor: auth.roles[0],
      ownerSymbol: auth.target,
      file: auth.span.file,
      startLine: auth.span.line,
      startColumn: auth.span.column,
      endLine: ends.endLine,
      endColumn: ends.endColumn,
      evidenceLines: [
        `${auth.kind} roles=[${auth.roles.join(',')}] policies=[${auth.policies.join(',')}]`,
      ],
      limitations: [
        auth.securityGuarantee ?? 'none-static-observation-only',
        'Static authorization metadata is not proof of effective runtime security.',
        ...(namedPolicyOnly
          ? ['Named policy definition was not available to the analyzer.']
          : []),
      ],
    });
  }

  // Fallback / supplement: route authMetadata from unified routes (static or roslyn)
  for (const route of analysis.routes) {
    for (const meta of route.authMetadata) {
      if (analysis.roslyn?.authDeclarations?.length) {
        // Prefer roslyn authDeclarations when present; still record RequireAuthorization on minimal APIs if unique
        if (!meta.includes('RequireAuthorization') && !meta.includes('AllowAnonymous')) continue;
      }
      const policyMatch = /Policy\s*=\s*"([^"]+)"/.exec(meta);
      const rolesMatch = /Roles\s*=\s*"([^"]+)"/.exec(meta);
      out.push({
        id: `static-auth:${route.id}:${meta}`,
        source: 'static-auth',
        category: 'authorization',
        classification: 'observed',
        confidence: policyMatch ? 'medium' : 'high',
        description: `Route auth metadata on ${route.handlerName}: ${meta}`,
        conditionText: `${meta}|handler=${route.handlerName}|file=${route.file}`,
        actor: rolesMatch?.[1]?.split(',')[0]?.trim(),
        ownerSymbol: route.handlerName,
        file: route.file,
        startLine: route.line,
        startColumn: route.column,
        endLine: route.line,
        endColumn: route.column,
        evidenceLines: [
          meta,
          `handler=${route.handlerName}`,
          `file=${route.file}`,
          `route=${route.canonicalPath ?? route.rawPath ?? route.id}`,
        ],
        graphNodeId: route.id,
        limitations: [
          'Static auth metadata observation only.',
          ...(policyMatch
            ? [`Named policy "${policyMatch[1]}" definition not expanded.`]
            : []),
        ],
      });
    }
  }

  for (const dto of analysis.declaredDtos ?? []) {
    for (const field of dto.fields ?? []) {
      const decorators = field.validationDecorators ?? [];
      if (!field.required && decorators.length === 0) continue;
      out.push({
        id: `dto-val:${dto.name}.${field.name}`,
        source: 'dto-validation',
        category: 'validation',
        classification: 'observed',
        confidence: 'medium',
        description: field.required
          ? `DTO field ${dto.name}.${field.name} marked required (declared).`
          : `DTO field ${dto.name}.${field.name} declares validation ${decorators.join(', ')}.`,
        conditionText:
          decorators.length > 0
            ? decorators.join('|')
            : `required=${field.required}`,
        ownerSymbol: `${dto.name}.${field.name}`,
        file: dto.file,
        startLine: dto.line,
        startColumn: dto.column,
        endLine: dto.line,
        endColumn: dto.column,
        evidenceLines: [
          `${dto.name}.${field.name} required=${field.required} validation=[${decorators.join(',')}]`,
        ],
        declaredOnly: true,
        limitations: [
          'Declared DTO/DataAnnotation constraint; request-pipeline enforcement not confirmed.',
        ],
      });
    }
  }

  // FluentValidation rule strings on DTOs (from Roslyn dto.fluentValidationRules via adapter — check if mapped)
  // ExtractedRouteDto may not expose fluent rules; read from roslyn extras by scanning raw response through declared names
  // When roslyn present, re-read is not available on ExtractedRouteDto — skip unless we extend adapter.
  // Use businessRules + dto validation as primary.

  for (const model of analysis.roslyn?.efModels ?? []) {
    const keyProps = model.properties.filter((p) => p.isKey);
    if (keyProps.length === 0) continue;
    const ends = spanEnd(model.span);
    out.push({
      id: `ef-key:${model.entityName}`,
      source: 'ef-constraint',
      category: 'persistence-constraint',
      classification: 'observed',
      confidence: 'medium',
      description: `EF model ${model.entityName} declares key property constraints.`,
      conditionText: `keys=${keyProps.map((p) => p.name).join(',')}`,
      ownerSymbol: model.entityName,
      file: model.span.file,
      startLine: model.span.line,
      startColumn: model.span.column,
      endLine: ends.endLine,
      endColumn: ends.endColumn,
      evidenceLines: keyProps.map((p) => `${p.name}:${p.typeText}:key`),
      declaredOnly: true,
      limitations: [
        'Declared EF constraint; database enforcement and migration state not verified.',
      ],
    });
  }

  return out;
}
