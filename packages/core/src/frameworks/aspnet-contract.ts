import type { ApiContract, ContractOperation, ContractSchema } from '@fssync/openapi';
import type { ExtractedBackendRoute, ExtractedRouteDto, ExtractedRouteDtoField } from './adapter.js';
import type { BackendContractFinding, BackendContractMatch } from './nestjs-contract.js';

export interface OperationRef {
  readonly method: string;
  readonly path: string;
}

export interface OperationSetScore {
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
}

export interface AspNetFieldRelationshipScore {
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly unresolved: number;
}

export interface AspNetContractValidationResult {
  readonly matchedEndpoints: readonly BackendContractMatch[];
  readonly findings: readonly BackendContractFinding[];
  readonly fieldRelationships: AspNetFieldRelationshipScore;
  readonly openApiAlignment: OperationSetScore & {
    readonly openApiOperations: number;
    readonly backendOperations: number;
  };
}

interface MutableFieldScore {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  unresolved: number;
}

type SchemaTarget =
  | { status: 'ok'; schema: ContractSchema }
  | { status: 'mismatch'; reason: string }
  | { status: 'unresolved'; reason: string };

/**
 * Scores canonical method+path sets by exact equality.
 * A trailing slash is a different path. Route constraints are expected to already be stripped.
 */
export function scoreOperationSets(
  detected: readonly OperationRef[],
  expected: readonly OperationRef[],
): OperationSetScore {
  const key = (item: OperationRef) => `${item.method.toUpperCase()} ${item.path}`;
  const detectedKeys = new Set(detected.map(key));
  const expectedKeys = new Set(expected.map(key));
  let truePositives = 0;
  for (const item of detectedKeys) {
    if (expectedKeys.has(item)) truePositives += 1;
  }
  return {
    truePositives,
    falsePositives: detectedKeys.size - truePositives,
    falseNegatives: expectedKeys.size - truePositives,
  };
}

/**
 * Compares Roslyn ASP.NET Core endpoints and declared DTO fields with an existing
 * `@fssync/openapi` contract. OpenAPI is the contract for documented operations only.
 * Backend routes that are absent from OpenAPI are counted as backend-only alignment
 * rows and are not reported as defects.
 */
export function validateAspNetAgainstContract(
  contract: ApiContract,
  routes: readonly ExtractedBackendRoute[],
  declaredDtos: readonly ExtractedRouteDto[] = [],
): AspNetContractValidationResult {
  const findings: BackendContractFinding[] = [];
  const matchedEndpoints: BackendContractMatch[] = [];
  const fieldRelationships: MutableFieldScore = {
    truePositives: 0,
    falsePositives: 0,
    falseNegatives: 0,
    unresolved: 0,
  };
  const catalog = new Map<string, ExtractedRouteDto>();
  for (const dto of declaredDtos) catalog.set(dto.name, dto);

  const detected: OperationRef[] = [];
  const matchedOpenApi = new Set<string>();

  for (const route of routes) {
    if (!route.method || !route.canonicalPath) continue;
    detected.push({ method: route.method, path: route.canonicalPath });
    const operation = contract.operations.find(
      (candidate) => candidate.method === route.method && candidate.path === route.canonicalPath,
    );
    if (!operation) continue;
    const opKey = `${operation.method} ${operation.path}`;
    matchedOpenApi.add(opKey);
    matchedEndpoints.push({
      endpointId: route.id,
      operationId: `operation:${opKey}`,
      method: operation.method,
      path: operation.path,
      provenance: route.provenance === 'observed' ? 'observed' : 'inferred',
    });
    compareDirection(route, operation, 'request', route.requestBodyDto, operation.requestBody?.schema ?? null, catalog, findings, fieldRelationships);
    compareDirection(route, operation, 'response', route.responseDto, selectSuccessSchema(operation), catalog, findings, fieldRelationships);
  }

  const openApiOps: OperationRef[] = contract.operations.map((operation) => ({
    method: operation.method,
    path: operation.path,
  }));
  for (const operation of contract.operations) {
    const opKey = `${operation.method} ${operation.path}`;
    if (matchedOpenApi.has(opKey)) continue;
    findings.push({
      ruleId: 'OPENAPI_OPERATION_UNMATCHED_IN_BACKEND',
      severity: 'warning',
      framework: 'aspnet-core',
      description: `OpenAPI documents ${operation.method} ${operation.path}, and no extracted ASP.NET Core endpoint has that canonical method and path.`,
      file: null,
      line: null,
      column: null,
      expected: `${operation.method} ${operation.path}`,
      observed: 'No extracted endpoint with that canonical path',
      confidence: 'medium',
      provenance: 'inferred',
      evidence: [`openapi-operation ${opKey}`],
      suggestion: 'Check route composition, including empty templates such as MapGet("/"), before treating the operation as absent from source.',
    });
  }

  const alignment = scoreOperationSets(detected, openApiOps);
  return {
    matchedEndpoints: matchedEndpoints.sort((a, b) => a.endpointId.localeCompare(b.endpointId)),
    findings: findings.sort(
      (a, b) =>
        (a.file ?? '').localeCompare(b.file ?? '') ||
        (a.line ?? 0) - (b.line ?? 0) ||
        a.ruleId.localeCompare(b.ruleId) ||
        a.description.localeCompare(b.description),
    ),
    fieldRelationships,
    openApiAlignment: {
      ...alignment,
      openApiOperations: openApiOps.length,
      backendOperations: detected.length,
    },
  };
}

function compareDirection(
  route: ExtractedBackendRoute,
  operation: ContractOperation,
  direction: 'request' | 'response',
  dto: ExtractedRouteDto | undefined,
  schema: ContractSchema | null,
  catalog: ReadonlyMap<string, ExtractedRouteDto>,
  findings: BackendContractFinding[],
  score: MutableFieldScore,
): void {
  if (!schema) return;
  const ruleId = direction === 'request' ? 'BACKEND_REQUEST_DTO_MISMATCH' : 'BACKEND_RESPONSE_DTO_MISMATCH';
  const target = objectSchemaForDto(dto, schema);
  if (target.status === 'unresolved') {
    score.unresolved += 1;
    findings.push(unresolvedFinding(route, operation, direction, target.reason));
    return;
  }
  if (target.status === 'mismatch') {
    score.falsePositives += 1;
    score.falseNegatives += 1;
    findings.push(mismatchFinding(route, operation, ruleId, target.reason, dto));
    return;
  }
  if (!dto) {
    score.unresolved += 1;
    findings.push(unresolvedFinding(route, operation, direction, 'No declared C# DTO is linked to this contract schema.'));
    return;
  }
  compareObjectFields(route, operation, dto, target.schema, ruleId, catalog, findings, score, new Set([dto.name]));
}

function objectSchemaForDto(
  dto: ExtractedRouteDto | undefined,
  schema: ContractSchema,
): SchemaTarget {
  if (!dto) {
    return { status: 'unresolved', reason: 'No declared C# DTO is linked to this contract schema.' };
  }
  const shape = dto.shape ?? 'object';
  if (shape === 'array') {
    if (schema.kind === 'array' && schema.items?.kind === 'object') return { status: 'ok', schema: schema.items };
    if (schema.kind === 'array' && schema.items && schema.items.kind !== 'object' && schema.items.kind !== 'unknown') {
      return { status: 'ok', schema };
    }
    if (schema.kind === 'unknown') return { status: 'unresolved', reason: 'OpenAPI response schema kind is unknown.' };
    return {
      status: 'mismatch',
      reason: `C# success contract is a generic collection, but OpenAPI schema kind is "${schema.kind}".`,
    };
  }
  if (schema.kind === 'array') {
    return {
      status: 'mismatch',
      reason: 'C# success contract is a single object, but OpenAPI schema is an array.',
    };
  }
  if (schema.kind === 'object') return { status: 'ok', schema };
  if (schema.kind === 'unknown') return { status: 'unresolved', reason: 'OpenAPI schema kind is unknown.' };
  return { status: 'unresolved', reason: `OpenAPI schema kind "${schema.kind}" is not an object contract.` };
}

function compareObjectFields(
  route: ExtractedBackendRoute,
  operation: ContractOperation,
  dto: ExtractedRouteDto,
  schema: ContractSchema,
  ruleId: 'BACKEND_REQUEST_DTO_MISMATCH' | 'BACKEND_RESPONSE_DTO_MISMATCH',
  catalog: ReadonlyMap<string, ExtractedRouteDto>,
  findings: BackendContractFinding[],
  score: MutableFieldScore,
  stack: Set<string>,
): void {
  if (schema.kind === 'array') {
    const itemKind = dto.fields.length === 0 ? undefined : dto.fields[0]?.itemKind;
    if (!itemKind || itemKind === 'unknown' || !schema.items || schema.items.kind === 'unknown') {
      score.unresolved += 1;
      return;
    }
    if (!primitiveCompatible(itemKind, schema.items)) {
      score.falsePositives += 1;
      score.falseNegatives += 1;
      findings.push(mismatchFinding(route, operation, ruleId, `${dto.name} item kind ${itemKind} is incompatible with OpenAPI ${schema.items.kind}.`, dto));
      return;
    }
    score.truePositives += 1;
    return;
  }

  const properties = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const fields = dto.fields;
  const consumed = new Set<ExtractedRouteDtoField>();

  for (const [propertyName, propertySchema] of Object.entries(properties)) {
    const field = locateField(fields, propertyName);
    if (!field) {
      score.falseNegatives += 1;
      findings.push(
        mismatchFinding(
          route,
          operation,
          ruleId,
          `DTO ${dto.name} for ${operation.method} ${operation.path} is missing OpenAPI field "${propertyName}".`,
          dto,
          propertyName,
        ),
      );
      continue;
    }
    consumed.add(field);
    const verdict = judgeField(field, propertySchema, required.has(propertyName));
    if (verdict.status === 'unresolved') {
      score.unresolved += 1;
      findings.push(unresolvedFinding(route, operation, ruleId === 'BACKEND_REQUEST_DTO_MISMATCH' ? 'request' : 'response', `${dto.name}.${propertyName}: ${verdict.reason}`));
      continue;
    }
    if (verdict.status === 'mismatch') {
      score.falsePositives += 1;
      score.falseNegatives += 1;
      findings.push(mismatchFinding(route, operation, ruleId, `${dto.name}.${propertyName}: ${verdict.reason}`, dto, propertyName));
      continue;
    }
    score.truePositives += 1;
    if (
      field.kind === 'object' &&
      propertySchema.kind === 'object' &&
      field.itemTypeName &&
      !stack.has(field.itemTypeName)
    ) {
      const nested = catalog.get(field.itemTypeName);
      if (nested) {
        stack.add(field.itemTypeName);
        compareObjectFields(route, operation, nested, propertySchema, ruleId, catalog, findings, score, stack);
        stack.delete(field.itemTypeName);
      } else {
        score.unresolved += 1;
      }
    }
    if (field.kind === 'array' && propertySchema.kind === 'array' && propertySchema.items?.kind === 'object' && field.itemTypeName) {
      const nested = catalog.get(field.itemTypeName);
      if (nested && !stack.has(field.itemTypeName)) {
        stack.add(field.itemTypeName);
        compareObjectFields(route, operation, nested, propertySchema.items, ruleId, catalog, findings, score, stack);
        stack.delete(field.itemTypeName);
      } else if (!nested) {
        score.unresolved += 1;
      }
    }
  }

  for (const field of fields) {
    if (consumed.has(field)) continue;
    if (field.jsonNameSource === 'unresolved' || field.kind === 'unknown') {
      score.unresolved += 1;
      continue;
    }
    if (schema.additionalProperties === false) {
      score.falsePositives += 1;
      findings.push(
        mismatchFinding(
          route,
          operation,
          ruleId,
          `DTO ${dto.name} declares "${field.name}", which OpenAPI forbids (additionalProperties: false) on ${operation.method} ${operation.path}.`,
          dto,
          field.name,
        ),
      );
      continue;
    }
    score.unresolved += 1;
  }
}

function locateField(fields: readonly ExtractedRouteDtoField[], propertyName: string): ExtractedRouteDtoField | undefined {
  return (
    fields.find((field) => field.name === propertyName) ??
    fields.find((field) => field.jsonNameSource === 'unresolved' && camelCase(field.name) === propertyName)
  );
}

function judgeField(
  field: ExtractedRouteDtoField,
  schema: ContractSchema,
  schemaRequired: boolean,
): { status: 'match' | 'mismatch' | 'unresolved'; reason: string } {
  if (field.kind === 'enum') {
    return judgeEnum(field, schema);
  }
  if (field.kind === 'unknown' || (schema.kind === 'unknown' && !schema.kinds?.length)) {
    return { status: 'unresolved', reason: 'static type or OpenAPI schema kind is unknown' };
  }
  if (schema.kind === 'unknown' && !primitiveCompatible(field.kind, schema)) {
    return { status: 'unresolved', reason: 'OpenAPI schema lists multiple types and none is confirmed for this C# type' };
  }
  if (!primitiveCompatible(field.kind, schema)) {
    return { status: 'mismatch', reason: `type "${field.typeText}" (${field.kind}) is incompatible with OpenAPI kind "${schema.kind}"` };
  }
  if (field.requiredSource === 'unresolved') {
    return { status: 'unresolved', reason: 'requiredness depends on unresolved serializer or nullable context' };
  }
  if (field.required !== schemaRequired) {
    return {
      status: 'mismatch',
      reason: `required is ${field.required} (${field.requiredSource ?? 'declared'}) but OpenAPI required is ${schemaRequired}`,
    };
  }
  if (field.nullable !== schema.nullable) {
    return { status: 'mismatch', reason: `nullable is ${field.nullable} but OpenAPI nullable is ${schema.nullable}` };
  }
  const constraint = constraintMismatch(field, schema);
  if (constraint) return { status: 'mismatch', reason: constraint };
  return { status: 'match', reason: '' };
}

function judgeEnum(
  field: ExtractedRouteDtoField,
  schema: ContractSchema,
): { status: 'match' | 'mismatch' | 'unresolved'; reason: string } {
  const names = (field.enumValues ?? []).map((value) => String(value));
  if (schema.enum && schema.enum.length > 0) {
    const schemaNames = schema.enum.map((value) => String(value));
    const same =
      names.length === schemaNames.length && names.every((name) => schemaNames.includes(name));
    if (same) return { status: 'match', reason: '' };
    if (field.enumSerialization === 'string') {
      return { status: 'mismatch', reason: `enum values [${names.join(', ')}] differ from OpenAPI [${schemaNames.join(', ')}]` };
    }
    return { status: 'unresolved', reason: 'enum serialization is not statically confirmed, and names differ from the OpenAPI enum' };
  }
  return { status: 'unresolved', reason: 'enum JSON serialization (string names or numeric values) is not confirmed' };
}

function primitiveCompatible(kind: ExtractedRouteDtoField['kind'], schema: ContractSchema): boolean {
  if (kind === 'number') {
    return schema.kind === 'number' || schema.kind === 'integer' || Boolean(schema.kinds?.some((item) => item === 'number' || item === 'integer'));
  }
  if (kind === 'string' && schema.kind === 'unknown') {
    return Boolean(schema.kinds?.includes('string'));
  }
  if (kind === 'array') return schema.kind === 'array';
  if (kind === 'object') return schema.kind === 'object';
  return kind === schema.kind;
}

function constraintMismatch(field: ExtractedRouteDtoField, schema: ContractSchema): string | null {
  const decorators = field.validationDecorators ?? [];
  const max = readNumeric(decorators, ['MaximumLength', 'MaxLength', 'StringLength']);
  if (max !== null && schema.maxLength !== undefined && max !== schema.maxLength) {
    return `maxLength ${max} does not match OpenAPI maxLength ${schema.maxLength}`;
  }
  const min = readNumeric(decorators, ['MinimumLength', 'MinLength']);
  if (min !== null && schema.minLength !== undefined && min !== schema.minLength) {
    return `minLength ${min} does not match OpenAPI minLength ${schema.minLength}`;
  }
  if (decorators.includes('EmailAddress') && schema.format && schema.format !== 'email') {
    return `EmailAddress does not match OpenAPI format "${schema.format}"`;
  }
  return null;
}

function readNumeric(decorators: readonly string[], names: readonly string[]): number | null {
  for (const decorator of decorators) {
    const [name, raw] = decorator.split(':');
    if (!name || !names.includes(name) || raw === undefined) continue;
    const value = Number(raw);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function selectSuccessSchema(operation: ContractOperation): ContractSchema | null {
  for (const status of ['200', '201', '202', '2XX', '2xx']) {
    const response = operation.responses.find((item) => item.status === status && item.schema !== null);
    if (response?.schema) return response.schema;
  }
  return null;
}

function camelCase(name: string): string {
  if (!name || name[0] === name[0]?.toLowerCase()) return name;
  return name[0]!.toLowerCase() + name.slice(1);
}

function unresolvedFinding(
  route: ExtractedBackendRoute,
  operation: ContractOperation,
  direction: 'request' | 'response',
  reason: string,
): BackendContractFinding {
  return {
    ruleId: 'BACKEND_UNRESOLVED_METADATA',
    severity: 'warning',
    framework: 'aspnet-core',
    description: `${direction} contract for ${operation.method} ${operation.path} is unresolved: ${reason}`,
    file: route.file,
    line: route.line,
    column: route.column,
    expected: 'Confirmed JSON field contract',
    observed: reason,
    confidence: 'low',
    provenance: 'unresolved',
    evidence: [...route.evidence, `openapi ${operation.method} ${operation.path}`],
    suggestion: 'Keep this as unresolved serializer or metadata behavior instead of a confirmed field mismatch.',
  };
}

function mismatchFinding(
  route: ExtractedBackendRoute,
  operation: ContractOperation,
  ruleId: 'BACKEND_REQUEST_DTO_MISMATCH' | 'BACKEND_RESPONSE_DTO_MISMATCH',
  reason: string,
  dto: ExtractedRouteDto | undefined,
  fieldName?: string,
): BackendContractFinding {
  return {
    ruleId,
    severity: 'error',
    framework: 'aspnet-core',
    description: reason,
    file: dto?.file ?? route.file,
    line: dto?.line ?? route.line,
    column: dto?.column ?? route.column,
    expected: `${operation.method} ${operation.path}`,
    observed: fieldName ?? dto?.name ?? route.handlerName,
    confidence: 'high',
    provenance: 'observed',
    evidence: [...route.evidence, ...(dto ? [`dto ${dto.name}`] : [])],
    suggestion: 'Align the C# JSON contract and the OpenAPI schema, or record the serializer behavior as unresolved when it is not static.',
  };
}
