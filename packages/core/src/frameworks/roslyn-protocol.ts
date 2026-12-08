import { z } from 'zod';

export const ROSLYN_PROTOCOL_VERSION = '1.0.0-roslyn' as const;

const sourceSpanSchema = z.object({
  file: z.string(),
  line: z.number().int().positive(),
  column: z.number().int().positive(),
  endLine: z.number().int().positive().optional(),
  endColumn: z.number().int().positive().optional(),
});

export const roslynAnalyzerResponseSchema = z.object({
  protocolVersion: z.string(),
  requestId: z.string(),
  ok: z.boolean(),
  analyzerMode: z.string(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
    })
    .nullable()
    .optional(),
  capabilities: z
    .object({
      protocolVersion: z.string(),
      analyzerVersion: z.string(),
      roslynVersion: z.string(),
      features: z.array(z.string()),
      safety: z.array(z.string()),
      referenceMode: z.string().optional(),
    })
    .nullable()
    .optional(),
  filesScanned: z.array(z.string()).default([]),
  partialCoverage: z.boolean().default(false),
  referenceResolution: z.string().optional(),
  endpoints: z
    .array(
      z.object({
        id: z.string(),
        method: z.string().nullable().optional(),
        rawPath: z.string().nullable().optional(),
        canonicalPath: z.string().nullable().optional(),
        controllerName: z.string(),
        handlerName: z.string(),
        handlerSymbol: z.string().nullable().optional(),
        kind: z.string().optional(),
        span: sourceSpanSchema,
        routeParams: z.array(z.string()).default([]),
        authMetadata: z.array(z.string()).default([]),
        requestDtoName: z.string().nullable().optional(),
        requestDtoFullName: z.string().nullable().optional(),
        responseDtoName: z.string().nullable().optional(),
        responseDtoFullName: z.string().nullable().optional(),
        responseShape: z.enum(['object', 'array', 'none', 'unresolved']).nullable().optional(),
        serviceDependencies: z.array(z.string()).default([]),
        apiVersion: z.string().nullable().optional(),
        provenance: z.enum(['observed', 'inferred', 'ambiguous', 'unresolved']).default('observed'),
        confidence: z.enum(['high', 'medium', 'low']).default('high'),
        evidence: z.array(z.string()).default([]),
        unresolvedReason: z.string().nullable().optional(),
      }),
    )
    .default([]),
  dtos: z
    .array(
      z.object({
        name: z.string(),
        fullName: z.string().nullable().optional(),
        kind: z.string().optional(),
        role: z.string().optional(),
        span: sourceSpanSchema,
        fields: z
          .array(
            z.object({
              name: z.string(),
              jsonName: z.string().nullable().optional(),
              jsonNameSource: z.enum(['attribute', 'camelCase-default', 'unresolved']).nullable().optional(),
              typeText: z.string(),
              kind: z.string(),
              required: z.boolean(),
              requiredSource: z
                .enum(['attribute', 'positional-no-default', 'positional-default', 'non-nullable', 'nullable', 'unresolved'])
                .nullable()
                .optional(),
              nullable: z.boolean(),
              itemTypeText: z.string().nullable().optional(),
              itemKind: z.string().nullable().optional(),
              inherited: z.boolean().optional(),
              ignored: z.boolean().optional(),
              enumValues: z.array(z.string()).default([]),
              enumSerialization: z.enum(['string', 'numeric', 'unresolved']).nullable().optional(),
              validation: z.array(z.string()).default([]),
              bindingSource: z.string().nullable().optional(),
              span: sourceSpanSchema.nullable().optional(),
            }),
          )
          .default([]),
        fluentValidationRules: z.array(z.string()).default([]),
        provenance: z.string().optional(),
        contractKind: z.string().optional(),
      }),
    )
    .default([]),
  diRegistrations: z
    .array(
      z.object({
        lifetime: z.string(),
        serviceType: z.string(),
        implementationType: z.string(),
        span: sourceSpanSchema,
        provenance: z.string().optional(),
        ambiguous: z.boolean().optional(),
      }),
    )
    .default([]),
  serviceDependencies: z
    .array(
      z.object({
        consumer: z.string(),
        dependency: z.string(),
        kind: z.string().optional(),
        span: sourceSpanSchema,
        provenance: z.string().optional(),
      }),
    )
    .default([]),
  businessRules: z
    .array(
      z.object({
        id: z.string(),
        kind: z.string(),
        ownerSymbol: z.string(),
        summary: z.string(),
        span: sourceSpanSchema,
        provenance: z.string().optional(),
        evidence: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  authDeclarations: z
    .array(
      z.object({
        target: z.string(),
        kind: z.string(),
        roles: z.array(z.string()).default([]),
        policies: z.array(z.string()).default([]),
        span: sourceSpanSchema,
        provenance: z.string().optional(),
        securityGuarantee: z.string().optional(),
      }),
    )
    .default([]),
  efModels: z
    .array(
      z.object({
        dbContextName: z.string().nullable().optional(),
        entityName: z.string(),
        dbSetName: z.string().nullable().optional(),
        span: sourceSpanSchema,
        properties: z
          .array(
            z.object({
              name: z.string(),
              typeText: z.string(),
              isKey: z.boolean(),
              isForeignKey: z.boolean(),
              isNavigation: z.boolean(),
              span: sourceSpanSchema.nullable().optional(),
            }),
          )
          .default([]),
        operations: z.array(z.string()).default([]),
        provenance: z.string().optional(),
        schemaGuarantee: z.string().optional(),
      }),
    )
    .default([]),
  tests: z
    .array(
      z.object({
        framework: z.string(),
        className: z.string(),
        methodName: z.string(),
        span: sourceSpanSchema,
        referencedSymbols: z.array(z.string()).default([]),
        assertions: z.array(z.string()).default([]),
        /** F10.2 additive structured assertions (optional for protocol compatibility). */
        structuredAssertions: z
          .array(
            z.object({
              api: z.string(),
              category: z.string(),
              polarity: z.string(),
              actual: z.string().nullable().optional(),
              expected: z.string().nullable().optional(),
              expectedException: z.string().nullable().optional(),
              span: sourceSpanSchema.nullable().optional(),
              unresolvedReason: z.string().nullable().optional(),
              text: z.string(),
            }),
          )
          .default([]),
        isParameterized: z.boolean().optional(),
        parameterSource: z.string().nullable().optional(),
        inlineDataCount: z.number().int().nonnegative().nullable().optional(),
        isSkipped: z.boolean().optional(),
        attributeRecognition: z.string().optional(),
        lifecycleNotes: z.array(z.string()).default([]),
        mockInteractions: z.array(z.string()).default([]),
        provenance: z.string().optional(),
      }),
    )
    .default([]),
  chunks: z
    .array(
      z.object({
        id: z.string(),
        kind: z.string(),
        symbol: z.string().nullable().optional(),
        span: sourceSpanSchema,
        content: z.string(),
        contentHash: z.string(),
        fileHash: z.string(),
        truncated: z.boolean().optional(),
        untrustedSourceData: z.boolean().optional(),
        parentChunkId: z.string().nullable().optional(),
      }),
    )
    .default([]),
  diagnostics: z
    .array(
      z.object({
        severity: z.enum(['info', 'warning', 'error']),
        code: z.string(),
        message: z.string(),
        span: sourceSpanSchema.nullable().optional(),
        provenance: z.string().optional(),
      }),
    )
    .default([]),
  omissions: z
    .array(
      z.object({
        code: z.string(),
        message: z.string(),
        span: sourceSpanSchema.nullable().optional(),
      }),
    )
    .default([]),
  analysisDurationMs: z.number().optional(),
});

export type RoslynAnalyzerResponse = z.infer<typeof roslynAnalyzerResponseSchema>;

export interface RoslynAnalyzerRequest {
  readonly protocolVersion: typeof ROSLYN_PROTOCOL_VERSION;
  readonly requestId: string;
  readonly command: 'analyze' | 'capabilities' | 'ping';
  readonly projectRoot?: string;
  readonly backendRoot?: string;
  readonly features?: readonly string[];
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly maxFiles?: number;
  readonly maxFileBytes?: number;
}
