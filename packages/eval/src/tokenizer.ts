import { createRequire } from 'node:module';
import * as cl100kBase from 'gpt-tokenizer/encoding/cl100k_base';
import * as o200kBase from 'gpt-tokenizer/encoding/o200k_base';
import type { PayloadTokenizer, TokenizerEncoding, TokenizerMetadata } from './types.js';

const require = createRequire(import.meta.url);

function installedGptTokenizerVersion(): string {
  const pkg = require('gpt-tokenizer/package.json') as { version?: string };
  return pkg.version ?? 'unknown';
}

const TOKENIZER_VERSION = installedGptTokenizerVersion();

/**
 * Creates a local offline BPE tokenizer for measuring exact serialized JSON payloads
 * inside the evaluation harness only.
 *
 * Counts are tokenizer-specific payload measurements and must not be conflated with
 * Cursor or provider-billed end-to-end prompt token usage.
 */
export function createLocalBpeTokenizer(
  encoding: TokenizerEncoding = 'o200k_base',
): PayloadTokenizer {
  const encoder = encoding === 'cl100k_base' ? cl100kBase : o200kBase;
  const metadata: TokenizerMetadata = {
    packageName: 'gpt-tokenizer',
    packageVersion: TOKENIZER_VERSION,
    encoding,
    scope: 'serialized-payload-only',
    note: `Exact local BPE token count of the serialized JSON payload via gpt-tokenizer@${TOKENIZER_VERSION} (${encoding}). Payload tokens are distinct from Cursor or provider-billed end-to-end token usage.`,
  };
  return {
    metadata,
    countTokens(serializedPayload: string): number {
      return encoder.countTokens(serializedPayload);
    },
  };
}
