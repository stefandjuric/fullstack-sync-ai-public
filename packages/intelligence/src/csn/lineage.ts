import type { ProviderDiagnostic, FreshnessState } from '../types.js';
import type {
  CsnDefinition,
  CsnElementOrigin,
  CsnElementOriginKind,
  CsnLineageEdge,
  CsnLineageKind,
  CsnLineageResolution,
} from './types.js';

export const CSN_LINEAGE_MAX_INCLUDE_DEPTH = 16;
export const CSN_LINEAGE_MAX_EDGES = 50_000;
export const CSN_LINEAGE_MAX_CANDIDATES = 8;
export const CSN_LINEAGE_MAX_PROJECTION_CHAIN = 16;

export interface ResolveCsnLineageOptions {
  readonly freshness?: FreshnessState;
  readonly evidenceIds?: readonly string[];
  readonly maxIncludeDepth?: number;
  readonly maxEdges?: number;
  readonly maxCandidates?: number;
  readonly maxProjectionChain?: number;
  /** Source-index extend hits: target FQN → contributor file:line reasons. */
  readonly extensionContributions?: ReadonlyMap<
    string,
    readonly { readonly contributorId: string; readonly reason: string }[]
  >;
  /** Source-index annotate hits: target FQN → contributor ids. */
  readonly annotationContributions?: ReadonlyMap<
    string,
    readonly { readonly contributorId: string; readonly reason: string }[]
  >;
}

export interface ResolveCsnLineageResult {
  readonly definitions: CsnDefinition[];
  readonly lineage: CsnLineageEdge[];
  readonly diagnostics: ProviderDiagnostic[];
}

function edgeId(
  kind: CsnLineageKind,
  from: string,
  to: string,
  elementName?: string,
): string {
  const el = elementName ? `#${elementName}` : '';
  return `csn-lin:${kind}:${from}->${to}${el}`;
}

function mapFreshness(freshness: FreshnessState | undefined): CsnLineageEdge['freshness'] {
  if (freshness === 'current') return 'current';
  if (freshness === 'stale') return 'stale';
  return 'unknown';
}

function resolveIncludeTarget(
  name: string,
  byQualified: ReadonlyMap<string, CsnDefinition>,
  byLocal: ReadonlyMap<string, CsnDefinition[]>,
): { readonly resolution: CsnLineageResolution; readonly targets: string[] } {
  if (byQualified.has(name)) {
    return { resolution: 'exact', targets: [name] };
  }
  const local = byLocal.get(name) ?? [];
  if (local.length === 1) {
    return { resolution: 'exact', targets: [local[0]!.qualifiedName] };
  }
  if (local.length > 1) {
    return {
      resolution: 'ambiguous',
      targets: local.map((d) => d.qualifiedName).slice(0, CSN_LINEAGE_MAX_CANDIDATES),
    };
  }
  // External / missing definition — keep the stated identity as unresolved target.
  return { resolution: 'unresolved', targets: [name] };
}

function collectTransitiveIncludes(
  start: CsnDefinition,
  byQualified: ReadonlyMap<string, CsnDefinition>,
  byLocal: ReadonlyMap<string, CsnDefinition[]>,
  maxDepth: number,
  diagnostics: ProviderDiagnostic[],
): {
  readonly edges: Array<{
    readonly from: string;
    readonly to: string;
    readonly kind: 'includes-aspect' | 'inherits-from';
    readonly resolution: CsnLineageResolution;
    readonly candidates?: string[];
  }>;
  /** elementName → contributing definition QNs (aspect or entity). */
  readonly elementContributors: Map<string, string[]>;
} {
  const edges: Array<{
    readonly from: string;
    readonly to: string;
    readonly kind: 'includes-aspect' | 'inherits-from';
    readonly resolution: CsnLineageResolution;
    readonly candidates?: string[];
  }> = [];
  const elementContributors = new Map<string, string[]>();
  const stack: Array<{ def: CsnDefinition; depth: number; path: Set<string> }> = [
    { def: start, depth: 0, path: new Set([start.qualifiedName]) },
  ];
  const visitedPairs = new Set<string>();

  while (stack.length > 0) {
    const { def, depth, path } = stack.pop()!;
    if (depth >= maxDepth) {
      diagnostics.push({
        code: 'csn-lineage-include-depth',
        severity: 'warning',
        message: `Include traversal depth capped at ${maxDepth} under ${start.qualifiedName}`,
        stage: 'normalize',
        detail: def.qualifiedName,
      });
      continue;
    }
    for (const inc of def.includes ?? []) {
      const pair = `${def.qualifiedName}=>${inc}`;
      if (visitedPairs.has(pair)) continue;
      visitedPairs.add(pair);

      const resolved = resolveIncludeTarget(inc, byQualified, byLocal);
      const primary = resolved.targets[0]!;
      if (path.has(primary)) {
        diagnostics.push({
          code: 'csn-lineage-include-cycle',
          severity: 'warning',
          message: `Cyclic include involving ${def.qualifiedName} → ${primary}`,
          stage: 'normalize',
        });
        edges.push({
          from: def.qualifiedName,
          to: primary,
          kind: 'includes-aspect',
          resolution: 'unresolved',
          candidates: resolved.targets,
        });
        continue;
      }

      const targetDef = byQualified.get(primary);
      const kind: 'includes-aspect' | 'inherits-from' =
        targetDef?.kind === 'entity' || targetDef?.kind === 'projection'
          ? 'inherits-from'
          : 'includes-aspect';

      edges.push({
        from: def.qualifiedName,
        to: primary,
        kind,
        resolution: resolved.resolution,
        ...(resolved.resolution === 'ambiguous' ? { candidates: resolved.targets } : {}),
      });

      if (targetDef) {
        // Element origins attribute only direct include contributors of `start`.
        // Transitive includes still emit edges so deeper origin can be walked.
        if (def.qualifiedName === start.qualifiedName) {
          for (const el of targetDef.elements) {
            const list = elementContributors.get(el.name) ?? [];
            if (!list.includes(targetDef.qualifiedName)) {
              list.push(targetDef.qualifiedName);
              elementContributors.set(el.name, list);
            }
          }
        }
        if ((targetDef.includes?.length ?? 0) > 0) {
          const nextPath = new Set(path);
          nextPath.add(primary);
          stack.push({ def: targetDef, depth: depth + 1, path: nextPath });
        }
      }
    }
  }

  return { edges, elementContributors };
}

function pushEdge(
  lineage: CsnLineageEdge[],
  diagnostics: ProviderDiagnostic[],
  maxEdges: number,
  edge: CsnLineageEdge,
): boolean {
  if (lineage.length >= maxEdges) {
    if (!diagnostics.some((d) => d.code === 'csn-lineage-edges-truncated')) {
      diagnostics.push({
        code: 'csn-lineage-edges-truncated',
        severity: 'warning',
        message: `Lineage edge count capped at ${maxEdges}`,
        stage: 'normalize',
      });
    }
    return false;
  }
  lineage.push(edge);
  return true;
}

function classifyElementOrigin(
  elementName: string,
  owner: CsnDefinition,
  contributors: readonly string[],
  projectionSource: string | undefined,
  renamedFrom: string | undefined,
  generated: boolean,
): CsnElementOrigin {
  if (generated) {
    return {
      elementName,
      ownerQualifiedName: owner.qualifiedName,
      originKind: 'generated',
      resolution: 'inferred',
      confidence: 'low',
      reason: 'Element appears compiler-generated or virtual',
      evidenceIds: [],
    };
  }
  if (renamedFrom) {
    return {
      elementName,
      ownerQualifiedName: owner.qualifiedName,
      originKind: 'renamed',
      originQualifiedName: projectionSource,
      originElementName: renamedFrom,
      resolution: 'exact',
      confidence: 'high',
      reason: 'Projection column alias',
      evidenceIds: [],
    };
  }
  if (contributors.length > 1) {
    return {
      elementName,
      ownerQualifiedName: owner.qualifiedName,
      originKind: 'unknown',
      resolution: 'ambiguous',
      confidence: 'low',
      reason: 'Multiple include contributors expose this element name',
      evidenceIds: [],
      candidates: contributors.slice(0, CSN_LINEAGE_MAX_CANDIDATES),
    };
  }
  if (contributors.length === 1) {
    const origin = contributors[0]!;
    return {
      elementName,
      ownerQualifiedName: owner.qualifiedName,
      originKind: 'aspect-contributed',
      originQualifiedName: origin,
      originElementName: elementName,
      resolution: 'exact',
      confidence: 'high',
      reason: 'Element name matches included aspect/entity contribution',
      evidenceIds: [],
    };
  }
  if (projectionSource) {
    return {
      elementName,
      ownerQualifiedName: owner.qualifiedName,
      originKind: 'projected',
      originQualifiedName: projectionSource,
      originElementName: elementName,
      resolution: 'inferred',
      confidence: 'medium',
      reason: 'Element on projection without explicit alias column',
      evidenceIds: [],
    };
  }
  return {
    elementName,
    ownerQualifiedName: owner.qualifiedName,
    originKind: 'direct',
    originQualifiedName: owner.qualifiedName,
    originElementName: elementName,
    resolution: 'exact',
    confidence: 'high',
    reason: 'No include/projection contribution matched; treated as directly declared',
    evidenceIds: [],
  };
}

function looksGenerated(elementName: string, owner: CsnDefinition): boolean {
  const el = owner.elements.find((e) => e.name === elementName);
  if (!el) return false;
  if (el.annotations.some((a) => a.key === '@Core.Computed' || a.key === '@Virtual')) {
    return true;
  }
  // Foreign-key shadow: Foo_ID beside association Foo
  if (elementName.endsWith('_ID')) {
    const base = elementName.slice(0, -3);
    if (owner.elements.some((e) => e.name === base && (e.associationTarget || e.compositionTarget))) {
      return true;
    }
  }
  return false;
}

/**
 * Resolve CSN-local semantic lineage (F15.4).
 * Does not mutate `@fssync/graph` and does not invoke the CAP compiler.
 */
export function resolveCsnLineage(
  definitions: readonly CsnDefinition[],
  options: ResolveCsnLineageOptions = {},
): ResolveCsnLineageResult {
  const freshness = mapFreshness(options.freshness);
  const evidenceIds = options.evidenceIds ?? [];
  const maxIncludeDepth = options.maxIncludeDepth ?? CSN_LINEAGE_MAX_INCLUDE_DEPTH;
  const maxEdges = options.maxEdges ?? CSN_LINEAGE_MAX_EDGES;
  const maxCandidates = options.maxCandidates ?? CSN_LINEAGE_MAX_CANDIDATES;
  const maxProjectionChain = options.maxProjectionChain ?? CSN_LINEAGE_MAX_PROJECTION_CHAIN;
  const diagnostics: ProviderDiagnostic[] = [];
  const lineage: CsnLineageEdge[] = [];

  const byQualified = new Map(definitions.map((d) => [d.qualifiedName, d]));
  const byLocal = new Map<string, CsnDefinition[]>();
  for (const d of definitions) {
    const list = byLocal.get(d.localName) ?? [];
    list.push(d);
    byLocal.set(d.localName, list);
  }

  const claimFor = (
    resolution: CsnLineageResolution,
  ): CsnLineageEdge['claimClass'] =>
    resolution === 'inferred' || resolution === 'ambiguous' ? 'inferred' : 'imported-tool-claim';

  const confidenceFor = (
    resolution: CsnLineageResolution,
  ): CsnLineageEdge['confidence'] => {
    if (resolution === 'exact') return 'high';
    if (resolution === 'inferred') return 'medium';
    return 'low';
  };

  const nextDefinitions: CsnDefinition[] = [];

  for (const def of definitions) {
    const elementOrigins: CsnElementOrigin[] = [];
    const includeWalk = collectTransitiveIncludes(
      def,
      byQualified,
      byLocal,
      maxIncludeDepth,
      diagnostics,
    );

    for (const inc of includeWalk.edges) {
      pushEdge(lineage, diagnostics, maxEdges, {
        id: edgeId(inc.kind, inc.from, inc.to),
        kind: inc.kind,
        from: inc.from,
        to: inc.to,
        resolution: freshness === 'stale' && inc.resolution === 'exact' ? 'exact' : inc.resolution,
        confidence: confidenceFor(inc.resolution),
        freshness,
        claimClass: claimFor(inc.resolution),
        reason:
          inc.kind === 'inherits-from'
            ? 'CSN includes references an entity/projection'
            : 'CSN includes references an aspect or reusable definition',
        evidenceIds,
        ...(inc.candidates ? { candidates: inc.candidates.slice(0, maxCandidates) } : {}),
        ...(freshness === 'stale'
          ? { note: 'Artifact or inventory freshness is stale; do not treat as verified current.' }
          : {}),
      });
    }

    // declared-in when location is known
    if (def.location?.resolvedPath && def.location.resolution === 'resolved') {
      const locationFresh =
        def.location.locationFreshness === 'current'
          ? 'current'
          : def.location.locationFreshness === 'stale'
            ? 'stale'
            : freshness;
      // Artifact/inventory staleness dominates — never label as verified current.
      const edgeFreshness =
        freshness === 'stale' || locationFresh === 'stale' ? 'stale' : locationFresh;
      pushEdge(lineage, diagnostics, maxEdges, {
        id: edgeId('declared-in', def.qualifiedName, def.location.resolvedPath),
        kind: 'declared-in',
        from: def.qualifiedName,
        to: def.location.resolvedPath,
        resolution: def.location.locationOrigin === 'ambiguous' ? 'ambiguous' : 'exact',
        confidence: def.location.confidence ?? 'medium',
        freshness: edgeFreshness,
        claimClass: 'imported-tool-claim',
        reason: 'Definition location from compiler or source-navigation enrichment',
        evidenceIds,
        ...(def.location.candidates && def.location.candidates.length > 0
          ? {
              candidates: def.location.candidates
                .map((c) => `${c.file}:${c.startLine}`)
                .slice(0, maxCandidates),
            }
          : {}),
        ...(edgeFreshness === 'stale'
          ? { note: 'Stale artifact or source — not verified current.' }
          : {}),
      });
    }

    // uses-type for type aliases
    if (def.kind === 'type' && def.typeRef) {
      const targetResolved = byQualified.has(def.typeRef) || def.typeRef.startsWith('cds.');
      pushEdge(lineage, diagnostics, maxEdges, {
        id: edgeId('uses-type', def.qualifiedName, def.typeRef),
        kind: 'uses-type',
        from: def.qualifiedName,
        to: def.typeRef,
        resolution: targetResolved ? 'exact' : 'unresolved',
        confidence: targetResolved ? 'high' : 'low',
        freshness,
        claimClass: 'imported-tool-claim',
        reason: 'Type alias underlying type reference',
        evidenceIds,
      });
    }

    // Extension contributions (CSN kind extend + optional source index)
    if (def.kind === 'extend' && def.extendTarget) {
      pushEdge(lineage, diagnostics, maxEdges, {
        id: edgeId('contributed-by-extension', def.extendTarget, def.qualifiedName),
        kind: 'contributed-by-extension',
        from: def.extendTarget,
        to: def.qualifiedName,
        resolution: 'exact',
        confidence: 'high',
        freshness,
        claimClass: 'imported-tool-claim',
        reason: 'CSN extend definition contributes to target',
        evidenceIds,
      });
    }
    const extHits = options.extensionContributions?.get(def.qualifiedName);
    if (extHits) {
      for (const hit of extHits.slice(0, maxCandidates)) {
        pushEdge(lineage, diagnostics, maxEdges, {
          id: edgeId('contributed-by-extension', def.qualifiedName, hit.contributorId),
          kind: 'contributed-by-extension',
          from: def.qualifiedName,
          to: hit.contributorId,
          resolution: 'exact',
          confidence: 'high',
          freshness,
          claimClass: 'imported-tool-claim',
          reason: hit.reason,
          evidenceIds,
        });
      }
    }

    const annHits = options.annotationContributions?.get(def.qualifiedName);
    if (annHits) {
      for (const hit of annHits.slice(0, maxCandidates)) {
        pushEdge(lineage, diagnostics, maxEdges, {
          id: edgeId('annotation-origin', def.qualifiedName, hit.contributorId),
          kind: 'annotation-origin',
          from: def.qualifiedName,
          to: hit.contributorId,
          resolution: 'exact',
          confidence: 'medium',
          freshness,
          claimClass: 'imported-tool-claim',
          reason: hit.reason,
          evidenceIds,
        });
      }
    } else if (def.annotations.length > 0) {
      // Direct annotation applications retained on the definition — origin is the definition itself.
      pushEdge(lineage, diagnostics, maxEdges, {
        id: edgeId('annotation-origin', def.qualifiedName, def.qualifiedName),
        kind: 'annotation-origin',
        from: def.qualifiedName,
        to: def.qualifiedName,
        resolution: 'inferred',
        confidence: 'medium',
        freshness,
        claimClass: 'inferred',
        reason:
          'Annotations present on definition without separate annotate contribution evidence',
        evidenceIds,
      });
    }

    // Projection lineage
    if (def.projectionSource) {
      const sourceExists = byQualified.has(def.projectionSource);
      pushEdge(lineage, diagnostics, maxEdges, {
        id: edgeId('projected-from', def.qualifiedName, def.projectionSource),
        kind: 'projected-from',
        from: def.qualifiedName,
        to: def.projectionSource,
        resolution: sourceExists ? 'exact' : 'unresolved',
        confidence: sourceExists ? 'high' : 'low',
        freshness,
        claimClass: 'imported-tool-claim',
        reason: 'CSN projection.from / query.from',
        evidenceIds,
      });

      // Projection chain
      let cursor = def.projectionSource;
      const chainSeen = new Set<string>([def.qualifiedName]);
      for (let i = 0; i < maxProjectionChain; i += 1) {
        if (chainSeen.has(cursor)) {
          diagnostics.push({
            code: 'csn-lineage-projection-cycle',
            severity: 'warning',
            message: `Projection cycle involving ${def.qualifiedName}`,
            stage: 'normalize',
            detail: cursor,
          });
          break;
        }
        chainSeen.add(cursor);
        const next = byQualified.get(cursor);
        if (!next?.projectionSource) break;
        pushEdge(lineage, diagnostics, maxEdges, {
          id: edgeId('projected-from', cursor, next.projectionSource),
          kind: 'projected-from',
          from: cursor,
          to: next.projectionSource,
          resolution: byQualified.has(next.projectionSource) ? 'exact' : 'unresolved',
          confidence: 'high',
          freshness,
          claimClass: 'imported-tool-claim',
          reason: 'Projection chain step',
          evidenceIds,
        });
        cursor = next.projectionSource;
      }
    }

    const renameMap = new Map<string, string>();
    for (const col of def.projectionColumns ?? []) {
      if (col.excluded || col.wildcard) continue;
      const structuredPath =
        typeof col.sourcePath === 'string' && col.sourcePath.includes('.');
      if (structuredPath) {
        // Structured path like author.name as author — not a simple direct origin.
        pushEdge(lineage, diagnostics, maxEdges, {
          id: edgeId(
            'renamed-from',
            def.qualifiedName,
            def.projectionSource ?? col.sourcePath!,
            col.name,
          ),
          kind: 'renamed-from',
          from: def.qualifiedName,
          to: def.projectionSource ?? col.sourcePath!,
          elementName: col.name,
          resolution: 'inferred',
          confidence: 'medium',
          freshness,
          claimClass: 'inferred',
          reason: `Structured projection path ${col.sourcePath}; not a simple element copy`,
          evidenceIds,
          note: 'Complex path — origin is partial',
        });
        renameMap.set(col.name, col.sourcePath!);
      } else if (col.sourceName && col.name !== col.sourceName) {
        renameMap.set(col.name, col.sourceName);
        const source = def.projectionSource ?? '(unknown)';
        pushEdge(lineage, diagnostics, maxEdges, {
          id: edgeId('renamed-from', def.qualifiedName, source, col.name),
          kind: 'renamed-from',
          from: def.qualifiedName,
          to: source,
          elementName: col.name,
          resolution: def.projectionSource ? 'exact' : 'unresolved',
          confidence: 'high',
          freshness,
          claimClass: 'imported-tool-claim',
          reason: `Projection alias ${col.name} ← ${col.sourcePath ?? col.sourceName}`,
          evidenceIds,
        });
      }
    }

    // Association targets + redirects
    for (const el of def.elements) {
      const target = el.associationTarget ?? el.compositionTarget;
      if (!target) continue;
      pushEdge(lineage, diagnostics, maxEdges, {
        id: edgeId('association-target', def.qualifiedName, target, el.name),
        kind: 'association-target',
        from: def.qualifiedName,
        to: target,
        elementName: el.name,
        resolution: byQualified.has(target) ? 'exact' : 'unresolved',
        confidence: byQualified.has(target) ? 'high' : 'low',
        freshness,
        claimClass: 'imported-tool-claim',
        reason: el.compositionTarget ? 'Composition target' : 'Association target',
        evidenceIds,
      });

      if (def.projectionSource) {
        const sourceDef = byQualified.get(def.projectionSource);
        const sourceEl = sourceDef?.elements.find((e) => e.name === el.name);
        const sourceTarget = sourceEl?.associationTarget ?? sourceEl?.compositionTarget;
        if (sourceTarget && sourceTarget !== target) {
          pushEdge(lineage, diagnostics, maxEdges, {
            id: edgeId('redirected-to', `${def.projectionSource}.${el.name}`, target, el.name),
            kind: 'redirected-to',
            from: `${def.projectionSource}.${el.name}`,
            to: target,
            elementName: el.name,
            resolution: 'inferred',
            confidence: 'medium',
            freshness,
            claimClass: 'inferred',
            reason: `Association target redirected from ${sourceTarget} to ${target} under projection`,
            evidenceIds,
          });
        }
      }
    }

    // Element origins
    const contributorMap = includeWalk.elementContributors;
    for (const el of def.elements) {
      const contributors = contributorMap.get(el.name) ?? [];
      // Extension-contributed: element only on extend def targeting this entity — handled via edges;
      // when contributors empty and element also exists on an extend kind targeting us:
      let originKindOverride: CsnElementOriginKind | undefined;
      const extendDefs = definitions.filter(
        (d) => d.kind === 'extend' && d.extendTarget === def.qualifiedName,
      );
      const extendHit = extendDefs.find((d) => d.elements.some((e) => e.name === el.name));
      if (extendHit && contributors.length === 0 && !def.projectionSource) {
        originKindOverride = 'extension-contributed';
      }

      // Type reference on element
      if (
        el.declaredType &&
        !el.declaredType.startsWith('cds.') &&
        !el.associationTarget &&
        !el.compositionTarget
      ) {
        pushEdge(lineage, diagnostics, maxEdges, {
          id: edgeId('uses-type', `${def.qualifiedName}.${el.name}`, el.declaredType, el.name),
          kind: 'uses-type',
          from: def.qualifiedName,
          to: el.declaredType,
          elementName: el.name,
          resolution:
            byQualified.has(el.declaredType) || el.declaredType.includes('.')
              ? byQualified.has(el.declaredType)
                ? 'exact'
                : 'unresolved'
              : 'inferred',
          confidence: byQualified.has(el.declaredType) ? 'high' : 'medium',
          freshness,
          claimClass: 'imported-tool-claim',
          reason: 'Element declaredType reference',
          evidenceIds,
        });
      }

      if (looksGenerated(el.name, def)) {
        pushEdge(lineage, diagnostics, maxEdges, {
          id: edgeId('generated-origin', def.qualifiedName, el.name, el.name),
          kind: 'generated-origin',
          from: def.qualifiedName,
          to: el.name,
          elementName: el.name,
          resolution: 'inferred',
          confidence: 'low',
          freshness,
          claimClass: 'inferred',
          reason: 'Generated / virtual / foreign-key shadow heuristic',
          evidenceIds,
        });
      }

      let origin = classifyElementOrigin(
        el.name,
        def,
        contributors,
        def.projectionSource,
        renameMap.get(el.name),
        looksGenerated(el.name, def),
      );
      if (originKindOverride === 'extension-contributed') {
        origin = {
          ...origin,
          originKind: 'extension-contributed',
          originQualifiedName: extendHit!.qualifiedName,
          originElementName: el.name,
          resolution: 'exact',
          confidence: 'high',
          reason: 'Element contributed by CSN extend definition',
        };
      }
      // Inherited from entity include (not aspect)
      if (
        origin.originKind === 'aspect-contributed' &&
        origin.originQualifiedName &&
        byQualified.get(origin.originQualifiedName)?.kind === 'entity'
      ) {
        origin = { ...origin, originKind: 'inherited', reason: 'Element inherited via entity include' };
      }
      elementOrigins.push(origin);
    }

    elementOrigins.sort((a, b) => a.elementName.localeCompare(b.elementName));
    nextDefinitions.push({
      ...def,
      ...(elementOrigins.length > 0 ? { elementOrigins } : {}),
    });
  }

  // Deduplicate lineage by id (projection chains may re-emit).
  const seen = new Set<string>();
  const deduped: CsnLineageEdge[] = [];
  for (const edge of lineage) {
    if (seen.has(edge.id)) continue;
    seen.add(edge.id);
    deduped.push(edge);
  }
  deduped.sort((a, b) => a.id.localeCompare(b.id));
  nextDefinitions.sort((a, b) => a.qualifiedName.localeCompare(b.qualifiedName));

  return { definitions: nextDefinitions, lineage: deduped, diagnostics };
}

/**
 * Collect extend / annotate contribution hints from a CDS source index.
 */
export function contributionsFromCdsIndex(
  declarations: readonly {
    readonly kind: string;
    readonly qualifiedName: string;
    readonly file: string;
    readonly nameToken: { readonly startLine: number };
    readonly localName: string;
  }[],
): {
  readonly extensionContributions: Map<
    string,
    { readonly contributorId: string; readonly reason: string }[]
  >;
  readonly annotationContributions: Map<
    string,
    { readonly contributorId: string; readonly reason: string }[]
  >;
} {
  const extensionContributions = new Map<
    string,
    { readonly contributorId: string; readonly reason: string }[]
  >();
  const annotationContributions = new Map<
    string,
    { readonly contributorId: string; readonly reason: string }[]
  >();
  for (const d of declarations) {
    if (d.kind === 'extend') {
      const target = d.qualifiedName;
      const contributorId = `${d.file}:${d.nameToken.startLine}`;
      const list = extensionContributions.get(target) ?? [];
      list.push({
        contributorId,
        reason: `Source extend declaration in ${d.file}:${d.nameToken.startLine}`,
      });
      extensionContributions.set(target, list);
    }
    if (d.kind === 'annotate') {
      const target = d.qualifiedName;
      const contributorId = `${d.file}:${d.nameToken.startLine}`;
      const list = annotationContributions.get(target) ?? [];
      list.push({
        contributorId,
        reason: `Source annotate declaration in ${d.file}:${d.nameToken.startLine}`,
      });
      annotationContributions.set(target, list);
    }
  }
  return { extensionContributions, annotationContributions };
}
