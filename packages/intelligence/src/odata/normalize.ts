import { createHash } from 'node:crypto';
import type { ProviderDiagnostic } from '../types.js';
import type {
  ODataDefinition,
  ODataImportLimits,
  ODataNavigationProperty,
  ODataOperation,
  ODataParameter,
  ODataProperty,
  ODataRelationship,
  ODataUnsupportedEntry,
} from './types.js';

function compact(hex: string, n = 16): string {
  return hex.slice(0, n);
}

function sha(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray<T>(value: unknown): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? (value as T[]) : [value as T];
}

function attr(node: Record<string, unknown>, name: string): string | undefined {
  const v = node[`@_${name}`] ?? node[`@_${name[0]!.toLowerCase()}${name.slice(1)}`];
  return typeof v === 'string' ? v : undefined;
}

function boolAttr(node: Record<string, unknown>, name: string, defaultValue = true): boolean {
  const v = attr(node, name);
  if (v === undefined) return defaultValue;
  return v.toLowerCase() !== 'false';
}

function parseType(raw: string | undefined): {
  type: string;
  isCollection: boolean;
} {
  if (!raw) return { type: 'Edm.String', isCollection: false };
  const m = /^Collection\((.+)\)$/i.exec(raw.trim());
  if (m) return { type: m[1]!, isCollection: true };
  return { type: raw.trim(), isCollection: false };
}

function defId(kind: string, qualified: string, extra = ''): string {
  return `odata:${compact(sha(`${kind}\0${qualified}\0${extra}`))}`;
}

function resolveAlias(
  typeName: string,
  aliases: Readonly<Record<string, string>>,
  defaultNamespace?: string,
): string {
  if (!typeName) return typeName;
  if (typeName.startsWith('Edm.') || typeName.includes('.')) {
    const [head, ...rest] = typeName.split('.');
    if (head && aliases[head] && rest.length > 0) {
      return `${aliases[head]}.${rest.join('.')}`;
    }
    return typeName;
  }
  if (defaultNamespace) return `${defaultNamespace}.${typeName}`;
  return typeName;
}

function localName(qualified: string): string {
  const idx = qualified.lastIndexOf('.');
  return idx >= 0 ? qualified.slice(idx + 1) : qualified;
}

function operationSignature(
  name: string,
  isBound: boolean,
  params: readonly ODataParameter[],
  returnType?: string,
): string {
  const parts = params.map((p) => `${p.name}:${p.type}${p.isCollection ? '[]' : ''}`);
  return `${isBound ? 'bound' : 'unbound'}:${name}(${parts.join(',')})${returnType ? `:${returnType}` : ''}`;
}

export interface NormalizeODataResult {
  readonly namespaces: readonly string[];
  readonly namespaceAliases: Readonly<Record<string, string>>;
  readonly definitions: readonly ODataDefinition[];
  readonly relationships: readonly ODataRelationship[];
  readonly unsupported: readonly ODataUnsupportedEntry[];
  readonly annotationOmissionCount: number;
  readonly diagnostics: readonly ProviderDiagnostic[];
}

/**
 * Normalize a parsed EDMX document into bounded OData definitions.
 * Generic OData normalization — SAP-specific correlation happens elsewhere.
 */
export function normalizeODataDocument(
  edmxRoot: Record<string, unknown>,
  limits: ODataImportLimits,
): NormalizeODataResult {
  const diagnostics: ProviderDiagnostic[] = [];
  const unsupported: ODataUnsupportedEntry[] = [];
  const definitions: ODataDefinition[] = [];
  const relationships: ODataRelationship[] = [];
  const namespaces: string[] = [];
  const namespaceAliases: Record<string, string> = {};
  let annotationOmissionCount = 0;

  const dataServices =
    asRecord(edmxRoot['edmx:DataServices']) ??
    asRecord(edmxRoot.DataServices) ??
    {};
  const schemas = asArray<Record<string, unknown>>(
    dataServices.Schema ?? dataServices['edm:Schema'],
  );

  // First pass: namespaces + aliases
  for (const schema of schemas) {
    const ns = attr(schema, 'Namespace');
    if (!ns) {
      unsupported.push({ construct: 'Schema', detail: 'Schema without Namespace' });
      continue;
    }
    namespaces.push(ns);
    const alias = attr(schema, 'Alias');
    if (alias) namespaceAliases[alias] = ns;

    for (const [key, value] of Object.entries(schema)) {
      if (key.startsWith('@_') || key === 'EntityType' || key === 'ComplexType' ||
          key === 'EnumType' || key === 'EntityContainer' || key === 'Action' ||
          key === 'Function' || key === 'Annotations' || key === 'Term' ||
          key === 'TypeDefinition') {
        continue;
      }
      if (typeof value === 'object') {
        unsupported.push({
          construct: key,
          detail: `Unsupported schema child construct "${key}"`,
          namespace: ns,
        });
      }
    }
  }

  const knownTypes = new Set<string>();

  const pushDef = (def: ODataDefinition): boolean => {
    if (definitions.length >= limits.maxDefinitions) {
      diagnostics.push({
        code: 'ODATA_DEFINITION_BUDGET',
        severity: 'warning',
        message: `Definition count truncated at maxDefinitions ${limits.maxDefinitions}`,
        stage: 'normalize',
      });
      return false;
    }
    definitions.push(def);
    knownTypes.add(def.qualifiedName);
    return true;
  };

  // Entity / complex / enum types
  for (const schema of schemas) {
    const ns = attr(schema, 'Namespace');
    if (!ns) continue;

    for (const et of asArray<Record<string, unknown>>(schema.EntityType)) {
      const name = attr(et, 'Name');
      if (!name) continue;
      const qualifiedName = `${ns}.${name}`;
      const keyNames = asArray<Record<string, unknown>>(
        asRecord(et.Key)?.PropertyRef,
      ).map((p) => attr(p, 'Name')).filter((x): x is string => !!x);

      const properties: ODataProperty[] = [];
      for (const prop of asArray<Record<string, unknown>>(et.Property)) {
        if (properties.length >= limits.maxPropertiesPerType) {
          diagnostics.push({
            code: 'ODATA_PROPERTY_BUDGET',
            severity: 'warning',
            message: `Properties truncated for ${qualifiedName}`,
            stage: 'normalize',
          });
          break;
        }
        const pname = attr(prop, 'Name');
        if (!pname) continue;
        const parsed = parseType(attr(prop, 'Type'));
        const maxLengthRaw = attr(prop, 'MaxLength');
        const precisionRaw = attr(prop, 'Precision');
        const scaleRaw = attr(prop, 'Scale');
        properties.push({
          name: pname,
          type: resolveAlias(parsed.type, namespaceAliases, ns),
          nullable: boolAttr(prop, 'Nullable', true),
          isCollection: parsed.isCollection,
          maxLength: maxLengthRaw ? Number(maxLengthRaw) : undefined,
          precision: precisionRaw ? Number(precisionRaw) : undefined,
          scale: scaleRaw ? Number(scaleRaw) : undefined,
          isKey: keyNames.includes(pname),
        });
      }

      const navigationProperties: ODataNavigationProperty[] = [];
      for (const nav of asArray<Record<string, unknown>>(et.NavigationProperty)) {
        if (navigationProperties.length >= limits.maxNavigationProperties) break;
        const nname = attr(nav, 'Name');
        if (!nname) continue;
        const parsed = parseType(attr(nav, 'Type'));
        const target = resolveAlias(parsed.type, namespaceAliases, ns);
        navigationProperties.push({
          id: defId('navigation-property', `${qualifiedName}/${nname}`),
          name: nname,
          type: target,
          isCollection: parsed.isCollection,
          partner: attr(nav, 'Partner'),
          containsTarget: attr(nav, 'ContainsTarget')?.toLowerCase() === 'true',
          targetResolution: 'unresolved',
          unresolvedReason: 'pending-second-pass',
        });
      }

      // Count annotation-like children without evaluating vocabularies
      for (const key of Object.keys(et)) {
        if (key === 'Annotation' || key.startsWith('Annotation')) {
          annotationOmissionCount += asArray(et[key]).length || 1;
        }
      }

      if (
        !pushDef({
          id: defId('entity-type', qualifiedName),
          kind: 'entity-type',
          name,
          namespace: ns,
          qualifiedName,
          properties,
          keyProperties: keyNames,
          navigationProperties,
          operations: [],
          baseType: attr(et, 'BaseType')
            ? resolveAlias(attr(et, 'BaseType')!, namespaceAliases, ns)
            : undefined,
          isAbstract: attr(et, 'Abstract')?.toLowerCase() === 'true',
          xmlLocation: {
            approximate: true,
            note: 'fast-xml-parser does not expose byte offsets; element path recorded only.',
            elementPath: `Schema[@Namespace=${ns}]/EntityType[@Name=${name}]`,
          },
          annotationKeys: [],
          unsupportedNotes: [],
        })
      ) {
        break;
      }
    }

    for (const ct of asArray<Record<string, unknown>>(schema.ComplexType)) {
      const name = attr(ct, 'Name');
      if (!name) continue;
      const qualifiedName = `${ns}.${name}`;
      const properties: ODataProperty[] = [];
      for (const prop of asArray<Record<string, unknown>>(ct.Property)) {
        const pname = attr(prop, 'Name');
        if (!pname) continue;
        const parsed = parseType(attr(prop, 'Type'));
        properties.push({
          name: pname,
          type: resolveAlias(parsed.type, namespaceAliases, ns),
          nullable: boolAttr(prop, 'Nullable', true),
          isCollection: parsed.isCollection,
          isKey: false,
        });
      }
      pushDef({
        id: defId('complex-type', qualifiedName),
        kind: 'complex-type',
        name,
        namespace: ns,
        qualifiedName,
        properties,
        keyProperties: [],
        navigationProperties: [],
        operations: [],
        xmlLocation: {
          approximate: true,
          note: 'Element path only; no exact XML byte coordinates.',
          elementPath: `Schema[@Namespace=${ns}]/ComplexType[@Name=${name}]`,
        },
        annotationKeys: [],
        unsupportedNotes: [],
      });
    }

    for (const en of asArray<Record<string, unknown>>(schema.EnumType)) {
      const name = attr(en, 'Name');
      if (!name) continue;
      const qualifiedName = `${ns}.${name}`;
      pushDef({
        id: defId('enum-type', qualifiedName),
        kind: 'enum-type',
        name,
        namespace: ns,
        qualifiedName,
        properties: [],
        keyProperties: [],
        navigationProperties: [],
        operations: [],
        annotationKeys: [],
        unsupportedNotes: ['Enum members captured as type presence only'],
      });
    }
  }

  // Operations
  let operationCount = 0;
  for (const schema of schemas) {
    const ns = attr(schema, 'Namespace');
    if (!ns) continue;

    const collectOps = (
      nodes: Record<string, unknown>[],
      kind: 'action' | 'function',
    ): void => {
      for (const node of nodes) {
        if (operationCount >= limits.maxOperations) {
          diagnostics.push({
            code: 'ODATA_OPERATION_BUDGET',
            severity: 'warning',
            message: `Operations truncated at maxOperations ${limits.maxOperations}`,
            stage: 'normalize',
          });
          return;
        }
        const name = attr(node, 'Name');
        if (!name) continue;
        const isBound = attr(node, 'IsBound')?.toLowerCase() === 'true';
        const parameters: ODataParameter[] = [];
        for (const [idx, param] of asArray<Record<string, unknown>>(node.Parameter).entries()) {
          const pname = attr(param, 'Name') ?? `param${idx}`;
          const parsed = parseType(attr(param, 'Type'));
          parameters.push({
            name: pname,
            type: resolveAlias(parsed.type, namespaceAliases, ns),
            nullable: boolAttr(param, 'Nullable', true),
            isCollection: parsed.isCollection,
            isBindingParameter: isBound && idx === 0,
          });
        }
        const returnNode = asRecord(node.ReturnType);
        const returnParsed = returnNode
          ? parseType(attr(returnNode, 'Type'))
          : undefined;
        const returnType = returnParsed
          ? resolveAlias(returnParsed.type, namespaceAliases, ns)
          : undefined;
        const signature = operationSignature(name, isBound, parameters, returnType);
        const qualifiedName = `${ns}.${name}`;
        const op: ODataOperation = {
          id: defId(kind, qualifiedName, signature),
          name,
          kind,
          isBound,
          qualifiedName,
          parameters,
          returnType,
          returnIsCollection: returnParsed?.isCollection,
          signature,
        };
        pushDef({
          id: op.id,
          kind,
          name,
          namespace: ns,
          qualifiedName,
          properties: [],
          keyProperties: [],
          navigationProperties: [],
          operations: [op],
          xmlLocation: {
            approximate: true,
            note: 'Element path only; overload distinguished by signature.',
            elementPath: `Schema[@Namespace=${ns}]/${kind === 'action' ? 'Action' : 'Function'}[@Name=${name}]`,
          },
          annotationKeys: [],
          unsupportedNotes: [],
        });
        operationCount += 1;
      }
    };

    collectOps(asArray(schema.Action), 'action');
    collectOps(asArray(schema.Function), 'function');
  }

  // Entity containers / sets / imports
  for (const schema of schemas) {
    const ns = attr(schema, 'Namespace');
    if (!ns) continue;
    for (const container of asArray<Record<string, unknown>>(schema.EntityContainer)) {
      const cname = attr(container, 'Name') ?? 'EntityContainer';
      const containerQ = `${ns}.${cname}`;
      pushDef({
        id: defId('entity-container', containerQ),
        kind: 'entity-container',
        name: cname,
        namespace: ns,
        qualifiedName: containerQ,
        properties: [],
        keyProperties: [],
        navigationProperties: [],
        operations: [],
        containerName: cname,
        annotationKeys: [],
        unsupportedNotes: [],
      });

      for (const set of asArray<Record<string, unknown>>(container.EntitySet)) {
        const sname = attr(set, 'Name');
        const entityTypeRaw = attr(set, 'EntityType');
        if (!sname || !entityTypeRaw) continue;
        const entityType = resolveAlias(entityTypeRaw, namespaceAliases, ns);
        const setQ = `${containerQ}/${sname}`;
        const setId = defId('entity-set', setQ);
        pushDef({
          id: setId,
          kind: 'entity-set',
          name: sname,
          namespace: ns,
          qualifiedName: setQ,
          properties: [],
          keyProperties: [],
          navigationProperties: [],
          operations: [],
          entityType,
          containerName: cname,
          xmlLocation: {
            approximate: true,
            note: 'Element path only.',
            elementPath: `EntityContainer[@Name=${cname}]/EntitySet[@Name=${sname}]`,
          },
          annotationKeys: [],
          unsupportedNotes: [],
        });
        if (relationships.length < limits.maxRelationships) {
          relationships.push({
            id: defId('rel', setId, entityType),
            type: 'exposes-entity-type',
            from: setId,
            to: defId('entity-type', entityType),
            name: sname,
            resolution: knownTypes.has(entityType) ? 'resolved' : 'unresolved',
            reason: knownTypes.has(entityType)
              ? undefined
              : `Entity type ${entityType} not found in local metadata`,
          });
        }

        for (const binding of asArray<Record<string, unknown>>(set.NavigationPropertyBinding)) {
          const path = attr(binding, 'Path');
          const target = attr(binding, 'Target');
          if (!path || !target) continue;
          if (relationships.length >= limits.maxRelationships) break;
          relationships.push({
            id: defId('nav-binding', setQ, `${path}->${target}`),
            type: 'navigation-binding',
            from: setId,
            to: `${containerQ}/${target}`,
            name: path,
            resolution: 'resolved',
          });
        }
      }

      for (const singleton of asArray<Record<string, unknown>>(container.Singleton)) {
        const sname = attr(singleton, 'Name');
        const entityTypeRaw = attr(singleton, 'Type') ?? attr(singleton, 'EntityType');
        if (!sname || !entityTypeRaw) continue;
        const entityType = resolveAlias(entityTypeRaw, namespaceAliases, ns);
        const q = `${containerQ}/${sname}`;
        pushDef({
          id: defId('singleton', q),
          kind: 'singleton',
          name: sname,
          namespace: ns,
          qualifiedName: q,
          properties: [],
          keyProperties: [],
          navigationProperties: [],
          operations: [],
          entityType,
          containerName: cname,
          annotationKeys: [],
          unsupportedNotes: [],
        });
      }

      for (const ai of asArray<Record<string, unknown>>(container.ActionImport)) {
        const iname = attr(ai, 'Name');
        const action = attr(ai, 'Action');
        if (!iname || !action) continue;
        const q = `${containerQ}/${iname}`;
        pushDef({
          id: defId('action-import', q),
          kind: 'action-import',
          name: iname,
          namespace: ns,
          qualifiedName: q,
          properties: [],
          keyProperties: [],
          navigationProperties: [],
          operations: [],
          containerName: cname,
          unsupportedNotes: [`imports ${resolveAlias(action, namespaceAliases, ns)}`],
          annotationKeys: [],
        });
      }

      for (const fi of asArray<Record<string, unknown>>(container.FunctionImport)) {
        const iname = attr(fi, 'Name');
        const fn = attr(fi, 'Function');
        if (!iname || !fn) continue;
        const q = `${containerQ}/${iname}`;
        pushDef({
          id: defId('function-import', q),
          kind: 'function-import',
          name: iname,
          namespace: ns,
          qualifiedName: q,
          properties: [],
          keyProperties: [],
          navigationProperties: [],
          operations: [],
          containerName: cname,
          unsupportedNotes: [`imports ${resolveAlias(fn, namespaceAliases, ns)}`],
          annotationKeys: [],
        });
      }
    }
  }

  // Second pass: resolve navigation targets + emit navigation relationships
  const updated = definitions.map((def) => {
    if (def.kind !== 'entity-type') return def;
    const navs = def.navigationProperties.map((nav) => {
      const resolved = knownTypes.has(nav.type) || nav.type.startsWith('Edm.');
      const next: ODataNavigationProperty = {
        ...nav,
        targetResolution: resolved ? 'resolved' : 'unresolved',
        unresolvedReason: resolved ? undefined : `Target type ${nav.type} not found locally`,
      };
      if (relationships.length < limits.maxRelationships) {
        relationships.push({
          id: defId('navigation', def.qualifiedName, nav.name),
          type: 'navigation',
          from: def.id,
          to: defId('entity-type', nav.type),
          name: nav.name,
          resolution: next.targetResolution === 'resolved' ? 'resolved' : 'unresolved',
          reason: next.unresolvedReason,
        });
      }
      return next;
    });
    return { ...def, navigationProperties: navs };
  });

  // Missing type references on properties
  for (const def of updated) {
    for (const prop of def.properties) {
      if (
        !prop.type.startsWith('Edm.') &&
        !knownTypes.has(prop.type) &&
        !prop.type.includes('Collection')
      ) {
        diagnostics.push({
          code: 'ODATA_TYPE_UNRESOLVED',
          severity: 'warning',
          message: `Unresolved type reference ${prop.type} on ${def.qualifiedName}.${prop.name}`,
          stage: 'normalize',
        });
      }
    }
  }

  namespaces.sort();
  updated.sort((a, b) => a.qualifiedName.localeCompare(b.qualifiedName) || a.kind.localeCompare(b.kind));
  relationships.sort((a, b) => a.id.localeCompare(b.id));

  return {
    namespaces,
    namespaceAliases,
    definitions: updated,
    relationships,
    unsupported,
    annotationOmissionCount,
    diagnostics,
  };
}

export { localName, resolveAlias, operationSignature };
