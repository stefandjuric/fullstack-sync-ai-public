import path from 'node:path';
import { callAllowlistedSearchDocs, discoverAllowlistedTools } from './call.js';
import { fingerprint } from './fingerprint.js';
import { dedupeDocChunks, dedupeProjections } from './dedupe.js';
import {
  parseAuthenticSearchDocsText,
  projectSapDocChunks,
  scrubSecretSentinels,
} from './normalize-sap-docs.js';
import { persistSapCapDocsImportSnapshot } from './persist.js';
import {
  assertModeAllowsAcquisition,
  assertProjectIsolation,
  ExternalMcpPolicyError,
} from './policy.js';
import { sapCapDocsPin } from './registry.js';
import { connectStdioExternalMcpProvider } from './stdio-client.js';
import type {
  ExternalEvidenceProjection,
  SapCapDocsAcquireRequest,
  SapCapDocsAcquireResult,
  SapCapDocsImportSnapshot,
  SapCapDocsQueryRecord,
} from './types.js';
import {
  EXTERNAL_CLAIM_CLASS,
  EXTERNAL_MCP_SCHEMA_VERSION,
  SAP_CAP_DOCS_ARTIFACT_ID,
  SAP_CAP_DOCS_PROVIDER_ID,
  SAP_CAP_DOCS_PROVIDER_VERSION,
} from './types.js';
import { ExternalMcpValidationError } from './validate.js';

/**
 * Explicitly authorized SNAPSHOT acquisition of official SAP CAP documentation.
 * Does not run during ordinary get_task_context. Never invokes search_model.
 */
export async function acquireSapCapDocsSnapshot(
  request: SapCapDocsAcquireRequest,
): Promise<SapCapDocsAcquireResult> {
  const pin = sapCapDocsPin();
  const diagnostics: string[] = [];

  try {
    assertModeAllowsAcquisition(request.authz.mode);
    const projectRoot = path.resolve(request.authz.projectRoot);
    assertProjectIsolation({ ...request.authz, projectRoot }, projectRoot);
    const authz = { ...request.authz, projectRoot };

    if (!authz.providerIds.includes(SAP_CAP_DOCS_PROVIDER_ID)) {
      throw new ExternalMcpPolicyError(
        `Provider not authorized: ${SAP_CAP_DOCS_PROVIDER_ID}`,
        'UNAUTHORIZED_PROVIDER',
      );
    }
    if (!authz.toolNames.includes('search_docs')) {
      throw new ExternalMcpPolicyError(
        'Tool not authorized by caller: search_docs',
        'UNAUTHORIZED_TOOL',
      );
    }
    if (request.queries.length === 0) {
      throw new ExternalMcpValidationError('At least one query required', 'INPUT_SCHEMA');
    }
    if (request.queries.length > 32) {
      throw new ExternalMcpValidationError('Too many acquisition queries', 'INPUT_SCHEMA');
    }

    const factory =
      request.clientFactory ??
      ((launch) => connectStdioExternalMcpProvider({ pin, launch }));

    const client = await factory(request.launch);
    try {
      const version = client.getServerVersion() ?? { name: 'unknown', version: 'unknown' };
      const tools = await discoverAllowlistedTools(client, pin);
      if (!tools.some((t) => t.name === 'search_docs')) {
        throw new ExternalMcpValidationError(
          'search_docs missing from provider tool list',
          'RESULT_SCHEMA',
        );
      }
      diagnostics.push(
        `Discovered tools: ${(await client.listTools()).tools.map((t) => t.name).join(',')}`,
      );
      diagnostics.push('search_model not invoked (denied by allowlist)');

      const acquisitionTimestamp = new Date().toISOString();
      const queryRecords: SapCapDocsQueryRecord[] = [];
      const projections: ExternalEvidenceProjection[] = [];

      for (const q of request.queries) {
        const maxResults = q.maxResults ?? 3;
        const call = await callAllowlistedSearchDocs({
          client,
          pin,
          authz,
          args: { query: q.query, maxResults },
          signal: request.signal,
        });
        if (call.isError) {
          throw new ExternalMcpValidationError(
            `search_docs isError for query ${q.queryId}`,
            'SEMANTIC_FAILURE',
          );
        }
        const scrubbed = scrubSecretSentinels(call.text);
        const chunks = dedupeDocChunks(
          parseAuthenticSearchDocsText(scrubbed).map((c) => ({
            ...c,
            excerpt: scrubSecretSentinels(c.excerpt),
            title: scrubSecretSentinels(c.title),
          })),
        );
        const queryDiagnostics: string[] = [];
        queryRecords.push({
          queryId: q.queryId,
          query: q.query,
          maxResults,
          latencyMs: call.latencyMs,
          chunks,
          diagnostics: queryDiagnostics,
        });
        projections.push(
          ...projectSapDocChunks({
            providerId: SAP_CAP_DOCS_PROVIDER_ID,
            providerVersion: SAP_CAP_DOCS_PROVIDER_VERSION,
            projectId: authz.projectId,
            acquisitionTimestamp,
            queryId: q.queryId,
            queryText: q.query,
            chunks,
          }),
        );
      }

      const dedupedProjections = dedupeProjections(projections);
      if (dedupedProjections.length < projections.length) {
        diagnostics.push(
          `Deduplicated ${projections.length - dedupedProjections.length} duplicate projections`,
        );
      }
      diagnostics.push(
        'Capire documentation corpus revision/applicability is unknown; acquisitionTimestamp is not source revision',
      );

      const snapshot: SapCapDocsImportSnapshot = {
        schemaVersion: EXTERNAL_MCP_SCHEMA_VERSION,
        artifactId: SAP_CAP_DOCS_ARTIFACT_ID,
        providerId: SAP_CAP_DOCS_PROVIDER_ID,
        providerVersion: SAP_CAP_DOCS_PROVIDER_VERSION,
        projectId: authz.projectId,
        cacheKey: fingerprint({
          queries: request.queries,
          serverName: version.name,
          serverVersion: version.version,
          acquisitionTimestamp,
          projectId: authz.projectId,
        }),
        acquisitionTimestamp,
        // Snapshot freshness = persisted acquisition artifact currency.
        // Capire corpus revision/applicability is unknown and must not be fabricated.
        freshness: 'current',
        claimClass: EXTERNAL_CLAIM_CLASS,
        untrustedSourceData: true,
        technicalReferenceOnly: true,
        notARequirement: true,
        serverName: version.name ?? 'unknown',
        serverVersion: version.version ?? 'unknown',
        providerPackage: request.providerPackage ?? '@cap-js/mcp-server@0.1.0',
        onnxOverride: request.onnxOverride,
        queries: queryRecords,
        projections: dedupedProjections,
        diagnostics,
      };

      const persistedPath = persistSapCapDocsImportSnapshot(projectRoot, snapshot);

      return {
        ok: true,
        snapshot,
        persistedPath,
        diagnostics,
      };
    } finally {
      await client.close();
    }
  } catch (error) {
    const code =
      error instanceof ExternalMcpPolicyError || error instanceof ExternalMcpValidationError
        ? error.code
        : 'ACQUIRE_FAILED';
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      diagnostics: [...diagnostics, scrubSecretSentinels(message)],
      errorCode: code,
      errorMessage: scrubSecretSentinels(message),
    };
  }
}
