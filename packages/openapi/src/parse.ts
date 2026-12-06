import { OpenApiError } from './errors.js';
import {
  HTTP_METHODS,
  type ApiContract,
  type ContractOperation,
  type ContractParameter,
  type ContractRequestBody,
  type ContractResponse,
  type ContractSchema,
  type HttpMethod,
  type SchemaKind,
} from './types.js';

const MAX_SCHEMA_DEPTH = 32;
const DOCUMENT_METHODS = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
  'trace',
] as const;

export function parseOpenApi(input: string | unknown): ApiContract {
  const document = coerceDocument(input);
  assertNoRemoteRefs(document, new Set());

  const version = document.openapi;
  if (typeof version !== 'string' || !version.startsWith('3.')) {
    if (typeof document.swagger === 'string') {
      throw new OpenApiError(
        `OpenAPI ${document.swagger} (swagger) documents are not supported. Provide an OpenAPI 3.x JSON document.`,
      );
    }
    throw new OpenApiError(
      'The document must contain an "openapi" field starting with "3.". OpenAPI 2.0 and non-OpenAPI documents are rejected.',
    );
  }

  if (!isRecord(document.paths)) {
    throw new OpenApiError('The OpenAPI document must contain a "paths" object.');
  }

  const schemas: Record<string, ContractSchema> = {};
  const components = isRecord(document.components) ? document.components : undefined;
  const componentSchemas =
    components && isRecord(components.schemas) ? components.schemas : undefined;
  if (componentSchemas) {
    for (const [name, schema] of Object.entries(componentSchemas)) {
      schemas[name] = normalizeSchema(schema, document, [], 0, name);
    }
  }

  const operations: ContractOperation[] = [];
  for (const [path, rawItem] of Object.entries(document.paths)) {
    const pathItem = readPathItem(rawItem, document, path);
    const pathParameters = readParameters(pathItem.parameters, document, true);
    for (const methodName of DOCUMENT_METHODS) {
      const rawOperation = pathItem[methodName];
      if (rawOperation === undefined) continue;
      if (!isRecord(rawOperation)) {
        throw new OpenApiError(`Operation ${methodName.toUpperCase()} ${path} must be an object.`);
      }
      const operation = readOperation(
        path,
        methodName.toUpperCase() as HttpMethod,
        rawOperation,
        pathParameters,
        document,
      );
      operations.push(operation);
    }
  }

  return { openapi: version, operations, schemas };
}

function coerceDocument(input: string | unknown): Record<string, unknown> {
  let value = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed.startsWith('{')) {
      throw new OpenApiError(
        'Only JSON OpenAPI documents are supported. The document must be a JSON object. YAML and remote documents are not read.',
      );
    }
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown JSON error';
      throw new OpenApiError(`Invalid JSON in OpenAPI document: ${message}`);
    }
  }
  if (!isRecord(value)) {
    throw new OpenApiError('The OpenAPI document must be a JSON object.');
  }
  return value;
}

function readPathItem(
  raw: unknown,
  document: Record<string, unknown>,
  path: string,
): Record<string, unknown> {
  if (!isRecord(raw)) {
    throw new OpenApiError(`Path item ${path} must be an object.`);
  }
  if (typeof raw.$ref === 'string') {
    const resolved = dereference(raw.$ref, document, []);
    if (!isRecord(resolved)) {
      throw new OpenApiError(`Path item $ref did not resolve to an object: ${raw.$ref}`);
    }
    return resolved;
  }
  return raw;
}

function readOperation(
  path: string,
  method: HttpMethod,
  raw: Record<string, unknown>,
  pathParameters: ContractParameter[],
  document: Record<string, unknown>,
): ContractOperation {
  if (!HTTP_METHODS.includes(method)) {
    throw new OpenApiError(`Unsupported HTTP method ${method} on ${path}.`);
  }
  const operationParameters = readParameters(raw.parameters, document, false);
  const parameters = mergeParameters(pathParameters, operationParameters);
  for (const segment of pathSegments(path)) {
    if (
      segment.kind === 'param' &&
      !parameters.some((parameter) => parameter.in === 'path' && parameter.name === segment.name)
    ) {
      parameters.push({
        name: segment.name,
        in: 'path',
        required: true,
        schema: { kind: 'string', nullable: false },
      });
    }
  }

  return {
    method,
    path,
    operationId: typeof raw.operationId === 'string' ? raw.operationId : null,
    parameters,
    requestBody: readRequestBody(raw.requestBody, document),
    responses: readResponses(raw.responses, document, `${method} ${path}`),
  };
}

function readParameters(
  value: unknown,
  document: Record<string, unknown>,
  pathLevel: boolean,
): ContractParameter[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new OpenApiError(`${pathLevel ? 'Path' : 'Operation'} parameters must be an array.`);
  }
  return value.map((entry) => readParameter(entry, document));
}

function readParameter(value: unknown, document: Record<string, unknown>): ContractParameter {
  const resolved = dereferenceRecord(value, document, 'Parameter');
  const name = resolved.name;
  const location = resolved.in;
  if (typeof name !== 'string' || name.length === 0) {
    throw new OpenApiError('Each parameter must have a string name.');
  }
  if (
    location !== 'path' &&
    location !== 'query' &&
    location !== 'header' &&
    location !== 'cookie'
  ) {
    throw new OpenApiError(`Parameter "${name}" has an invalid "in" value.`);
  }
  const required = location === 'path' ? resolved.required !== false : resolved.required === true;
  return {
    name,
    in: location,
    required,
    schema:
      resolved.schema === undefined
        ? { kind: 'unknown', nullable: false }
        : normalizeSchema(resolved.schema, document, [], 0),
  };
}

function mergeParameters(
  pathLevel: ContractParameter[],
  operationLevel: ContractParameter[],
): ContractParameter[] {
  const merged = new Map<string, ContractParameter>();
  for (const parameter of pathLevel) merged.set(`${parameter.in}:${parameter.name}`, parameter);
  for (const parameter of operationLevel)
    merged.set(`${parameter.in}:${parameter.name}`, parameter);
  return [...merged.values()];
}

function readRequestBody(
  value: unknown,
  document: Record<string, unknown>,
): ContractRequestBody | null {
  if (value === undefined) return null;
  const resolved = dereferenceRecord(value, document, 'Request body');
  const content = pickContent(resolved.content, 'Request body');
  return {
    required: resolved.required === true,
    contentType: content?.contentType ?? null,
    schema: content?.schema === undefined ? null : normalizeSchema(content.schema, document, [], 0),
  };
}

function readResponses(
  value: unknown,
  document: Record<string, unknown>,
  label: string,
): ContractResponse[] {
  if (!isRecord(value)) {
    throw new OpenApiError(`${label} must define a responses object.`);
  }
  const responses: ContractResponse[] = [];
  for (const [status, raw] of Object.entries(value)) {
    const resolved = dereferenceRecord(raw, document, `Response ${status} of ${label}`);
    const content = pickContent(resolved.content, `Response ${status} of ${label}`);
    responses.push({
      status,
      contentType: content?.contentType ?? null,
      schema:
        content?.schema === undefined ? null : normalizeSchema(content.schema, document, [], 0),
    });
  }
  return responses;
}

function pickContent(
  value: unknown,
  label: string,
): { contentType: string; schema: unknown } | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new OpenApiError(`${label} content must be an object.`);
  }
  const json = value['application/json'];
  const selectedKey = isRecord(json) ? 'application/json' : Object.keys(value)[0];
  if (!selectedKey) return undefined;
  const media = value[selectedKey];
  if (!isRecord(media)) {
    throw new OpenApiError(`${label} media type ${selectedKey} must be an object.`);
  }
  return { contentType: selectedKey, schema: media.schema };
}

function normalizeSchema(
  value: unknown,
  document: Record<string, unknown>,
  stack: string[],
  depth: number,
  refName?: string,
): ContractSchema {
  if (depth > MAX_SCHEMA_DEPTH) {
    throw new OpenApiError(
      `Schema nesting exceeds ${MAX_SCHEMA_DEPTH}. The document was not fully expanded.`,
    );
  }
  if (!isRecord(value)) {
    throw new OpenApiError('A schema must be an object.');
  }
  if (typeof value.$ref === 'string') {
    const ref = value.$ref;
    if (stack.includes(ref)) {
      return { kind: 'unknown', nullable: false, refName: pointerName(ref), circular: true };
    }
    const resolved = readPointer(document, ref);
    return normalizeSchema(resolved, document, [...stack, ref], depth + 1, pointerName(ref));
  }

  if (Array.isArray(value.allOf)) {
    const members = value.allOf.map((member) =>
      normalizeSchema(member, document, stack, depth + 1),
    );
    return mergeAllOf(members, refName);
  }
  const union = Array.isArray(value.oneOf) ? value.oneOf : Array.isArray(value.anyOf) ? value.anyOf : undefined;
  if (union) {
    // OpenAPI 3.1 represents a nullable object as oneOf: [{ type: 'null' }, { $ref }].
    // A single non-null member is that schema. Multiple non-null members stay unknown.
    let nullable = value.nullable === true;
    const nonNull = [];
    for (const member of union) {
      if (isRecord(member) && member.type === 'null') {
        nullable = true;
        continue;
      }
      nonNull.push(member);
    }
    if (nonNull.length === 1) {
      const schema = normalizeSchema(nonNull[0], document, stack, depth + 1);
      return { ...schema, nullable: schema.nullable || nullable, refName: schema.refName ?? refName };
    }
    return { kind: 'unknown', nullable, refName };
  }

  const { types, nullable } = readTypes(value);
  const enumValues = readEnum(value.enum);
  if (types.length > 1) {
    const kinds = types
      .map((typeName) => inferKind(typeName, enumValues))
      .filter((kind) => kind !== 'unknown' && kind !== 'null');
    return {
      kind: 'unknown',
      nullable,
      ...(kinds.length > 0 ? { kinds } : {}),
      ...(enumValues ? { enum: enumValues } : {}),
      refName,
    };
  }
  const declared = types[0];
  const kind = inferKind(declared, enumValues);
  const schema: ContractSchema = { kind, nullable, refName };
  if (enumValues) schema.enum = enumValues;
  if (typeof value.format === 'string') schema.format = value.format;
  if (typeof value.minLength === 'number') schema.minLength = value.minLength;
  if (typeof value.maxLength === 'number') schema.maxLength = value.maxLength;
  if (typeof value.minimum === 'number') schema.minimum = value.minimum;
  if (typeof value.maximum === 'number') schema.maximum = value.maximum;
  if (typeof value.pattern === 'string') schema.pattern = value.pattern;

  if (kind === 'array') {
    schema.items =
      value.items === undefined
        ? { kind: 'unknown', nullable: false }
        : normalizeSchema(value.items, document, stack, depth + 1);
  }
  if (kind === 'object' || value.properties !== undefined || value.required !== undefined) {
    schema.kind = kind === 'unknown' && value.properties !== undefined ? 'object' : schema.kind;
    if (schema.kind === 'object') {
      schema.properties = readProperties(value.properties, document, stack, depth);
      schema.required = readRequired(value.required);
      schema.additionalProperties = value.additionalProperties !== false;
    }
  }
  return schema;
}

function mergeAllOf(members: ContractSchema[], refName?: string): ContractSchema {
  const properties: Record<string, ContractSchema> = {};
  const required = new Set<string>();
  let nullable = false;
  let additionalProperties = true;
  let format: string | undefined;
  const enums: Array<string | number | boolean | null> = [];
  for (const member of members) {
    if (member.kind !== 'object' && member.kind !== 'unknown') {
      return { kind: 'unknown', nullable: member.nullable, refName };
    }
    nullable = nullable || member.nullable;
    if (member.additionalProperties === false) additionalProperties = false;
    if (member.format) format = member.format;
    if (member.enum) enums.push(...member.enum);
    for (const name of member.required ?? []) required.add(name);
    for (const [name, property] of Object.entries(member.properties ?? {}))
      properties[name] = property;
  }
  const schema: ContractSchema = {
    kind: 'object',
    nullable,
    properties,
    required: [...required],
    additionalProperties,
    refName,
  };
  if (format) schema.format = format;
  if (enums.length > 0) schema.enum = enums;
  return schema;
}

function readProperties(
  value: unknown,
  document: Record<string, unknown>,
  stack: string[],
  depth: number,
): Record<string, ContractSchema> {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new OpenApiError('Schema properties must be an object.');
  const properties: Record<string, ContractSchema> = {};
  for (const [name, property] of Object.entries(value)) {
    properties[name] = normalizeSchema(property, document, stack, depth + 1);
  }
  return properties;
}

function readRequired(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new OpenApiError('Schema required must be an array of strings.');
  }
  return value;
}

function readTypes(schema: Record<string, unknown>): { types: string[]; nullable: boolean } {
  const typeValue = schema.type;
  if (typeof typeValue === 'string') {
    return { types: [typeValue], nullable: schema.nullable === true };
  }
  if (Array.isArray(typeValue) && typeValue.every((entry) => typeof entry === 'string')) {
    return {
      types: typeValue.filter((entry) => entry !== 'null'),
      nullable: typeValue.includes('null') || schema.nullable === true,
    };
  }
  return { types: [], nullable: schema.nullable === true };
}

function readEnum(value: unknown): Array<string | number | boolean | null> | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new OpenApiError('Schema enum must be an array.');
  const literals: Array<string | number | boolean | null> = [];
  for (const entry of value) {
    if (
      entry === null ||
      typeof entry === 'string' ||
      typeof entry === 'number' ||
      typeof entry === 'boolean'
    ) {
      literals.push(entry);
    }
  }
  return literals;
}

function inferKind(
  declared: string | undefined,
  enumValues: Array<string | number | boolean | null> | undefined,
): SchemaKind {
  if (
    declared === 'string' ||
    declared === 'number' ||
    declared === 'integer' ||
    declared === 'boolean' ||
    declared === 'object' ||
    declared === 'array' ||
    declared === 'null'
  ) {
    return declared;
  }
  if (!enumValues || enumValues.length === 0) return 'unknown';
  const nonNull = enumValues.filter((entry) => entry !== null);
  if (nonNull.every((entry) => typeof entry === 'string')) return 'string';
  if (nonNull.every((entry) => typeof entry === 'number')) return 'number';
  if (nonNull.every((entry) => typeof entry === 'boolean')) return 'boolean';
  return 'unknown';
}

function dereference(ref: string, document: Record<string, unknown>, stack: string[]): unknown {
  assertLocalRef(ref);
  if (stack.includes(ref)) {
    throw new OpenApiError(
      `Circular $ref is not supported at this location: ${[...stack, ref].join(' -> ')}`,
    );
  }
  return readPointer(document, ref);
}

function dereferenceRecord(
  value: unknown,
  document: Record<string, unknown>,
  label: string,
): Record<string, unknown> {
  if (!isRecord(value)) throw new OpenApiError(`${label} must be an object.`);
  if (typeof value.$ref !== 'string') return value;
  const resolved = dereference(value.$ref, document, []);
  if (!isRecord(resolved))
    throw new OpenApiError(`${label} $ref did not resolve to an object: ${value.$ref}`);
  if (typeof resolved.$ref === 'string') return dereferenceRecord(resolved, document, label);
  return resolved;
}

function assertLocalRef(ref: string): void {
  if (
    ref.startsWith('http://') ||
    ref.startsWith('https://') ||
    ref.startsWith('//') ||
    ref.startsWith('file:')
  ) {
    throw new OpenApiError(`Remote $ref references are not fetched: ${ref}`);
  }
  if (!ref.startsWith('#/')) {
    throw new OpenApiError(
      `Only local JSON Pointer $ref values are supported. Unsupported $ref: ${ref}`,
    );
  }
}

function readPointer(document: unknown, ref: string): unknown {
  assertLocalRef(ref);
  const parts = ref
    .slice(2)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current: unknown = document;
  for (const part of parts) {
    if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, part)) {
      throw new OpenApiError(`Unresolvable $ref ${ref}. Missing pointer segment "${part}".`);
    }
    current = current[part];
  }
  return current;
}

function assertNoRemoteRefs(value: unknown, seen: Set<unknown>): void {
  if (value === null || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const entry of value) assertNoRemoteRefs(entry, seen);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key === '$ref' && typeof entry === 'string') assertLocalRef(entry);
    assertNoRemoteRefs(entry, seen);
  }
}

function pointerName(ref: string): string {
  const parts = ref.split('/');
  return decodeURIComponent(parts[parts.length - 1] ?? ref);
}

function pathSegments(
  path: string,
): Array<{ kind: 'static'; value: string } | { kind: 'param'; name: string }> {
  return path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      const match = /^\{([^{}]+)\}$/.exec(segment);
      if (match?.[1]) return { kind: 'param', name: match[1] };
      return { kind: 'static', value: segment };
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
