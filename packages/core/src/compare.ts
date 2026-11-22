import type { ApiContract, ContractOperation, ContractSchema } from '@fssync/openapi';
import type { DetectedCall, InferredTypeShape, RequestBodyInfo } from '@fssync/react-analyzer';
import type { CheckLevel, Confidence, Finding, Resolution, RuleId, Severity } from './model.js';
import { pathSpecificity, pathsMatch } from './paths.js';

const ALTERNATIVE_LIMIT = 32;

export interface EvaluatedCall {
  call: DetectedCall;
  matched: boolean;
  responseCompared: boolean;
  findings: Finding[];
  resolution: Resolution;
  requestCheck: CheckLevel;
  responseCheck: CheckLevel;
  operations: string[];
}

export function evaluateCalls(contract: ApiContract, calls: DetectedCall[]): EvaluatedCall[] {
  return calls.map((call) => evaluateCall(contract, call));
}

export function compareContract(contract: ApiContract, calls: DetectedCall[]): Finding[] {
  return sortFindings(evaluateCalls(contract, calls).flatMap((result) => result.findings));
}

function evaluateCall(contract: ApiContract, call: DetectedCall): EvaluatedCall {
  const methods =
    call.methods && call.methods.length > 0 ? call.methods : call.method ? [call.method] : [];
  const paths = call.paths && call.paths.length > 0 ? call.paths : call.path ? [call.path] : [];
  if (call.unresolved || methods.length === 0 || paths.length === 0) {
    return blank(call, 'unresolved', [
      unresolvedFinding(
        call,
        call.unresolvedReason ?? 'The call could not be resolved statically.',
      ),
    ]);
  }
  if (methods.length * paths.length > ALTERNATIVE_LIMIT) {
    return blank(call, 'unresolved', [
      unresolvedFinding(
        call,
        `Route alternatives exceed the expansion limit of ${ALTERNATIVE_LIMIT}.`,
      ),
    ]);
  }

  const multiple = methods.length * paths.length > 1;
  const findings: Finding[] = [];
  const matched: Array<{ method: string; path: string; operation: ContractOperation }> = [];
  let failed = 0;
  for (const path of paths) {
    for (const method of methods) {
      const one = matchAlternative(contract, call, method, path);
      if (one.operation) matched.push({ method, path, operation: one.operation });
      else {
        failed += 1;
        findings.push(
          ...one.findings.map((finding) => tagAlternative(finding, method, path, multiple)),
        );
      }
    }
  }
  const requestLevels: CheckLevel[] = [];
  const responseLevels: CheckLevel[] = [];
  for (const alternative of matched) {
    const request = compareRequest(call, alternative.operation);
    const response = compareResponse(call, alternative.operation);
    findings.push(
      ...request.findings.map((finding) =>
        tagAlternative(finding, alternative.method, alternative.path, multiple),
      ),
      ...compareQuery(call, alternative.operation).map((finding) =>
        tagAlternative(finding, alternative.method, alternative.path, multiple),
      ),
      ...response.findings.map((finding) =>
        tagAlternative(finding, alternative.method, alternative.path, multiple),
      ),
    );
    requestLevels.push(request.check);
    responseLevels.push(response.check);
  }
  const requestCheck = aggregateCheck(requestLevels);
  const responseCheck = aggregateCheck(responseLevels);
  return {
    call,
    matched: failed === 0 && matched.length > 0,
    responseCompared: responseCheck === 'checked',
    findings: dedupeFindings(findings),
    resolution: resolutionOf(failed, matched.length, findings),
    requestCheck,
    responseCheck,
    operations: [
      ...new Set(matched.map((item) => `${item.operation.method} ${item.operation.path}`)),
    ],
  };
}

function matchAlternative(
  contract: ApiContract,
  call: DetectedCall,
  method: string,
  path: string,
): { operation: ContractOperation | null; findings: Finding[] } {
  const pathMatches = contract.operations.filter((operation) => pathsMatch(operation.path, path));
  if (pathMatches.length === 0) {
    if (path.includes('{')) {
      return {
        operation: null,
        findings: [
          unresolvedFinding(
            call,
            'The URL pattern contains dynamic segments that do not align with a documented path. It was not guessed.',
          ),
        ],
      };
    }
    return { operation: null, findings: [endpointNotFound(call, contract, method, path)] };
  }
  const bestScore = Math.max(
    ...pathMatches.map((operation) => pathSpecificity(operation.path, path)),
  );
  const best = pathMatches.filter(
    (operation) => pathSpecificity(operation.path, path) === bestScore,
  );
  const methodMatches = best.filter((operation) => operation.method === method);
  if (methodMatches.length === 0) {
    return { operation: null, findings: [methodMismatch(call, best, method, path)] };
  }
  const distinctPaths = new Set(methodMatches.map((operation) => operation.path));
  const operation = methodMatches[0];
  if (!operation || distinctPaths.size > 1) {
    return {
      operation: null,
      findings: [unresolvedFinding(call, 'The call matches more than one OpenAPI operation.')],
    };
  }
  return { operation, findings: [] };
}

function blank(call: DetectedCall, resolution: Resolution, findings: Finding[]): EvaluatedCall {
  return {
    call,
    matched: false,
    responseCompared: false,
    findings,
    resolution,
    requestCheck: 'none',
    responseCheck: 'none',
    operations: [],
  };
}

function resolutionOf(failed: number, matched: number, findings: Finding[]): Resolution {
  if (matched > 0 && failed > 0) return 'partial';
  if (matched > 0) return 'full';
  if (findings.some((finding) => finding.ruleId !== 'UNRESOLVED_CALL')) return 'full';
  return 'unresolved';
}

function aggregateCheck(levels: CheckLevel[]): CheckLevel {
  if (levels.length === 0) return 'none';
  if (levels.some((level) => level === 'partial')) return 'partial';
  if (levels.every((level) => level === 'none')) return 'none';
  if (
    levels.every((level) => level === 'checked' || level === 'none') &&
    levels.some((level) => level === 'checked')
  )
    return 'checked';
  return 'partial';
}

function tagAlternative(
  finding: Finding,
  method: string,
  path: string,
  multiple: boolean,
): Finding {
  if (!multiple) return finding;
  return {
    ...finding,
    description: `${method} ${path}: ${finding.description}`,
    evidence: [...finding.evidence, `Alternative ${method} ${path}`],
  };
}

function dedupeFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const unique: Finding[] = [];
  for (const finding of findings) {
    const key = [
      finding.ruleId,
      finding.file,
      finding.line,
      finding.column,
      finding.description,
      finding.observed,
    ].join('\0');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(finding);
  }
  return unique;
}

function compareRequest(
  call: DetectedCall,
  operation: ContractOperation,
): { findings: Finding[]; check: CheckLevel } {
  const request = operation.requestBody;
  const schema = request?.schema;
  if (!schema || schema.kind !== 'object') {
    if (request?.required && call.requestBody.presence === 'absent') {
      return {
        findings: [missingField(call, '(body)', 'a request body', 'no request body')],
        check: 'checked',
      };
    }
    return { findings: [], check: 'none' };
  }
  if (call.requestBody.presence === 'unknown') return { findings: [], check: 'none' };
  if (call.requestBody.presence === 'absent') {
    if (!request?.required) return { findings: [], check: 'checked' };
    return {
      findings: (schema.required ?? []).map((field) =>
        missingField(
          call,
          field,
          `request body includes required field "${field}"`,
          'request body is absent',
        ),
      ),
      check: 'checked',
    };
  }
  const findings: Finding[] = [];
  const shape = call.requestBody.shape;
  let partial = false;
  if (call.requestBody.closed && shape?.kind !== 'object') {
    for (const field of schema.required ?? []) {
      if (!call.requestBody.properties.some((property) => property.name === field)) {
        findings.push(
          missingField(
            call,
            field,
            `request body includes required field "${field}"`,
            `closed object literal fields: ${fieldList(call.requestBody)}`,
          ),
        );
      }
    }
  }
  for (const property of call.requestBody.properties) {
    const propertySchema = schema.properties?.[property.name];
    if (!propertySchema) {
      if (schema.additionalProperties === false)
        findings.push(unknownField(call, property.name, schema));
      continue;
    }
    if (
      property.valueKind === 'literal' &&
      propertySchema.enum &&
      !enumHas(propertySchema.enum, property.literal)
    ) {
      findings.push(
        invalidEnum(call, property.name, propertySchema.enum, String(property.literal)),
      );
    }
  }
  if (shape && shape.kind !== 'unknown') {
    const typed = compareRequestShape(schema, shape, call, 'body', call.requestBody.closed, 0);
    findings.push(...typed.findings);
    partial = typed.partial;
  } else if (!call.requestBody.closed) {
    partial = true;
  }
  if (!call.requestBody.closed && (!shape || shape.kind === 'unknown')) partial = true;
  return { findings, check: partial ? 'partial' : 'checked' };
}

function compareRequestShape(
  schema: ContractSchema,
  shape: InferredTypeShape,
  call: DetectedCall,
  label: string,
  closed: boolean,
  depth: number,
): { findings: Finding[]; partial: boolean } {
  if (depth > 8 || schemaIsUnknown(schema) || shape.kind === 'unknown') {
    return { findings: [], partial: true };
  }
  if (isNullShape(shape)) {
    if (schema.nullable || schema.kind === 'null') return { findings: [], partial: false };
    return {
      findings: [requestTypeMismatch(call, label, 'non-null', 'null', 'error')],
      partial: false,
    };
  }
  if (schema.kind === 'array') {
    if (shape.kind !== 'array' || !shape.items || !schema.items) {
      return shape.kind === 'array'
        ? { findings: [], partial: true }
        : {
            findings: [
              requestTypeMismatch(call, label, schema.kind, describeShape(shape), 'error'),
            ],
            partial: false,
          };
    }
    return compareRequestShape(schema.items, shape.items, call, `${label}[]`, true, depth + 1);
  }
  if (schema.kind === 'object' && shape.kind === 'object') {
    const findings: Finding[] = [];
    let partial = false;
    for (const [name, propertySchema] of Object.entries(schema.properties ?? {})) {
      const property = shape.properties?.find((item) => item.name === name);
      const required = (schema.required ?? []).includes(name);
      if (!property) {
        if (required && closed) {
          findings.push(
            missingField(
              call,
              name,
              `request body includes required field "${name}"`,
              `typed object fields: ${shape.properties?.map((item) => item.name).join(', ') || '(none)'}`,
            ),
          );
        } else if (required) partial = true;
        continue;
      }
      if (required && property.optional) {
        findings.push(
          missingField(
            call,
            name,
            `request body includes required field "${name}"`,
            `${name} is optional in the TypeScript type`,
            'warning',
          ),
        );
      }
      const child = compareRequestShape(
        propertySchema,
        property.shape,
        call,
        `${label}.${name}`,
        true,
        depth + 1,
      );
      findings.push(...child.findings);
      partial = partial || child.partial;
    }
    if (closed && schema.additionalProperties === false) {
      for (const property of shape.properties ?? []) {
        if (!schema.properties?.[property.name])
          findings.push(unknownField(call, property.name, schema));
      }
    }
    return { findings, partial };
  }
  if (
    schema.enum &&
    schema.enum.length > 0 &&
    (shape.kind === 'literal' || shape.kind === 'union')
  ) {
    const literals =
      shape.kind === 'literal' && shape.literal !== undefined
        ? [shape.literal]
        : (shape.literals ?? []);
    if (literals.length === 0) return { findings: [], partial: true };
    const outside = literals.filter((value) => !enumHas(schema.enum!, value));
    if (outside.length === 0) return { findings: [], partial: false };
    return {
      findings: [
        invalidEnum(
          call,
          label,
          schema.enum,
          outside.map((value) => String(value)).join(' | '),
          outside.length === literals.length ? 'error' : 'warning',
        ),
      ],
      partial: false,
    };
  }
  const observed = broaden(shape);
  if (!schemaAccepts(schema, observed)) {
    return {
      findings: [
        requestTypeMismatch(call, label, schemaLabel(schema), describeShape(shape), 'error'),
      ],
      partial: false,
    };
  }
  if (!schema.nullable && shape.nullable) {
    return {
      findings: [requestTypeMismatch(call, label, 'non-null', 'nullable', 'warning')],
      partial: false,
    };
  }
  return { findings: [], partial: false };
}

function compareQuery(call: DetectedCall, operation: ContractOperation): Finding[] {
  const findings: Finding[] = [];
  for (const query of call.query) {
    const parameter = operation.parameters.find(
      (item) => item.in === 'query' && item.name === query.name,
    );
    if (!parameter?.schema.enum || query.valueKind !== 'literal' || query.literal === undefined)
      continue;
    if (!enumHas(parameter.schema.enum, query.literal)) {
      findings.push(invalidEnum(call, query.name, parameter.schema.enum, query.literal));
    }
  }
  return findings;
}

function compareResponse(
  call: DetectedCall,
  operation: ContractOperation,
): { check: CheckLevel; findings: Finding[] } {
  const response = pickSuccessResponse(operation);
  const schema = response?.schema;
  const shape = call.responseType?.shape;
  if (!schema || !shape || schemaIsUnknown(schema) || shape.kind === 'unknown') {
    return { check: 'none', findings: [] };
  }
  const compared = compareShape(schema, shape, call, 'response', 0);
  return { check: compared.partial ? 'partial' : 'checked', findings: compared.findings };
}

function compareShape(
  schema: ContractSchema,
  shape: InferredTypeShape,
  call: DetectedCall,
  label: string,
  depth: number,
): { findings: Finding[]; partial: boolean } {
  if (depth > 8 || schemaIsUnknown(schema) || shape.kind === 'unknown') {
    return { findings: [], partial: true };
  }
  if (isNullShape(shape)) {
    if (schema.nullable || schema.kind === 'null') return { findings: [], partial: false };
    return {
      findings: [responseMismatch(call, label, 'non-null', 'null', 'error')],
      partial: false,
    };
  }
  if (schema.kind === 'array') {
    if (shape.kind !== 'array' || !shape.items || !schema.items) {
      return shape.kind === 'array'
        ? { findings: [], partial: true }
        : {
            findings: [responseMismatch(call, label, schema.kind, describeShape(shape), 'error')],
            partial: false,
          };
    }
    return compareShape(schema.items, shape.items, call, `${label}[]`, depth + 1);
  }
  if (
    schema.enum &&
    schema.enum.length > 0 &&
    (shape.kind === 'union' || shape.kind === 'literal')
  ) {
    const literals =
      shape.kind === 'literal' && shape.literal !== undefined
        ? [shape.literal]
        : (shape.literals ?? []);
    const missing = schema.enum.filter((value) => value !== null && !literals.includes(value));
    if (missing.length > 0) {
      return {
        findings: [
          responseMismatch(
            call,
            label,
            `enum ${formatList(schema.enum)}`,
            literals.map((value) => String(value)).join(' | ') || 'no literals',
            'warning',
          ),
        ],
        partial: false,
      };
    }
    return { findings: [], partial: false };
  }
  const observedKind = broaden(shape);
  if (!schemaAccepts(schema, observedKind)) {
    return {
      findings: [responseMismatch(call, label, schemaLabel(schema), describeShape(shape), 'error')],
      partial: false,
    };
  }
  if (schema.kind === 'object' && shape.kind === 'object') {
    const findings: Finding[] = [];
    let partial = false;
    for (const [name, propertySchema] of Object.entries(schema.properties ?? {})) {
      const property = shape.properties?.find((item) => item.name === name);
      if (!property) {
        if ((schema.required ?? []).includes(name)) {
          findings.push(
            responseMismatch(
              call,
              `${label}.${name}`,
              propertySchema.kind,
              'missing property',
              'warning',
            ),
          );
        }
        continue;
      }
      const child = compareShape(
        propertySchema,
        property.shape,
        call,
        `${label}.${name}`,
        depth + 1,
      );
      findings.push(...child.findings);
      partial = partial || child.partial;
    }
    if (schema.additionalProperties === false) {
      for (const property of shape.properties ?? []) {
        if (!schema.properties?.[property.name]) {
          findings.push(
            responseMismatch(
              call,
              `${label}.${property.name}`,
              'property absent from schema',
              property.name,
              'warning',
            ),
          );
        }
      }
    }
    return { findings, partial };
  }
  if (!schema.nullable && shape.nullable) {
    return {
      findings: [responseMismatch(call, label, 'non-null', 'nullable', 'warning')],
      partial: false,
    };
  }
  return { findings: [], partial: false };
}

function isNullShape(shape: InferredTypeShape): boolean {
  return shape.kind === 'null' || (shape.kind === 'literal' && shape.literal === null);
}

function schemaIsUnknown(schema: ContractSchema): boolean {
  return schema.kind === 'unknown' && (!schema.kinds || schema.kinds.length === 0);
}

function schemaAccepts(schema: ContractSchema, observed: string): boolean {
  if (schema.kinds && schema.kinds.length > 0) {
    return schema.kinds.some((kind) => kindsCompatible(kind, observed));
  }
  if (schema.kind === 'unknown') return false;
  return kindsCompatible(schema.kind, observed);
}

function schemaLabel(schema: ContractSchema): string {
  if (schema.kinds && schema.kinds.length > 0) return schema.kinds.join(' | ');
  return schema.kind;
}

function pickSuccessResponse(operation: ContractOperation) {
  return operation.responses
    .filter((response) => /^2\d\d$/.test(response.status) && response.schema)
    .sort((left, right) => left.status.localeCompare(right.status))[0];
}

function kindsCompatible(schemaKind: ContractSchema['kind'], observed: string): boolean {
  if (schemaKind === 'integer') return observed === 'number' || observed === 'integer';
  if (schemaKind === 'number') return observed === 'number' || observed === 'integer';
  return schemaKind === observed;
}

function broaden(shape: InferredTypeShape): string {
  if (shape.kind === 'literal') {
    if (typeof shape.literal === 'string') return 'string';
    if (typeof shape.literal === 'number') return 'number';
    if (typeof shape.literal === 'boolean') return 'boolean';
    if (shape.literal === null) return 'null';
  }
  if (shape.kind === 'union') {
    const literals = shape.literals ?? [];
    if (literals.length > 0 && literals.every((value) => typeof value === 'string'))
      return 'string';
    if (literals.length > 0 && literals.every((value) => typeof value === 'number'))
      return 'number';
    if (literals.length > 0 && literals.every((value) => typeof value === 'boolean'))
      return 'boolean';
  }
  return shape.kind;
}

function describeShape(shape: InferredTypeShape): string {
  if (shape.kind === 'literal') return String(shape.literal);
  if (shape.kind === 'union')
    return (shape.literals ?? []).map((value) => String(value)).join(' | ');
  if (shape.nullable) return `nullable ${shape.kind}`;
  return shape.kind;
}

function endpointNotFound(
  call: DetectedCall,
  contract: ApiContract,
  method: string,
  path: string,
): Finding {
  const documented = contract.operations.map(
    (operation) => `${operation.method} ${operation.path}`,
  );
  const preview = documented.slice(0, 8).join(', ');
  return finding(call, {
    ruleId: 'ENDPOINT_NOT_FOUND',
    severity: 'error',
    description: `No OpenAPI path matches ${method} ${path}.`,
    expected: preview ? `One of: ${preview}` : 'A documented path',
    observed: `${method} ${path}`,
    suggestion: 'Point the call at a documented path, or add this path to the OpenAPI document.',
  });
}

function methodMismatch(
  call: DetectedCall,
  operations: ContractOperation[],
  method: string,
  path: string,
): Finding {
  const methods = [...new Set(operations.map((operation) => operation.method))].join(' | ');
  const documented = operations[0]?.path ?? path;
  return finding(call, {
    ruleId: 'HTTP_METHOD_MISMATCH',
    severity: 'error',
    description: `${method} is not documented for ${documented}.`,
    expected: `${methods} ${documented}`,
    observed: `${method} ${path}`,
    suggestion: 'Use a documented HTTP method, or add this method to the OpenAPI operation.',
  });
}

function missingField(
  call: DetectedCall,
  field: string,
  expected: string,
  observed: string,
  severity: Severity = 'error',
): Finding {
  return finding(call, {
    ruleId: 'MISSING_REQUIRED_REQUEST_FIELD',
    severity,
    description: `Required request field "${field}" was not found in the static payload.`,
    expected,
    observed,
    suggestion: `Add "${field}" to the request payload or stop marking it required in the contract.`,
  });
}

function unknownField(call: DetectedCall, field: string, schema: ContractSchema): Finding {
  const allowed = Object.keys(schema.properties ?? {});
  return finding(call, {
    ruleId: 'UNKNOWN_REQUEST_FIELD',
    severity: 'error',
    description: `Request field "${field}" is not in the schema, and additionalProperties is false.`,
    expected: `Properties allowed by the schema: ${allowed.join(', ') || '(none)'}`,
    observed: `Field "${field}"`,
    suggestion: 'Remove the field, or update the contract if the API accepts it.',
  });
}

function invalidEnum(
  call: DetectedCall,
  name: string,
  allowed: Array<string | number | boolean | null>,
  observed: string,
  severity: Severity = 'error',
): Finding {
  return finding(call, {
    ruleId: 'INVALID_ENUM_VALUE',
    severity,
    description: `"${name}" is set to ${observed}, which is outside the documented enum.`,
    expected: `${name} in ${formatList(allowed)}`,
    observed: `${name} = ${observed}`,
    suggestion: 'Send one of the documented enum values.',
  });
}

function requestTypeMismatch(
  call: DetectedCall,
  label: string,
  expected: string,
  observed: string,
  severity: Severity,
): Finding {
  return finding(call, {
    ruleId: requestTypeRule(label),
    severity,
    description: `Request shape at ${label} does not match the OpenAPI schema.`,
    expected: `${label}: ${expected}`,
    observed: `${label}: ${observed}`,
    suggestion:
      'Align the TypeScript payload type with the documented request schema. Unknown types are left unchecked.',
  });
}

function requestTypeRule(label: string): RuleId {
  if (label.endsWith('[]')) return 'REQUEST_ARRAY_ITEM_MISMATCH';
  if (label.includes('[]') || label.split('.').length > 2) return 'NESTED_REQUEST_FIELD_MISMATCH';
  return 'REQUEST_FIELD_TYPE_MISMATCH';
}

function responseMismatch(
  call: DetectedCall,
  label: string,
  expected: string,
  observed: string,
  severity: Severity,
): Finding {
  return finding(call, {
    ruleId: 'RESPONSE_TYPE_MISMATCH',
    severity,
    description: `Response shape at ${label} does not match the OpenAPI schema.`,
    expected: `${label}: ${expected}`,
    observed: `${label}: ${observed}`,
    suggestion:
      'Align the TypeScript type with the documented response schema. Partial types are not treated as fully compatible.',
  });
}

function unresolvedFinding(call: DetectedCall, reason: string): Finding {
  return finding(call, {
    ruleId: 'UNRESOLVED_CALL',
    severity: 'warning',
    description: reason,
    expected: 'A statically resolvable URL and HTTP method',
    observed: reason,
    suggestion:
      'Use a string literal, template literal, const string, or simple pass-through wrapper so the route can be checked.',
    confidence: 'low',
  });
}

function finding(
  call: DetectedCall,
  input: {
    ruleId: RuleId;
    severity: Severity;
    description: string;
    expected: string;
    observed: string;
    suggestion: string;
    confidence?: Confidence;
  },
): Finding {
  return {
    ruleId: input.ruleId,
    severity: input.severity,
    description: input.description,
    file: call.file,
    line: call.line,
    column: call.column,
    expected: input.expected,
    observed: input.observed,
    confidence: input.confidence ?? call.confidence,
    evidence: call.evidence,
    suggestion: input.suggestion,
  };
}

function enumHas(
  values: Array<string | number | boolean | null>,
  literal: string | number | boolean | null | undefined,
): boolean {
  return values.some((value) => value === literal);
}

function formatList(values: Array<string | number | boolean | null>): string {
  return values.map((value) => String(value)).join(' | ');
}

function fieldList(body: RequestBodyInfo): string {
  return body.properties.map((property) => property.name).join(', ') || '(none)';
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (left, right) =>
      (left.file ?? '').localeCompare(right.file ?? '') ||
      (left.line ?? 0) - (right.line ?? 0) ||
      (left.column ?? 0) - (right.column ?? 0) ||
      left.ruleId.localeCompare(right.ruleId) ||
      left.description.localeCompare(right.description),
  );
}
