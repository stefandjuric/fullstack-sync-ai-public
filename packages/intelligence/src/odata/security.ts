import type { ProviderDiagnostic } from '../types.js';

export interface XmlSecurityScanResult {
  readonly ok: boolean;
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly elementCount: number;
  readonly maxDepth: number;
  readonly attributeCount: number;
}

/**
 * Fail-closed pre-parse security scan for untrusted OData metadata XML.
 * Does not rely on a single case-sensitive substring; checks multiple patterns
 * and structural budgets before invoking the XML parser.
 */
export function scanXmlSecurity(
  xml: string,
  limits: {
    readonly maxXmlDepth: number;
    readonly maxElementCount: number;
    readonly maxAttributeCount: number;
    readonly maxAttributeBytes: number;
    readonly maxTextBytes: number;
  },
): XmlSecurityScanResult {
  const diagnostics: ProviderDiagnostic[] = [];
  const lower = xml.toLowerCase();

  const reject = (code: string, message: string): XmlSecurityScanResult => ({
    ok: false,
    diagnostics: [
      ...diagnostics,
      { code, severity: 'error', message, stage: 'validate' },
    ],
    elementCount: 0,
    maxDepth: 0,
    attributeCount: 0,
  });

  // DOCTYPE / DTD (any casing, with optional whitespace)
  if (/<!doctype\b/i.test(xml) || /<!DOCTYPE\b/.test(xml)) {
    return reject('ODATA_XML_DOCTYPE_REJECTED', 'DOCTYPE declarations are rejected.');
  }
  if (/<!entity\b/i.test(xml) || /%?\s*entity\s+[a-z0-9_.-]+\s+(system|public)\b/i.test(xml)) {
    return reject('ODATA_XML_ENTITY_REJECTED', 'DTD entity declarations are rejected.');
  }
  if (/\bsystem\s*(['"])[^'"]+\1/i.test(xml) && /<!/.test(xml)) {
    return reject('ODATA_XML_EXTERNAL_SYSTEM_REJECTED', 'External SYSTEM identifiers are rejected.');
  }
  if (/\bpublic\s*(['"])[^'"]+\1/i.test(xml) && /<!/.test(xml)) {
    return reject('ODATA_XML_EXTERNAL_PUBLIC_REJECTED', 'External PUBLIC identifiers are rejected.');
  }
  // XInclude
  if (
    /xi:include\b/i.test(xml) ||
    /\{http:\/\/www\.w3\.org\/2001\/XInclude\}/i.test(xml) ||
    lower.includes('xinclude')
  ) {
    return reject('ODATA_XML_XINCLUDE_REJECTED', 'XInclude processing is rejected.');
  }
  // Remote schemes in obvious reference attributes / entity payloads
  if (/\b(https?|ftp|ftps):\/\//i.test(xml) && /(!entity|schemaLocation|xlink:href|xi:include)/i.test(xml)) {
    return reject('ODATA_XML_REMOTE_REF_REJECTED', 'Remote metadata/schema references are rejected.');
  }
  // Custom entity references beyond predefined XML entities (pre-check; parser also disables expansion)
  const entityRefs = xml.match(/&(?!(?:lt|gt|amp|apos|quot|#(?:x[\da-f]+|\d+));)[a-zA-Z_][\w.-]*;/g);
  if (entityRefs && entityRefs.length > 0) {
    return reject(
      'ODATA_XML_CUSTOM_ENTITY_REF_REJECTED',
      `Custom entity references are rejected (${entityRefs.slice(0, 3).join(', ')}).`,
    );
  }

  // Structural budgets via lightweight tag walk (not a full XML parser)
  let depth = 0;
  let maxDepth = 0;
  let elementCount = 0;
  let attributeCount = 0;
  const tagRe = /<(\/?)\s*([A-Za-z_:][\w:.-]*)([^>]*?)(\/?)\s*>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(xml)) !== null) {
    const closing = match[1] === '/';
    const selfClosing = match[4] === '/' || match[0].endsWith('/>');
    const attrs = match[3] ?? '';
    if (!closing) {
      elementCount += 1;
      if (elementCount > limits.maxElementCount) {
        return reject(
          'ODATA_XML_ELEMENT_BUDGET',
          `Element count exceeds maxElementCount ${limits.maxElementCount}`,
        );
      }
      depth += 1;
      maxDepth = Math.max(maxDepth, depth);
      if (maxDepth > limits.maxXmlDepth) {
        return reject(
          'ODATA_XML_DEPTH_BUDGET',
          `XML depth exceeds maxXmlDepth ${limits.maxXmlDepth}`,
        );
      }
      const attrMatches = attrs.match(/[A-Za-z_:][\w:.-]*\s*=\s*(["'])[\s\S]*?\1/g) ?? [];
      attributeCount += attrMatches.length;
      if (attrMatches.length > limits.maxAttributeCount) {
        return reject(
          'ODATA_XML_ATTRIBUTE_BUDGET',
          `Attribute count on element exceeds maxAttributeCount ${limits.maxAttributeCount}`,
        );
      }
      for (const a of attrMatches) {
        if (a.length > limits.maxAttributeBytes) {
          return reject(
            'ODATA_XML_ATTRIBUTE_SIZE',
            `Attribute exceeds maxAttributeBytes ${limits.maxAttributeBytes}`,
          );
        }
      }
      if (selfClosing) depth -= 1;
    } else {
      depth = Math.max(0, depth - 1);
    }
  }

  // Rough text node size check between tags
  const textChunks = xml.split(/<[^>]+>/);
  for (const chunk of textChunks) {
    if (chunk.length > limits.maxTextBytes) {
      return reject(
        'ODATA_XML_TEXT_BUDGET',
        `Text node exceeds maxTextBytes ${limits.maxTextBytes}`,
      );
    }
  }

  return {
    ok: true,
    diagnostics,
    elementCount,
    maxDepth,
    attributeCount,
  };
}
