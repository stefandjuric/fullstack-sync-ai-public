import type { ProviderDiagnostic, ResolvedSourceLocation } from '../types.js';
import { extractAnnotations } from './annotations.js';
import type {
  CsnCardinality,
  CsnDefinition,
  CsnDefinitionKind,
  CsnElement,
  CsnImportLimits,
  CsnOperation,
  CsnParameter,
  CsnProjectionColumn,
  CsnRelationship,
  CsnUnsupportedEntry,
} from './types.js';

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function csnId(qualifiedName: string): string {
  return `csn:${qualifiedName}`;
}

export function splitQualifiedName(qualifiedName: string): {
  readonly namespace?: string;
  readonly localName: string;
} {
  const idx = qualifiedName.lastIndexOf('.');
  if (idx <= 0) return { localName: qualifiedName };
  return {
    namespace: qualifiedName.slice(0, idx),
    localName: qualifiedName.slice(idx + 1),
  };
}

function parseCardinality(raw: unknown): CsnCardinality | undefined {
  const rec = asRecord(raw);
  if (!rec) return undefined;
  const min = typeof rec.min === 'number' ? rec.min : undefined;
  const max =
    rec.max === '*' || typeof rec.max === 'number' || rec.max === undefined
      ? (rec.max as number | '*' | undefined)
      : undefined;
  if (min === undefined && max === undefined) return undefined;
  return { min, max };
}

function positiveLine(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return undefined;
  return value;
}

/**
 * Compiler `$location` / `location` capture.
 * An absent end is a start-only point (end equals start). A present end is the name token.
 * End coordinates are never invented from the start.
 */
function locationFromRecord(
  record: Record<string, unknown>,
  projectRootRelativeResolver: (
    file: string,
  ) => ResolvedSourceLocation | undefined,
): ResolvedSourceLocation | undefined {
  const loc = asRecord(record.$location) ?? asRecord(record.location);
  if (!loc) return undefined;
  const file =
    (typeof loc.file === 'string' && loc.file) ||
    (typeof loc.path === 'string' && loc.path) ||
    (typeof loc.filename === 'string' && loc.filename) ||
    undefined;
  if (!file) {
    return {
      resolution: 'unresolved',
      rejectionReason: 'location-without-file',
      locationOrigin: 'unresolved',
      locationFreshness: 'unknown',
      confidence: 'low',
    };
  }
  const resolved = projectRootRelativeResolver(file);
  if (!resolved) return undefined;

  const line = positiveLine(loc.line);
  const column = positiveLine(loc.col) ?? positiveLine(loc.column);
  const endLine = positiveLine(loc.endLine);
  const endColumn = positiveLine(loc.endCol) ?? positiveLine(loc.endColumn);
  const origin: ResolvedSourceLocation['locationOrigin'] =
    resolved.resolution === 'rejected' ? 'unresolved' : 'compiler-declared';

  if (line === undefined) {
    return {
      ...resolved,
      locationOrigin: origin,
      locationFreshness: 'unknown',
      confidence: 'low',
    };
  }

  const startColumn = column ?? 1;
  const authenticEnd =
    endLine !== undefined &&
    endColumn !== undefined &&
    (endLine > line || (endLine === line && endColumn >= startColumn));

  return {
    ...resolved,
    startLine: line,
    startColumn,
    span: {
      startLine: line,
      startColumn,
      endLine: authenticEnd ? endLine : line,
      endColumn: authenticEnd ? endColumn : startColumn,
    },
    spanCompleteness: authenticEnd ? 'name-token' : 'start-only',
    locationOrigin: origin,
    locationFreshness: 'unknown',
    confidence: origin === 'compiler-declared' ? 'medium' : 'low',
  };
}

function mapDefinitionKind(rawKind: unknown, record: Record<string, unknown>): CsnDefinitionKind {
  if (typeof rawKind === 'string') {
    switch (rawKind) {
      case 'entity':
        if (record.projection || record.query) return 'projection';
        return 'entity';
      case 'type':
        return 'type';
      case 'service':
        return 'service';
      case 'namespace':
      case 'context':
        return 'namespace';
      case 'action':
        return 'action';
      case 'function':
        return 'function';
      case 'annotation':
        return 'annotation-application';
      case 'aspect':
        return 'aspect';
      case 'extend':
        return 'extend';
      case 'event':
        return 'other-unsupported';
      default:
        return 'other-unsupported';
    }
  }
  // Structural inference when kind omitted
  if (record.elements && typeof record.elements === 'object') return 'entity';
  if (record.actions || record.functions) return 'service';
  return 'other-unsupported';
}

/** Resolve CSN `from` / `ref` forms to a single qualified name when unambiguous. */
export function csnRefToQualifiedName(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) return value;
  const rec = asRecord(value);
  if (!rec) return undefined;
  if (typeof rec.ref === 'string' && rec.ref.length > 0) return rec.ref;
  if (Array.isArray(rec.ref) && rec.ref.length > 0 && rec.ref.every((x) => typeof x === 'string')) {
    const parts = rec.ref as string[];
    return parts.length === 1 ? parts[0]! : parts.join('.');
  }
  if (typeof rec.id === 'string' && rec.id.length > 0) return rec.id;
  return undefined;
}

function parseIncludes(record: Record<string, unknown>, limits: CsnImportLimits): string[] {
  const raw = record.includes;
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw.slice(0, limits.maxElementsPerDefinition)) {
    if (typeof item === 'string' && item.length > 0) {
      out.push(item);
      continue;
    }
    const qn = csnRefToQualifiedName(item);
    if (qn) out.push(qn);
  }
  return out;
}

function parseProjectionColumns(
  record: Record<string, unknown>,
  limits: CsnImportLimits,
): CsnProjectionColumn[] {
  const projection = asRecord(record.projection) ?? asRecord(record.query);
  if (!projection) return [];
  const out: CsnProjectionColumn[] = [];
  const columns = projection.columns;
  if (Array.isArray(columns)) {
    for (const col of columns.slice(0, limits.maxElementsPerDefinition)) {
      if (col === '*' || col === '.*') {
        out.push({ name: '*', wildcard: true });
        continue;
      }
      if (typeof col === 'string') {
        out.push({ name: col, sourceName: col });
        continue;
      }
      const rec = asRecord(col);
      if (!rec) continue;
      if (rec.val === '*' || rec.ref === '*') {
        out.push({ name: '*', wildcard: true });
        continue;
      }
      const alias = typeof rec.as === 'string' ? rec.as : undefined;
      let sourcePath: string | undefined;
      let sourceName: string | undefined;
      if (Array.isArray(rec.ref) && rec.ref.every((x) => typeof x === 'string')) {
        const parts = rec.ref as string[];
        sourcePath = parts.join('.');
        sourceName = parts[parts.length - 1];
      } else if (typeof rec.ref === 'string') {
        sourcePath = rec.ref;
        sourceName = rec.ref.includes('.') ? rec.ref.slice(rec.ref.lastIndexOf('.') + 1) : rec.ref;
      } else if (typeof rec.xpr !== 'undefined' || typeof rec.func !== 'undefined') {
        // Unsupported calculated / expression columns — name only when aliased.
        if (alias) {
          out.push({ name: alias, sourceName: undefined, sourcePath: undefined });
        }
        continue;
      }
      const name = alias ?? sourceName;
      if (!name) continue;
      out.push({
        name,
        ...(sourceName ? { sourceName } : {}),
        ...(sourcePath ? { sourcePath } : {}),
      });
    }
  }
  const excluding = projection.excluding;
  if (Array.isArray(excluding)) {
    for (const name of excluding.slice(0, limits.maxElementsPerDefinition)) {
      if (typeof name === 'string' && name.length > 0) {
        out.push({ name, excluded: true, sourceName: name });
      }
    }
  }
  return out;
}

function parseParameters(raw: unknown, limits: CsnImportLimits): CsnParameter[] {
  const rec = asRecord(raw);
  if (!rec) return [];
  const out: CsnParameter[] = [];
  for (const [name, value] of Object.entries(rec).slice(0, limits.maxElementsPerDefinition)) {
    const param = asRecord(value) ?? {};
    out.push({
      name,
      declaredType: typeof param.type === 'string' ? param.type : undefined,
      notNull: param.notNull === true || param.nullable === false ? true : undefined,
    });
  }
  return out;
}

function parseOperations(
  parentQualifiedName: string,
  record: Record<string, unknown>,
  limits: CsnImportLimits,
  allowlist: readonly string[],
  resolveLoc: (file: string) => ResolvedSourceLocation | undefined,
  omission: { count: number },
  parentIsEntity = false,
): CsnOperation[] {
  const out: CsnOperation[] = [];
  // Compiler CSN keeps bound actions *and* functions in an entity's `actions` bag,
  // each carrying its own `kind`.
  const groups: Array<{ bag: unknown; kind: 'action' | 'function'; bound: boolean }> = [
    { bag: record.actions, kind: 'action', bound: parentIsEntity },
    { bag: record.functions, kind: 'function', bound: parentIsEntity },
  ];
  // Bound ops sometimes live under entity elements with kind action/function — handled separately.
  for (const group of groups) {
    const bag = asRecord(group.bag);
    if (!bag) continue;
    for (const [name, value] of Object.entries(bag).slice(0, 256)) {
      const op = asRecord(value) ?? {};
      const ann = extractAnnotations(op, allowlist, limits);
      omission.count += ann.omittedCount;
      const id = csnId(`${parentQualifiedName}.${group.kind === 'action' ? 'actions' : 'functions'}.${name}`);
      out.push({
        name,
        id,
        kind: op.kind === 'function' || op.kind === 'action' ? op.kind : group.kind,
        bound: group.bound,
        parentQualifiedName,
        parameters: parseParameters(op.params ?? op.parameters, limits),
        returnsType: typeof op.returns === 'string' ? op.returns : typeof asRecord(op.returns)?.type === 'string' ? String(asRecord(op.returns)!.type) : undefined,
        annotations: ann.retained,
        location: locationFromRecord(op, resolveLoc),
      });
    }
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  return out;
}

function parseElements(
  parentQualifiedName: string,
  elementsRaw: unknown,
  limits: CsnImportLimits,
  allowlist: readonly string[],
  resolveLoc: (file: string) => ResolvedSourceLocation | undefined,
  relationships: CsnRelationship[],
  definitionNames: ReadonlySet<string>,
  omission: { count: number },
  depth = 0,
): CsnElement[] {
  const bag = asRecord(elementsRaw);
  if (!bag || depth > 8) return [];
  const out: CsnElement[] = [];
  for (const [name, value] of Object.entries(bag).slice(0, limits.maxElementsPerDefinition)) {
    const el = asRecord(value) ?? {};
    const ann = extractAnnotations(el, allowlist, limits);
    omission.count += ann.omittedCount;
    const declaredType = typeof el.type === 'string' ? el.type : undefined;
    const target =
      (typeof el.target === 'string' && el.target) ||
      (declaredType === 'cds.Association' || declaredType === 'cds.Composition'
        ? typeof el.target === 'string'
          ? el.target
          : undefined
        : undefined);
    const isAssociation =
      declaredType === 'cds.Association' ||
      el.type === 'cds.Association' ||
      (typeof target === 'string' && el.on !== undefined && declaredType !== 'cds.Composition');
    const isComposition =
      declaredType === 'cds.Composition' || el.type === 'cds.Composition';

    let associationTarget: string | undefined;
    let compositionTarget: string | undefined;
    if (isComposition && typeof (el.target ?? target) === 'string') {
      compositionTarget = String(el.target ?? target);
    } else if ((isAssociation || typeof el.target === 'string') && typeof (el.target ?? target) === 'string') {
      associationTarget = String(el.target ?? target);
    }

    const cardinality = parseCardinality(el.cardinality);
    const id = csnId(`${parentQualifiedName}.elements.${name}`);
    const structured = el.elements
      ? parseElements(
          `${parentQualifiedName}.elements.${name}`,
          el.elements,
          limits,
          allowlist,
          resolveLoc,
          relationships,
          definitionNames,
          omission,
          depth + 1,
        )
      : undefined;

    if (associationTarget || compositionTarget) {
      const to = associationTarget ?? compositionTarget!;
      const type = compositionTarget ? 'composes' : 'associates';
      const relId = `csn-rel:${parentQualifiedName}.${name}->${to}`;
      if (relationships.length < limits.maxRelationships) {
        relationships.push({
          id: relId,
          type,
          from: parentQualifiedName,
          to,
          elementName: name,
          cardinality,
          onCondition: typeof el.on === 'string' ? el.on.slice(0, limits.maxStringLength) : undefined,
          targetResolved: definitionNames.has(to),
        });
      }
    }

    // Bound operations nested as elements with kind action/function are recorded as elements only;
    // explicit actions/functions bags are preferred for operations[].
    out.push({
      name,
      id,
      declaredType,
      key: el.key === true ? true : undefined,
      notNull: el.notNull === true || el.nullable === false ? true : undefined,
      length: typeof el.length === 'number' ? el.length : undefined,
      precision: typeof el.precision === 'number' ? el.precision : undefined,
      scale: typeof el.scale === 'number' ? el.scale : undefined,
      defaultValue: el.default !== undefined ? el.default : undefined,
      associationTarget,
      compositionTarget,
      cardinality,
      structuredElements: structured && structured.length > 0 ? structured : undefined,
      annotations: ann.retained,
      location: locationFromRecord(el, resolveLoc),
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export interface NormalizeCsnResult {
  readonly definitions: CsnDefinition[];
  readonly relationships: CsnRelationship[];
  readonly unsupported: CsnUnsupportedEntry[];
  readonly diagnostics: ProviderDiagnostic[];
  readonly namespaces: string[];
  readonly annotationOmissionCount: number;
}

export function normalizeCsnDefinitions(
  definitionsMap: Record<string, unknown>,
  options: {
    readonly limits: CsnImportLimits;
    readonly allowlist: readonly string[];
    readonly resolveLocation: (file: string) => ResolvedSourceLocation | undefined;
  },
): NormalizeCsnResult {
  const { limits, allowlist, resolveLocation } = options;
  const diagnostics: ProviderDiagnostic[] = [];
  const unsupported: CsnUnsupportedEntry[] = [];
  const relationships: CsnRelationship[] = [];
  const definitions: CsnDefinition[] = [];
  const namespaces = new Set<string>();
  const omission = { count: 0 };
  const definitionNames = new Set(Object.keys(definitionsMap));

  const entries = Object.entries(definitionsMap);
  if (entries.length > limits.maxDefinitions) {
    diagnostics.push({
      code: 'csn-definitions-truncated',
      severity: 'warning',
      message: `Definition count ${entries.length} exceeds maxDefinitions ${limits.maxDefinitions}; excess skipped.`,
      stage: 'normalize',
    });
  }

  for (const [qualifiedName, value] of entries.slice(0, limits.maxDefinitions)) {
    const record = asRecord(value);
    if (!record) {
      unsupported.push({
        qualifiedName,
        reason: 'definition-value-not-object',
      });
      continue;
    }
    const rawKind = typeof record.kind === 'string' ? record.kind : undefined;
    const kind = mapDefinitionKind(rawKind, record);
    const parts = splitQualifiedName(qualifiedName);
    if (parts.namespace) namespaces.add(parts.namespace);

    if (kind === 'other-unsupported') {
      unsupported.push({
        qualifiedName,
        reason: `unsupported-definition-kind:${rawKind ?? 'unknown'}`,
      });
      diagnostics.push({
        code: 'csn-unsupported-definition',
        severity: 'warning',
        message: `Unsupported CSN definition kind for ${qualifiedName}`,
        stage: 'normalize',
        detail: rawKind,
      });
      // Still emit a stub definition for identity stability
    }

    const ann = extractAnnotations(record, allowlist, limits);
    omission.count += ann.omittedCount;

    const elements =
      kind === 'entity' ||
      kind === 'type' ||
      kind === 'projection' ||
      kind === 'service' ||
      kind === 'aspect' ||
      kind === 'extend'
        ? parseElements(
            qualifiedName,
            record.elements,
            limits,
            allowlist,
            resolveLocation,
            relationships,
            definitionNames,
            omission,
          )
        : [];

    const operations =
      kind === 'service' || kind === 'entity' || kind === 'projection'
        ? parseOperations(
            qualifiedName,
            record,
            limits,
            allowlist,
            resolveLocation,
            omission,
            kind !== 'service',
          )
        : [];

    // Bound ops as element kind action/function
    const elementBag = asRecord(record.elements);
    if (elementBag) {
      for (const [elName, elVal] of Object.entries(elementBag)) {
        const el = asRecord(elVal);
        if (!el) continue;
        if (el.kind === 'action' || el.kind === 'function') {
          const opKind = el.kind as 'action' | 'function';
          const opAnn = extractAnnotations(el, allowlist, limits);
          omission.count += opAnn.omittedCount;
          operations.push({
            name: elName,
            id: csnId(`${qualifiedName}.${opKind === 'action' ? 'actions' : 'functions'}.${elName}`),
            kind: opKind,
            bound: true,
            parentQualifiedName: qualifiedName,
            parameters: parseParameters(el.params ?? el.parameters, limits),
            returnsType:
              typeof el.returns === 'string'
                ? el.returns
                : typeof asRecord(el.returns)?.type === 'string'
                  ? String(asRecord(el.returns)!.type)
                  : undefined,
            annotations: opAnn.retained,
            location: locationFromRecord(el, resolveLocation),
          });
        }
      }
      operations.sort((a, b) => a.id.localeCompare(b.id));
    }

    let projectionSource: string | undefined;
    const projection = asRecord(record.projection);
    if (typeof record.projection === 'string') {
      projectionSource = record.projection;
    } else if (projection) {
      projectionSource =
        typeof projection.from === 'string'
          ? projection.from
          : csnRefToQualifiedName(projection.from);
    }
    if (!projectionSource) {
      const query = asRecord(record.query);
      if (query) {
        projectionSource =
          typeof query.from === 'string' ? query.from : csnRefToQualifiedName(query.from);
      }
    }

    const projectionColumns = parseProjectionColumns(record, limits);

    const includes = parseIncludes(record, limits);

    let typeRef: string | undefined;
    if (kind === 'type' && typeof record.type === 'string') {
      typeRef = record.type;
    }

    let extendTarget: string | undefined;
    if (kind === 'extend') {
      if (typeof record['@cds.extend'] === 'string') extendTarget = record['@cds.extend'];
      else if (typeof record.extends === 'string') extendTarget = record.extends;
      else if (typeof record.target === 'string') extendTarget = record.target;
      else {
        // CAP often names extend defs as the target FQN with kind extend.
        extendTarget = qualifiedName;
      }
    }

    const serviceExposed: string[] = [];
    if (kind === 'service') {
      // Entities nested under service via dotted names in definitions map (service.Entity)
      for (const name of definitionNames) {
        if (name.startsWith(`${qualifiedName}.`) && name !== qualifiedName) {
          serviceExposed.push(name);
        }
      }
      // Also entities listed under entities map
      const entitiesBag = asRecord(record.entities);
      if (entitiesBag) {
        for (const key of Object.keys(entitiesBag)) {
          const q = key.includes('.') ? key : `${qualifiedName}.${key}`;
          if (!serviceExposed.includes(q)) serviceExposed.push(q);
        }
      }
      serviceExposed.sort();
    }

    const location = locationFromRecord(record, resolveLocation);
    if (!location) {
      diagnostics.push({
        code: 'source-location-missing',
        severity: 'info',
        message: `No source location for ${qualifiedName}`,
        stage: 'normalize',
      });
    }

    // Unresolved type refs on elements
    for (const el of elements) {
      if (el.declaredType && el.declaredType.startsWith('cds.') === false) {
        if (
          !definitionNames.has(el.declaredType) &&
          !el.associationTarget &&
          !el.compositionTarget &&
          el.declaredType.includes('.')
        ) {
          diagnostics.push({
            code: 'csn-unresolved-type-ref',
            severity: 'warning',
            message: `Unresolved type reference ${el.declaredType} on ${el.id}`,
            stage: 'normalize',
          });
        }
      }
    }

    definitions.push({
      id: csnId(qualifiedName),
      qualifiedName,
      kind,
      localName: parts.localName,
      namespace: parts.namespace,
      elements,
      operations,
      projectionSource,
      ...(projectionColumns.length > 0 ? { projectionColumns } : {}),
      ...(includes.length > 0 ? { includes } : {}),
      ...(typeRef ? { typeRef } : {}),
      ...(extendTarget ? { extendTarget } : {}),
      serviceExposedEntities: serviceExposed,
      annotations: ann.retained,
      location,
      rawKind,
    });
  }

  for (const rel of relationships) {
    if (!rel.targetResolved) {
      diagnostics.push({
        code: 'csn-unresolved-association-target',
        severity: 'warning',
        message: `Unresolved ${rel.type} target ${rel.to} from ${rel.from}`,
        stage: 'normalize',
      });
    }
  }

  // Cycle note (informational): detect simple mutual associations
  const assocPairs = new Set(
    relationships.filter((r) => r.type === 'associates').map((r) => `${r.from}=>${r.to}`),
  );
  for (const rel of relationships) {
    if (rel.type !== 'associates') continue;
    if (assocPairs.has(`${rel.to}=>${rel.from}`)) {
      diagnostics.push({
        code: 'csn-cyclic-association',
        severity: 'info',
        message: `Cyclic association between ${rel.from} and ${rel.to}`,
        stage: 'normalize',
      });
    }
    if (rel.from === rel.to) {
      diagnostics.push({
        code: 'csn-self-association',
        severity: 'info',
        message: `Self-referencing association on ${rel.from}`,
        stage: 'normalize',
      });
    }
  }

  definitions.sort((a, b) => a.qualifiedName.localeCompare(b.qualifiedName));
  relationships.sort((a, b) => a.id.localeCompare(b.id));
  unsupported.sort((a, b) => a.qualifiedName.localeCompare(b.qualifiedName));
  const ns = [...namespaces].sort();

  return {
    definitions,
    relationships,
    unsupported,
    diagnostics,
    namespaces: ns,
    annotationOmissionCount: omission.count,
  };
}
