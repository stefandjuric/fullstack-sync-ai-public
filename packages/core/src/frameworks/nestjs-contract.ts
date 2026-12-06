import type { ApiContract, ContractOperation, ContractSchema } from '@fssync/openapi';
import type { NestAnalysisResult, NestDtoField, NestDtoInfo, NestEndpoint } from '@fssync/react-analyzer';
import { pathSpecificity, pathsMatch } from '../paths.js';

export const BACKEND_CONTRACT_RULE_IDS = [
  'BACKEND_ROUTE_MISSING_IN_OPENAPI',
  'OPENAPI_OPERATION_UNMATCHED_IN_BACKEND',
  'BACKEND_HTTP_METHOD_MISMATCH',
  'BACKEND_PATH_MISMATCH',
  'BACKEND_REQUEST_DTO_MISMATCH',
  'BACKEND_RESPONSE_DTO_MISMATCH',
  'BACKEND_UNRESOLVED_METADATA',
] as const;

export type BackendContractRuleId = (typeof BACKEND_CONTRACT_RULE_IDS)[number];

export interface BackendContractFinding {
  readonly ruleId: BackendContractRuleId;
  readonly severity: 'error' | 'warning' | 'info';
  readonly framework: 'nestjs' | 'aspnet-core';
  readonly description: string;
  readonly file: string | null;
  readonly line: number | null;
  readonly column: number | null;
  readonly expected: string | null;
  readonly observed: string | null;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly provenance: 'observed' | 'inferred' | 'ambiguous' | 'unresolved';
  readonly evidence: readonly string[];
  readonly suggestion: string;
}

export interface BackendContractMatch {
  readonly endpointId: string;
  readonly operationId: string;
  readonly method: string;
  readonly path: string;
  readonly provenance: 'observed' | 'inferred';
}

export interface BackendContractValidationResult {
  readonly matchedEndpoints: readonly BackendContractMatch[];
  readonly findings: readonly BackendContractFinding[];
  readonly unresolvedEndpoints: number;
}

/**
 * Compares statically extracted NestJS endpoints and DTOs against an existing
 * `@fssync/openapi` `ApiContract`. Does not implement a second OpenAPI parser.
 */
export function validateNestJsAgainstContract(
  contract: ApiContract,
  nest: NestAnalysisResult,
): BackendContractValidationResult {
  const findings: BackendContractFinding[] = [];
  const matchedEndpoints: BackendContractMatch[] = [];
  const matchedOpKeys = new Set<string>();
  let unresolvedEndpoints = 0;

  for (const endpoint of nest.endpoints) {
    if (!endpoint.httpMethod || !endpoint.canonicalPath || endpoint.provenance === 'unresolved') {
      unresolvedEndpoints += 1;
      findings.push({
        ruleId: 'BACKEND_UNRESOLVED_METADATA',
        severity: 'warning',
        framework: 'nestjs',
        description:
          endpoint.unresolvedReason ??
          `Endpoint ${endpoint.controllerName}.${endpoint.handlerName} could not be statically resolved.`,
        file: endpoint.file,
        line: endpoint.line,
        column: endpoint.column,
        expected: 'Static HTTP method and route path decorator',
        observed: `${endpoint.httpMethod ?? 'UNKNOWN'} ${endpoint.rawPath ?? '(dynamic)'}`,
        confidence: 'low',
        provenance: 'unresolved',
        evidence: endpoint.evidence,
        suggestion:
          'Use static string literals or const strings in @Controller/@Get/@Post decorators so contract validation can verify this route.',
      });
      continue;
    }

    const samePathOps = contract.operations
      .filter((op) => pathsMatch(op.path, endpoint.canonicalPath!))
      .sort(
        (a, b) =>
          pathSpecificity(b.path, endpoint.canonicalPath!) -
          pathSpecificity(a.path, endpoint.canonicalPath!),
      );

    const exact = samePathOps.find((op) => op.method === endpoint.httpMethod);
    if (exact) {
      const opKey = `${exact.method} ${exact.path}`;
      matchedOpKeys.add(opKey);
      matchedEndpoints.push({
        endpointId: endpoint.id,
        operationId: `operation:${opKey}`,
        method: exact.method,
        path: exact.path,
        provenance: endpoint.provenance === 'observed' ? 'observed' : 'inferred',
      });
      compareEndpointDtos(endpoint, exact, findings);
      continue;
    }

    if (samePathOps.length > 0) {
      const allowed = [...new Set(samePathOps.map((op) => op.method))].sort();
      findings.push({
        ruleId: 'BACKEND_HTTP_METHOD_MISMATCH',
        severity: 'error',
        framework: 'nestjs',
        description: `NestJS handler ${endpoint.controllerName}.${endpoint.handlerName} exposes ${endpoint.httpMethod} ${endpoint.canonicalPath}, but OpenAPI documents ${allowed.join(' | ')} for that path.`,
        file: endpoint.file,
        line: endpoint.line,
        column: endpoint.column,
        expected: `${allowed.join(' | ')} ${samePathOps[0]!.path}`,
        observed: `${endpoint.httpMethod} ${endpoint.canonicalPath}`,
        confidence: endpoint.confidence,
        provenance: endpoint.provenance,
        evidence: [...endpoint.evidence, `openapi-path ${samePathOps[0]!.path}`],
        suggestion:
          'Align the NestJS HTTP method decorator or regenerate the OpenAPI document to match.',
      });
      continue;
    }

    // Check near path mismatch (same method, trailing/prefix difference)
    const nearMatch = findNearPathMatch(contract.operations, endpoint.httpMethod, endpoint.canonicalPath);
    if (nearMatch) {
      findings.push({
        ruleId: 'BACKEND_PATH_MISMATCH',
        severity: 'error',
        framework: 'nestjs',
        description: `NestJS route ${endpoint.httpMethod} ${endpoint.canonicalPath} closely resembles OpenAPI ${nearMatch.method} ${nearMatch.path} (possible prefix or segment mismatch).`,
        file: endpoint.file,
        line: endpoint.line,
        column: endpoint.column,
        expected: `${nearMatch.method} ${nearMatch.path}`,
        observed: `${endpoint.httpMethod} ${endpoint.canonicalPath}`,
        confidence: 'medium',
        provenance: 'inferred',
        evidence: [...endpoint.evidence, `near-openapi-match ${nearMatch.method} ${nearMatch.path}`],
        suggestion:
          'Verify global prefix (`app.setGlobalPrefix(...)`), @Controller prefix, or OpenAPI path key.',
      });
      continue;
    }

    findings.push({
      ruleId: 'BACKEND_ROUTE_MISSING_IN_OPENAPI',
      severity: 'warning',
      framework: 'nestjs',
      description: `NestJS handler ${endpoint.controllerName}.${endpoint.handlerName} exposes ${endpoint.httpMethod} ${endpoint.canonicalPath}, which is not documented in the OpenAPI contract.`,
      file: endpoint.file,
      line: endpoint.line,
      column: endpoint.column,
      expected: 'Documented OpenAPI operation matching backend route',
      observed: `${endpoint.httpMethod} ${endpoint.canonicalPath}`,
      confidence: endpoint.confidence,
      provenance: endpoint.provenance,
      evidence: endpoint.evidence,
      suggestion:
        'Regenerate your OpenAPI 3.x document or mark internal routes explicitly if intentionally undocumented.',
    });
  }

  // Flag OpenAPI operations with no matching static NestJS handler (strictly warning, never error)
  for (const op of contract.operations) {
    const key = `${op.method} ${op.path}`;
    if (matchedOpKeys.has(key)) continue;
    findings.push({
      ruleId: 'OPENAPI_OPERATION_UNMATCHED_IN_BACKEND',
      severity: 'warning',
      framework: 'nestjs',
      description:
        unresolvedEndpoints > 0
          ? `OpenAPI operation ${key} was not matched to a static NestJS handler (${unresolvedEndpoints} backend endpoint(s) were unresolved).`
          : `OpenAPI operation ${key} has no matching static NestJS controller route.`,
      file: null,
      line: null,
      column: null,
      expected: `NestJS controller handler implementing ${key}`,
      observed: 'No matching static NestJS route found',
      confidence: unresolvedEndpoints > 0 ? 'low' : 'medium',
      provenance: unresolvedEndpoints > 0 ? 'ambiguous' : 'inferred',
      evidence: [`openapi-operation ${key}`],
      suggestion:
        'Confirm whether this operation was removed, moved to another service, or uses a dynamic route decorator.',
    });
  }

  // Surface unresolved NestJS diagnostics (untyped @Body() etc.) as metadata warnings
  for (const diag of nest.diagnostics) {
    if (diag.code === 'NEST_UNTYPED_DTO_PARAMETER') {
      findings.push({
        ruleId: 'BACKEND_UNRESOLVED_METADATA',
        severity: 'warning',
        framework: 'nestjs',
        description: diag.message,
        file: diag.file,
        line: diag.line,
        column: diag.column,
        expected: 'Typed DTO class or interface for @Body()/@Query()',
        observed: diag.code,
        confidence: 'low',
        provenance: diag.provenance,
        evidence: diag.evidence,
        suggestion: 'Annotate @Body()/@Query() parameters with a concrete DTO class or interface.',
      });
    }
  }

  return {
    matchedEndpoints: matchedEndpoints.sort((a, b) => a.endpointId.localeCompare(b.endpointId)),
    findings: findings.sort(
      (a, b) =>
        (a.file ?? '').localeCompare(b.file ?? '') ||
        (a.line ?? 0) - (b.line ?? 0) ||
        a.ruleId.localeCompare(b.ruleId) ||
        a.description.localeCompare(b.description),
    ),
    unresolvedEndpoints,
  };
}

function compareEndpointDtos(
  endpoint: NestEndpoint,
  op: ContractOperation,
  findings: BackendContractFinding[],
): void {
  // 1. Request Body DTO comparison
  const reqSchema = op.requestBody?.schema;
  if (reqSchema && reqSchema.kind === 'object') {
    if (!endpoint.requestBodyDto) {
      findings.push({
        ruleId: 'BACKEND_REQUEST_DTO_MISMATCH',
        severity: 'warning',
        framework: 'nestjs',
        description: `OpenAPI ${op.method} ${op.path} declares a requestBody, but NestJS handler ${endpoint.controllerName}.${endpoint.handlerName} has no statically visible @Body() DTO.`,
        file: endpoint.file,
        line: endpoint.line,
        column: endpoint.column,
        expected: 'Typed @Body() DTO matching OpenAPI requestBody',
        observed: 'No typed @Body() parameter detected',
        confidence: 'medium',
        provenance: 'inferred',
        evidence: [...endpoint.evidence, `openapi-request-body ${op.method} ${op.path}`],
        suggestion: 'Add a typed @Body() DTO or verify if the request body is read via raw request/pipe.',
      });
    } else if (endpoint.requestBodyDto.unresolvedReason) {
      findings.push({
        ruleId: 'BACKEND_UNRESOLVED_METADATA',
        severity: 'warning',
        framework: 'nestjs',
        description: `Request DTO ${endpoint.requestBodyDto.name} on ${op.method} ${op.path}: ${endpoint.requestBodyDto.unresolvedReason}`,
        file: endpoint.requestBodyDto.file,
        line: endpoint.requestBodyDto.line,
        column: endpoint.requestBodyDto.column,
        expected: `Resolvable DTO definition for ${endpoint.requestBodyDto.name}`,
        observed: 'DTO declaration not found in scanned backend files',
        confidence: 'low',
        provenance: 'unresolved',
        evidence: [...endpoint.evidence, `dto ${endpoint.requestBodyDto.name}`],
        suggestion: 'Ensure DTO files are inside backend.root so fields can be validated against OpenAPI.',
      });
    } else {
      compareDtoObjectFields(
        endpoint,
        op,
        endpoint.requestBodyDto,
        reqSchema,
        'BACKEND_REQUEST_DTO_MISMATCH',
        findings,
      );
    }
  }

  // 2. Response DTO comparison (only when BOTH NestJS response DTO & OpenAPI 2xx object schema are known)
  const successResp = selectSuccessResponse(op);
  if (
    successResp &&
    endpoint.responseDto &&
    !endpoint.responseDto.unresolvedReason &&
    endpoint.responseDto.fields.length > 0
  ) {
    const targetSchema =
      successResp.kind === 'array' && successResp.items?.kind === 'object'
        ? successResp.items
        : successResp.kind === 'object'
          ? successResp
          : null;
    if (targetSchema) {
      compareDtoObjectFields(
        endpoint,
        op,
        endpoint.responseDto,
        targetSchema,
        'BACKEND_RESPONSE_DTO_MISMATCH',
        findings,
      );
    }
  }
}

function compareDtoObjectFields(
  endpoint: NestEndpoint,
  op: ContractOperation,
  dto: NestDtoInfo,
  schema: ContractSchema,
  ruleId: 'BACKEND_REQUEST_DTO_MISMATCH' | 'BACKEND_RESPONSE_DTO_MISMATCH',
  findings: BackendContractFinding[],
): void {
  const schemaProps = schema.properties ?? {};
  const requiredSet = new Set(schema.required ?? []);
  const dtoFields = new Map<string, NestDtoField>(dto.fields.map((f) => [f.name, f]));

  // Required OpenAPI fields missing from DTO
  for (const reqField of requiredSet) {
    const dtoField = dtoFields.get(reqField);
    if (!dtoField) {
      findings.push({
        ruleId,
        severity: 'error',
        framework: 'nestjs',
        description: `DTO ${dto.name} for ${op.method} ${op.path} is missing required OpenAPI field "${reqField}".`,
        file: dto.file,
        line: dto.line,
        column: dto.column,
        expected: `Required field "${reqField}" in ${dto.name}`,
        observed: `Field "${reqField}" absent in ${dto.name}`,
        confidence: 'high',
        provenance: 'observed',
        evidence: [...endpoint.evidence, `dto ${dto.name} ${dto.file}:${dto.line}:${dto.column}`],
        suggestion: `Add "${reqField}" to ${dto.name} or update the OpenAPI schema.`,
      });
    }
  }

  // Field-level type compatibility when both kinds are statically known
  for (const [fieldName, dtoField] of dtoFields) {
    const schemaProp = schemaProps[fieldName];
    if (!schemaProp) {
      if (schema.additionalProperties === false) {
        findings.push({
          ruleId,
          severity: 'error',
          framework: 'nestjs',
          description: `DTO ${dto.name} declares extra field "${fieldName}", which is forbidden by OpenAPI (additionalProperties: false) on ${op.method} ${op.path}.`,
          file: dto.file,
          line: dto.line,
          column: dto.column,
          expected: `Only documented properties (${Object.keys(schemaProps).join(', ')})`,
          observed: `Extra property "${fieldName}" on ${dto.name}`,
          confidence: 'high',
          provenance: 'observed',
          evidence: [...endpoint.evidence, `dto ${dto.name}.${fieldName}`],
          suggestion: `Document "${fieldName}" in OpenAPI or remove it from ${dto.name}.`,
        });
      }
      continue;
    }

    if (dtoField.kind === 'unknown' || schemaProp.kind === 'unknown') continue;
    if (!kindsCompatible(dtoField, schemaProp)) {
      findings.push({
        ruleId,
        severity: 'error',
        framework: 'nestjs',
        description: `DTO ${dto.name}.${fieldName} has static type "${dtoField.typeText}" (${dtoField.kind}), incompatible with OpenAPI schema kind "${schemaProp.kind}" on ${op.method} ${op.path}.`,
        file: dto.file,
        line: dto.line,
        column: dto.column,
        expected: `${fieldName}: ${schemaProp.kind}`,
        observed: `${fieldName}: ${dtoField.typeText}`,
        confidence: 'high',
        provenance: 'observed',
        evidence: [...endpoint.evidence, `dto ${dto.name}.${fieldName}`],
        suggestion: `Align the type of "${fieldName}" between ${dto.name} and the OpenAPI schema.`,
      });
    }
  }
}

function kindsCompatible(dtoField: NestDtoField, schema: ContractSchema): boolean {
  if (dtoField.kind === 'enum') {
    if (schema.enum && dtoField.enumValues) {
      return dtoField.enumValues.every((v) => schema.enum!.includes(v));
    }
    return schema.kind === 'string' || schema.kind === 'number' || schema.kind === 'integer';
  }
  if (dtoField.kind === 'number') {
    return schema.kind === 'number' || schema.kind === 'integer';
  }
  return dtoField.kind === schema.kind;
}

function selectSuccessResponse(op: ContractOperation): ContractSchema | null {
  for (const status of ['200', '201', '202', '2XX', '2xx']) {
    const resp = op.responses.find((r) => r.status === status && r.schema !== null);
    if (resp?.schema) return resp.schema;
  }
  return null;
}

function findNearPathMatch(
  ops: readonly ContractOperation[],
  method: string,
  canonicalPath: string,
): ContractOperation | undefined {
  const norm = canonicalPath.replace(/^\/api(?=\/|$)/, '') || '/';
  for (const op of ops) {
    if (op.method !== method) continue;
    const opNorm = op.path.replace(/^\/api(?=\/|$)/, '') || '/';
    if (opNorm !== canonicalPath && (pathsMatch(opNorm, norm) || pathsMatch(op.path, `/api${canonicalPath}`))) {
      return op;
    }
  }
  return undefined;
}
