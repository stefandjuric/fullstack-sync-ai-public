import { XMLParser } from 'fast-xml-parser';
import type { ProviderDiagnostic } from '../types.js';
import { scanXmlSecurity } from './security.js';
import type { ODataImportLimits, ODataMetadataVersion } from './types.js';

export interface ParsedEdmxDocument {
  readonly root: Record<string, unknown>;
  readonly metadataVersion: ODataMetadataVersion | 'unsupported' | 'unknown';
  readonly diagnostics: readonly ProviderDiagnostic[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function findEdmxRoot(parsed: unknown): Record<string, unknown> | null {
  const root = asRecord(parsed);
  if (!root) return null;
  if (root['edmx:Edmx']) return asRecord(root['edmx:Edmx']);
  if (root.Edmx) return asRecord(root.Edmx);
  // Some exports may strip prefixes depending on options; we keep prefixes enabled.
  for (const [key, value] of Object.entries(root)) {
    if (/(:|^)Edmx$/i.test(key)) {
      const rec = asRecord(value);
      if (rec) return rec;
    }
  }
  return null;
}

function classifyVersion(raw: unknown): ODataMetadataVersion | 'unsupported' | 'unknown' {
  if (typeof raw !== 'string') return 'unknown';
  const v = raw.trim();
  if (v === '4.0') return '4.0';
  if (v === '4.01') return '4.01';
  if (v.startsWith('4.')) return 'unsupported';
  if (v === '1.0' || v.startsWith('2.') || v.startsWith('3.')) return 'unsupported';
  return 'unknown';
}

/**
 * Securely parse local OData V4 CSDL XML / EDMX.
 * Pre-scan rejects DOCTYPE/DTD/XXE/XInclude; parser disables entity expansion.
 */
export function parseODataXml(
  xml: string,
  limits: ODataImportLimits,
): ParsedEdmxDocument {
  const diagnostics: ProviderDiagnostic[] = [];
  const scan = scanXmlSecurity(xml, limits);
  if (!scan.ok) {
    return {
      root: {},
      metadataVersion: 'unknown',
      diagnostics: scan.diagnostics,
    };
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: false,
    processEntities: false,
    trimValues: true,
    // Never fetch remote DTDs / schemas
    // (fast-xml-parser does not resolve external entities; we still fail-closed above)
  });

  let parsed: unknown;
  try {
    parsed = parser.parse(xml);
  } catch (error) {
    diagnostics.push({
      code: 'ODATA_XML_PARSE_FAILED',
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
      stage: 'validate',
    });
    return { root: {}, metadataVersion: 'unknown', diagnostics };
  }

  const edmx = findEdmxRoot(parsed);
  if (!edmx) {
    diagnostics.push({
      code: 'ODATA_EDMX_ROOT_MISSING',
      severity: 'error',
      message: 'EDMX root element missing or unrecognized.',
      stage: 'validate',
    });
    return { root: {}, metadataVersion: 'unknown', diagnostics };
  }

  const version = classifyVersion(edmx['@_Version'] ?? edmx['@_version']);
  if (version === 'unsupported') {
    diagnostics.push({
      code: 'ODATA_VERSION_UNSUPPORTED',
      severity: 'error',
      message: `Unsupported OData metadata Version="${String(edmx['@_Version'] ?? '')}". Only V4.0/V4.01 are accepted.`,
      stage: 'validate',
    });
  } else if (version === 'unknown') {
    diagnostics.push({
      code: 'ODATA_VERSION_UNKNOWN',
      severity: 'warning',
      message: 'EDMX Version attribute missing or unrecognized.',
      stage: 'validate',
    });
  } else if (version === '4.01') {
    diagnostics.push({
      code: 'ODATA_VERSION_4_01',
      severity: 'info',
      message: 'OData 4.01 metadata accepted with V4 subset normalization.',
      stage: 'validate',
    });
  }

  return { root: edmx, metadataVersion: version, diagnostics };
}
