import { createHash } from 'node:crypto';
import path from 'node:path';
import type {
  CapHandlerObservationResult,
  CapHandlerRegistrationObservation,
  CapImplScopeObservation,
  CapSelectorObservation,
} from '@fssync/react-analyzer';
import type { CsnDefinition, CsnImportSnapshot } from '../csn/types.js';
import type { ODataDefinition, ODataImportSnapshot } from '../odata/types.js';
import type { ProviderDiagnostic } from '../types.js';
import type {
  CapHandlerBinding,
  CapHandlerCallback,
  CapHandlerEventKind,
  CapHandlerRegistration,
  CapHandlerRelatedModel,
  CapHandlerResolution,
  CapHandlerScope,
  CapServiceBindingAuthority,
  CapServiceImplementation,
  CapServiceResolution,
} from './types.js';

/** `cds.requires.<Service>.impl` entries read from package.json / .cdsrc.json (JSON only). */
export interface CapConfigImpl {
  readonly service: string;
  readonly impl: string;
  readonly source: string;
}

export interface CapBindingInput {
  readonly observations: CapHandlerObservationResult;
  readonly csn: CsnImportSnapshot | null;
  readonly odata: ODataImportSnapshot | null;
  readonly configImpls: readonly CapConfigImpl[];
}

export interface CapBindingOutput {
  readonly services: CapServiceImplementation[];
  readonly scopes: CapHandlerScope[];
  readonly registrations: CapHandlerRegistration[];
  readonly diagnostics: ProviderDiagnostic[];
}

const CRUD_EVENTS = new Set(['READ', 'CREATE', 'UPDATE', 'DELETE', 'UPSERT']);
const DRAFT_EVENTS = new Set(['NEW', 'EDIT', 'CANCEL', 'draftActivate', 'draftPrepare', 'draftEdit']);
/** Upstream `srv-handlers.js` aliases. */
const EVENT_ALIASES: Readonly<Record<string, string>> = {
  SELECT: 'READ',
  GET: 'READ',
  PUT: 'UPDATE',
  PATCH: 'UPDATE',
  POST: 'CREATE',
  INSERT: 'CREATE',
  DISCARD: 'CANCEL',
};
const EXPANDED_EVENTS: Readonly<Record<string, readonly string[]>> = {
  SAVE: ['CREATE', 'UPSERT', 'UPDATE'],
  WRITE: ['CREATE', 'UPSERT', 'UPDATE'],
};
const SIBLING_SUBDIRS = ['', 'lib/', 'handlers/'] as const;
const SIBLING_EXTENSIONS = ['.ts', '.js', '.mjs'] as const;

interface ModelIndex {
  readonly defs: ReadonlyMap<string, CsnDefinition>;
  readonly services: readonly CsnDefinition[];
  readonly projectedFrom: ReadonlyMap<string, { to: string; resolution: CapHandlerRelatedModel['projectionResolution'] }>;
  readonly odataEntitySets: ReadonlyMap<string, string>;
  readonly odataOperations: ReadonlyMap<string, ODataDefinition[]>;
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function localName(qualified: string): string {
  const i = qualified.lastIndexOf('.');
  return i === -1 ? qualified : qualified.slice(i + 1);
}

function stemOf(file: string): string {
  return path.posix.basename(file).replace(/\.[^.]+$/, '');
}

function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function isEntityLike(def: CsnDefinition): boolean {
  return def.kind === 'entity' || def.kind === 'projection';
}

function annotationString(def: CsnDefinition, key: string): string | undefined {
  const hit = def.annotations.find((a) => a.key === key);
  return hit && typeof hit.value === 'string' ? hit.value : undefined;
}

function buildModelIndex(csn: CsnImportSnapshot | null, odata: ODataImportSnapshot | null): ModelIndex {
  const defs = new Map<string, CsnDefinition>();
  for (const def of csn?.definitions ?? []) defs.set(def.qualifiedName, def);
  const services = (csn?.definitions ?? [])
    .filter((d) => d.kind === 'service')
    .sort((a, b) => a.qualifiedName.localeCompare(b.qualifiedName));
  const projectedFrom = new Map<string, { to: string; resolution: CapHandlerRelatedModel['projectionResolution'] }>();
  for (const edge of csn?.lineage ?? []) {
    if (edge.kind === 'projected-from' && !edge.elementName && !projectedFrom.has(edge.from)) {
      projectedFrom.set(edge.from, { to: edge.to, resolution: edge.resolution });
    }
  }
  const odataEntitySets = new Map<string, string>();
  const odataOperations = new Map<string, ODataDefinition[]>();
  for (const def of odata?.definitions ?? []) {
    if (def.kind === 'entity-set' && def.entityType && !odataEntitySets.has(def.entityType)) {
      odataEntitySets.set(def.entityType, def.qualifiedName);
    }
    if (def.kind === 'action' || def.kind === 'function') {
      const list = odataOperations.get(def.qualifiedName) ?? [];
      list.push(def);
      odataOperations.set(def.qualifiedName, list);
    }
  }
  return { defs, services, projectedFrom, odataEntitySets, odataOperations };
}

function implCandidates(spec: string): string[] {
  const clean = toPosix(path.posix.normalize(spec.replace(/\\/g, '/'))).replace(/^\.\//, '');
  const stem = clean.replace(/\.(?:[cm]?js|[cm]?ts)$/, '');
  return [clean, `${stem}.ts`, `${stem}.js`, `${stem}.mjs`, `${stem}/index.ts`, `${stem}/index.js`];
}

function firstKnown(candidates: readonly string[], known: ReadonlySet<string>): string | undefined {
  for (const candidate of candidates) {
    if (candidate.startsWith('../') || candidate.startsWith('/')) continue;
    if (known.has(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Resolve an `@impl` / config path like upstream `factory.js`: a `./` spec is relative to
 * the declaring `.cds` file's directory (project root when unknown); anything else,
 * including `../`, is project-root relative. Paths leaving the project never resolve.
 */
function resolveImplSpec(
  spec: string,
  cdsFile: string | undefined,
  known: ReadonlySet<string>,
): { files: string[] } {
  const normalized = spec.replace(/\\/g, '/');
  const base = normalized.startsWith('./') && cdsFile ? path.posix.dirname(cdsFile) : '.';
  const joined = path.posix.normalize(path.posix.join(base, normalized));
  const hit = firstKnown(implCandidates(joined), known);
  return { files: hit ? [hit] : [] };
}

function siblingFile(cdsFile: string, known: ReadonlySet<string>): string | undefined {
  const dir = path.posix.dirname(cdsFile);
  const name = stemOf(cdsFile);
  for (const sub of SIBLING_SUBDIRS) {
    for (const ext of SIBLING_EXTENSIONS) {
      const candidate = path.posix.normalize(path.posix.join(dir, sub, `${name}${ext}`));
      if (known.has(candidate)) return candidate;
    }
  }
  return undefined;
}

interface ScopeSelection {
  readonly resolution: CapServiceResolution;
  readonly scope?: CapImplScopeObservation;
  readonly exportKey?: string;
  readonly reason: string;
}

/** Upstream: a function / class export is used directly; an object export uses `impl[name] || impl.default`. */
function selectScope(service: string, scopes: readonly CapImplScopeObservation[]): ScopeSelection {
  if (scopes.length === 0) return { resolution: 'unresolved', reason: 'impl-file-has-no-recognized-handler-scope' };
  const keyed = scopes.filter((s) => s.exportForm === 'export-object-key');
  const defaults = scopes.filter((s) => s.exportForm === 'module-exports' || s.exportForm === 'export-default');
  // Upstream indexes the module with the fully qualified service name only.
  const byKey = keyed.find((s) => s.exportKey === service);
  if (byKey) return { resolution: 'exact', scope: byKey, exportKey: byKey.exportKey, reason: 'export-key-matches-service' };
  if (defaults.length === 1) return { resolution: 'exact', scope: defaults[0], reason: 'default-export' };
  if (defaults.length > 1) return { resolution: 'ambiguous', reason: 'multiple-default-export-scopes' };
  if (keyed.some((s) => s.exportKey === localName(service))) {
    return { resolution: 'unresolved', reason: 'export-key-is-short-name-of-namespaced-service' };
  }
  return { resolution: 'unresolved', reason: 'no-export-for-service-name' };
}

function canonicalEvents(raw: string, phase: string): string[] {
  if (raw === 'each' && phase === 'after') return ['READ'];
  const expanded = EXPANDED_EVENTS[raw];
  if (expanded) return [...expanded];
  return [EVENT_ALIASES[raw] ?? raw];
}

type EventValue = { readonly name: string } | { readonly dynamic: string };
type TargetValue =
  | { readonly absent: true }
  | { readonly qualified: string; readonly prefixed: boolean }
  | { readonly dynamic: string };

function eventValues(sel: CapSelectorObservation, phase: string): EventValue[] {
  switch (sel.form) {
    case 'wildcard':
      return [{ name: '*' }];
    case 'literal':
    case 'list':
    case 'const-alias':
    case 'actions-member':
    case 'events-member':
      if (sel.values.length === 0) return [{ dynamic: sel.unresolvedReason ?? 'no-static-value' }];
      return sel.values.flatMap((v) => canonicalEvents(v === '*' ? '*' : v, phase).map((name) => ({ name })));
    default:
      return [{ dynamic: sel.unresolvedReason ?? `event-selector-${sel.form}` }];
  }
}

function targetValues(sel: CapSelectorObservation, service: string | undefined): TargetValue[] {
  switch (sel.form) {
    case 'absent':
      return [{ absent: true }];
    case 'wildcard':
      return [{ absent: true }];
    case 'literal':
    case 'list':
    case 'const-alias':
    case 'entities-member': {
      if (sel.values.length === 0) return [{ dynamic: sel.unresolvedReason ?? 'no-static-value' }];
      return sel.values.map((v) => {
        if (v === '*') return { absent: true } as const;
        if (!service) return { qualified: v, prefixed: false };
        // Upstream prefixes relative names with the service name unless already qualified by it.
        return v.startsWith(`${service}.`)
          ? { qualified: v, prefixed: false }
          : { qualified: `${service}.${v}`, prefixed: true };
      });
    }
    case 'cds-entities-member':
      if (!sel.namespace || sel.values.length === 0) {
        return [{ dynamic: 'cds-entities-without-static-namespace' }];
      }
      return sel.values.map((v) => ({ qualified: `${sel.namespace}.${v}`, prefixed: false }));
    default:
      return [{ dynamic: sel.unresolvedReason ?? `target-selector-${sel.form}` }];
  }
}

function coarseEventKind(event: EventValue): CapHandlerEventKind {
  if ('dynamic' in event) return 'dynamic';
  if (event.name === '*') return 'wildcard';
  if (CRUD_EVENTS.has(event.name)) return 'crud';
  if (DRAFT_EVENTS.has(event.name)) return 'draft';
  if (event.name === 'error') return 'error';
  return 'unknown';
}

interface Classified {
  readonly event?: string;
  readonly eventKind: CapHandlerEventKind;
  readonly target: string | null;
  readonly operation?: string;
  readonly operationCandidates?: readonly string[];
  readonly resolution: CapHandlerResolution;
  readonly reason: string;
}

function classify(
  model: ModelIndex,
  service: string,
  event: EventValue,
  target: TargetValue,
): Classified {
  let targetName: string | null = null;
  let targetState: 'none' | 'ok' | 'dynamic' | 'missing' | 'outside-service' = 'none';
  let targetDef: CsnDefinition | undefined;
  if ('dynamic' in target) {
    targetState = 'dynamic';
  } else if ('qualified' in target) {
    targetName = target.qualified;
    targetDef = model.defs.get(target.qualified);
    if (!targetDef || !isEntityLike(targetDef)) targetState = 'missing';
    else if (!target.qualified.startsWith(`${service}.`)) targetState = 'outside-service';
    else targetState = 'ok';
  }
  const kind = coarseEventKind(event);
  const eventName = 'name' in event ? event.name : undefined;
  const base = { event: eventName, eventKind: kind, target: targetState === 'missing' ? null : targetName };
  const targetProblem = (): Classified | undefined => {
    if (targetState === 'dynamic') return { ...base, resolution: 'unresolved', reason: 'dynamic-target-expression' };
    if (targetState === 'missing') return { ...base, resolution: 'unresolved', reason: 'target-not-in-model' };
    if (targetState === 'outside-service') {
      return { ...base, resolution: 'unresolved', reason: 'target-not-exposed-by-service' };
    }
    return undefined;
  };

  if ('dynamic' in event) return { ...base, resolution: 'unresolved', reason: 'dynamic-event-expression' };

  if (kind === 'wildcard' || kind === 'crud' || kind === 'draft') {
    const problem = targetProblem();
    if (problem) return problem;
    if (kind === 'wildcard') return { ...base, resolution: 'wildcard', reason: targetState === 'ok' ? 'all-events-of-target' : 'all-events-of-service' };
    if (targetState === 'none') return { ...base, resolution: 'wildcard', reason: 'all-entities-of-service' };
    return { ...base, resolution: 'exact', reason: 'event-and-target-in-model' };
  }
  if (kind === 'error') {
    return targetState === 'none'
      ? { ...base, resolution: 'exact', reason: 'service-error-handler' }
      : (targetProblem() ?? { ...base, resolution: 'exact', reason: 'target-error-handler' });
  }

  const name = eventName!.startsWith(`${service}.`) ? eventName!.slice(service.length + 1) : eventName!;
  if (targetState === 'ok' && targetDef) {
    const op = targetDef.operations.find((o) => o.bound && o.name === name);
    if (op) {
      return {
        ...base,
        event: name,
        eventKind: op.kind === 'action' ? 'bound-action' : 'bound-function',
        operation: `${targetDef.qualifiedName}.${name}`,
        resolution: 'exact',
        reason: 'bound-operation-of-target',
      };
    }
    return { ...base, event: name, eventKind: 'unknown', resolution: 'unresolved', reason: 'operation-not-bound-to-target' };
  }
  const problem = targetProblem();
  if (problem) return { ...problem, event: name };

  const qualified = `${service}.${name}`;
  const def = model.defs.get(qualified);
  if (def && (def.kind === 'action' || def.kind === 'function')) {
    return {
      ...base,
      event: name,
      eventKind: def.kind === 'action' ? 'unbound-action' : 'unbound-function',
      operation: qualified,
      resolution: 'exact',
      reason: 'unbound-operation-of-service',
    };
  }
  if (def && def.rawKind === 'event') {
    return { ...base, event: name, eventKind: 'declared-event', operation: qualified, resolution: 'exact', reason: 'declared-event-of-service' };
  }
  const boundCandidates: { op: string; kind: 'action' | 'function'; target: string }[] = [];
  for (const candidate of model.defs.values()) {
    if (!isEntityLike(candidate) || !candidate.qualifiedName.startsWith(`${service}.`)) continue;
    for (const op of candidate.operations) {
      if (op.bound && op.name === name) {
        boundCandidates.push({ op: `${candidate.qualifiedName}.${name}`, kind: op.kind, target: candidate.qualifiedName });
      }
    }
  }
  boundCandidates.sort((a, b) => a.op.localeCompare(b.op));
  if (boundCandidates.length === 1) {
    const only = boundCandidates[0]!;
    return {
      ...base,
      event: name,
      eventKind: only.kind === 'action' ? 'bound-action' : 'bound-function',
      target: null,
      operation: only.op,
      resolution: 'inferred',
      reason: 'bound-operation-registered-without-target',
    };
  }
  if (boundCandidates.length > 1) {
    return {
      ...base,
      event: name,
      eventKind: 'unknown',
      operationCandidates: boundCandidates.map((c) => c.op),
      resolution: 'ambiguous',
      reason: 'bound-operation-name-on-multiple-targets',
    };
  }
  return { ...base, event: name, eventKind: 'unknown', resolution: 'unresolved', reason: 'event-not-declared-in-service' };
}

function relatedModel(model: ModelIndex, service: string, c: Classified): CapHandlerRelatedModel | undefined {
  const related: { -readonly [K in keyof CapHandlerRelatedModel]: CapHandlerRelatedModel[K] } = {};
  if (c.target && (c.resolution === 'exact' || c.resolution === 'wildcard' || c.resolution === 'inferred')) {
    const def = model.defs.get(c.target);
    const lineage = model.projectedFrom.get(c.target);
    if (lineage) {
      related.projectionSource = lineage.to;
      related.projectionResolution = lineage.resolution;
    } else if (def?.projectionSource) {
      related.projectionSource = def.projectionSource;
      related.projectionResolution = 'exact';
    }
    const entitySet = model.odataEntitySets.get(c.target);
    if (entitySet) related.odataEntitySet = entitySet;
  }
  if (c.operation && c.event && (c.resolution === 'exact' || c.resolution === 'inferred')) {
    const ops = model.odataOperations.get(`${service}.${c.event}`) ?? [];
    const bound = c.eventKind === 'bound-action' || c.eventKind === 'bound-function';
    const owner = bound ? c.operation.slice(0, c.operation.length - c.event.length - 1) : undefined;
    const match = ops.find((d) =>
      d.operations.some((op) =>
        bound
          ? op.isBound && op.parameters.some((p) => p.isBindingParameter && p.type === owner)
          : !op.isBound,
      ),
    );
    if (match) related.odataOperation = match.qualifiedName;
  }
  return Object.keys(related).length > 0 ? related : undefined;
}

function toCallback(reg: CapHandlerRegistrationObservation): CapHandlerCallback {
  const cb = reg.callback;
  return {
    form: cb.form,
    ...(cb.name ? { name: cb.name } : {}),
    ...(cb.file ? { file: cb.file } : {}),
    ...(cb.span ? { span: cb.span } : {}),
    ...(cb.importSpecifier ? { importSpecifier: cb.importSpecifier } : {}),
    ...(cb.unresolvedReason ? { unresolvedReason: cb.unresolvedReason } : {}),
    ...(cb.body?.requestParameter ? { requestParameter: cb.body.requestParameter } : {}),
    reqDataFields: cb.body?.reqDataFields ?? [],
    reqMembers: cb.body?.reqMembers ?? [],
    entityReferences: cb.body?.entityReferences ?? [],
  };
}

function bindingId(regId: string, service: string | undefined, c: { event?: string; target: string | null }, index: number): string {
  return `cap-binding:${shortHash(`${regId}|${service ?? ''}|${c.event ?? ''}|${c.target ?? ''}|${index}`)}`;
}

export function bindCapHandlers(input: CapBindingInput): CapBindingOutput {
  const { observations } = input;
  const model = buildModelIndex(input.csn, input.odata);
  const diagnostics: ProviderDiagnostic[] = [];
  const known = new Set(Object.keys(observations.fileHashes));
  const scopesByFile = new Map<string, CapImplScopeObservation[]>();
  for (const file of observations.files) scopesByFile.set(file.file, [...file.scopes]);

  if (!input.csn) {
    diagnostics.push({
      code: 'cap-handlers-csn-unavailable',
      severity: 'warning',
      message: 'No CSN snapshot is available; handler registrations are observed but not bound to services.',
      stage: 'correlate',
    });
  }

  const configByService = new Map<string, CapConfigImpl>();
  for (const entry of input.configImpls) configByService.set(entry.service, entry);

  const services: CapServiceImplementation[] = [];
  const scopeServices = new Map<string, { services: string[]; authority: CapServiceBindingAuthority }>();
  const supersededFiles = new Map<string, { service: string; authority: CapServiceBindingAuthority }>();

  for (const def of model.services) {
    const service = def.qualifiedName;
    const cdsFile = def.location?.resolution === 'resolved' ? def.location.resolvedPath : undefined;
    const options: { authority: CapServiceBindingAuthority; files: string[]; spec?: string }[] = [];
    const implSpec = annotationString(def, '@impl');
    if (implSpec !== undefined) {
      options.push({ authority: 'impl-annotation', spec: implSpec, ...resolveImplSpec(implSpec, cdsFile, known) });
    }
    if (cdsFile) {
      const sibling = siblingFile(cdsFile, known);
      options.push({ authority: 'sibling-convention', files: sibling ? [sibling] : [] });
    }
    const config = configByService.get(service);
    if (config) {
      options.push({ authority: 'config-impl', spec: config.impl, ...resolveImplSpec(config.impl, cdsFile, known) });
    }

    const chosenIndex = options.findIndex((o) => o.authority === 'impl-annotation' || o.files.length > 0);
    const chosen = chosenIndex === -1 ? undefined : options[chosenIndex];
    const superseded = options
      .slice(chosenIndex + 1)
      .flatMap((o) => o.files.map((file) => ({ file, authority: o.authority })))
      .filter((s) => !chosen?.files.includes(s.file));
    for (const s of superseded) supersededFiles.set(s.file, { service, authority: chosen?.authority ?? s.authority });

    const record = (r: Omit<CapServiceImplementation, 'service' | 'cdsFile' | 'superseded'>): void => {
      services.push({
        service,
        ...(cdsFile ? { cdsFile } : {}),
        ...r,
        ...(superseded.length > 0 ? { superseded } : {}),
      });
    };

    if (!chosen) {
      record({ resolution: 'unresolved', reason: cdsFile ? 'no-implementation-file-found' : 'service-source-location-unknown' });
      continue;
    }
    if (chosen.files.length === 0) {
      record({ resolution: 'unresolved', authority: chosen.authority, reason: 'impl-annotation-target-not-found' });
      continue;
    }
    if (chosen.files.length > 1) {
      record({ resolution: 'ambiguous', authority: chosen.authority, reason: 'impl-path-resolves-to-multiple-files' });
      continue;
    }
    const implFile = chosen.files[0]!;
    const selection = selectScope(service, scopesByFile.get(implFile) ?? []);
    if (selection.resolution !== 'exact' || !selection.scope) {
      record({ resolution: selection.resolution, authority: chosen.authority, implFile, reason: selection.reason });
      continue;
    }
    record({
      resolution: 'exact',
      authority: chosen.authority,
      implFile,
      scopeId: selection.scope.id,
      ...(selection.exportKey ? { exportKey: selection.exportKey } : {}),
      reason: selection.reason,
    });
    const entry = scopeServices.get(selection.scope.id) ?? { services: [], authority: chosen.authority };
    entry.services.push(service);
    scopeServices.set(selection.scope.id, entry);
  }

  const scopes: CapHandlerScope[] = [];
  const scopeById = new Map<string, CapHandlerScope>();
  for (const file of observations.files) {
    for (const obs of file.scopes) {
      const bound = scopeServices.get(obs.id);
      let scope: CapHandlerScope;
      const common = {
        id: obs.id,
        file: file.file,
        kind: obs.kind,
        exportForm: obs.exportForm,
        ...(obs.exportKey ? { exportKey: obs.exportKey } : {}),
        ...(obs.name ? { name: obs.name } : {}),
        serviceImplWrapper: obs.serviceImplWrapper,
        span: obs.span,
      };
      if (bound) {
        scope = {
          ...common,
          serviceResolution: 'exact',
          services: [...bound.services].sort(),
          authority: bound.authority,
          reason: 'bound-by-service-implementation-lookup',
        };
      } else {
        const candidates = new Set<string>();
        for (const def of model.services) {
          const short = localName(def.qualifiedName);
          if (obs.name === short || obs.exportKey === short || obs.name === def.qualifiedName) {
            candidates.add(def.qualifiedName);
          }
          const cds = def.location?.resolution === 'resolved' ? def.location.resolvedPath : undefined;
          if (cds && stemOf(cds) === stemOf(file.file)) candidates.add(def.qualifiedName);
        }
        const list = [...candidates].sort();
        const superseded = supersededFiles.get(file.file);
        let reason = 'no-service-binding-evidence';
        if (superseded) reason = `superseded-by-${superseded.authority}`;
        else if (list.length > 0) reason = 'name-or-file-name-hint-only';
        scope = {
          ...common,
          serviceResolution: list.length >= 2 ? 'ambiguous' : 'unresolved',
          services: [],
          ...(list.length > 0 ? { serviceCandidates: list } : {}),
          reason,
        };
      }
      scopes.push(scope);
      scopeById.set(scope.id, scope);
    }
  }

  const registrations: CapHandlerRegistration[] = [];
  for (const file of observations.files) {
    for (const reg of file.registrations) {
      const scope = scopeById.get(reg.scopeId);
      const bindings: CapHandlerBinding[] = [];
      if (scope && scope.serviceResolution === 'exact') {
        for (const service of scope.services) {
          for (const ev of eventValues(reg.event, reg.phase)) {
            for (const tv of targetValues(reg.target, service)) {
              const c = classify(model, service, ev, tv);
              const related = relatedModel(model, service, c);
              bindings.push({
                id: bindingId(reg.id, service, c, bindings.length),
                service,
                phase: reg.phase,
                ...(c.event !== undefined ? { event: c.event } : {}),
                eventKind: c.eventKind,
                target: c.target,
                ...(c.operation ? { operation: c.operation } : {}),
                ...(c.operationCandidates ? { operationCandidates: c.operationCandidates } : {}),
                resolution: c.resolution,
                reason: c.reason,
                ...(related ? { related } : {}),
              });
            }
          }
        }
      } else {
        const resolution: CapHandlerResolution = scope?.serviceResolution === 'ambiguous' ? 'ambiguous' : 'unresolved';
        for (const ev of eventValues(reg.event, reg.phase)) {
          for (const tv of targetValues(reg.target, undefined)) {
            const target = 'qualified' in tv ? tv.qualified : null;
            const event = 'name' in ev ? ev.name : undefined;
            bindings.push({
              id: bindingId(reg.id, undefined, { event, target }, bindings.length),
              ...(scope?.serviceCandidates ? { serviceCandidates: scope.serviceCandidates } : {}),
              phase: reg.phase,
              ...(event !== undefined ? { event } : {}),
              eventKind: coarseEventKind(ev),
              target: null,
              resolution,
              reason: scope ? `service-${scope.serviceResolution}:${scope.reason}` : 'scope-not-found',
            });
          }
        }
      }
      registrations.push({
        id: reg.id,
        file: reg.file,
        scopeId: reg.scopeId,
        phase: reg.phase,
        receiverKind: reg.receiver.kind,
        span: reg.span,
        event: { form: reg.event.form, values: reg.event.values, ...(reg.event.namespace ? { namespace: reg.event.namespace } : {}), text: reg.event.text, ...(reg.event.unresolvedReason ? { unresolvedReason: reg.event.unresolvedReason } : {}) },
        target: { form: reg.target.form, values: reg.target.values, ...(reg.target.namespace ? { namespace: reg.target.namespace } : {}), text: reg.target.text, ...(reg.target.unresolvedReason ? { unresolvedReason: reg.target.unresolvedReason } : {}) },
        callback: toCallback(reg),
        conditional: reg.conditional,
        inLoop: reg.inLoop,
        nestedFunction: reg.nestedFunction,
        bindings,
      });
    }
  }

  for (const d of observations.diagnostics) {
    diagnostics.push({
      code: d.code,
      severity: d.severity,
      message: d.message,
      stage: 'collect',
      detail: d.line ? `${d.file}:${d.line}:${d.column ?? 1}` : d.file,
    });
  }

  services.sort((a, b) => a.service.localeCompare(b.service));
  scopes.sort((a, b) => a.id.localeCompare(b.id));
  registrations.sort((a, b) => a.file.localeCompare(b.file) || a.span.startLine - b.span.startLine || a.span.startColumn - b.span.startColumn);
  return { services, scopes, registrations, diagnostics };
}
