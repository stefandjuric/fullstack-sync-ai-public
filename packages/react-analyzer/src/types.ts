export const HTTP_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
  'TRACE',
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export type Confidence = 'high' | 'medium' | 'low';

export interface QueryArgument {
  name: string;
  valueKind: 'literal' | 'non-literal';
  literal?: string;
}

export interface RequestProperty {
  name: string;
  valueKind: 'literal' | 'non-literal';
  literal?: string | number | boolean | null;
}

export interface RequestBodyInfo {
  presence: 'absent' | 'present' | 'unknown';
  closed: boolean;
  properties: RequestProperty[];
  /** Type-level shape of the payload. Unknown means the type was not evidence. */
  shape?: InferredTypeShape | null;
}

export type InferredTypeKind =
  'string' | 'number' | 'boolean' | 'null' | 'unknown' | 'object' | 'array' | 'union' | 'literal';

export interface InferredTypeShape {
  kind: InferredTypeKind;
  nullable?: boolean;
  literal?: string | number | boolean | null;
  literals?: Array<string | number | boolean | null>;
  properties?: Array<{ name: string; optional: boolean; shape: InferredTypeShape }>;
  items?: InferredTypeShape;
}

export interface ResponseTypeInfo {
  text: string;
  shape: InferredTypeShape;
}

export type CallClient = 'fetch' | 'axios' | 'axios-instance' | 'wrapper';

export interface DetectedCall {
  method: HttpMethod | null;
  /** Finite methods. Empty when the method cannot be proven. One entry for a single method. */
  methods?: HttpMethod[];
  path: string | null;
  /** Finite route alternatives. Empty when the route cannot be proven. */
  paths?: string[];
  query: QueryArgument[];
  requestBody: RequestBodyInfo;
  responseType: ResponseTypeInfo | null;
  unresolved: boolean;
  unresolvedReason: string | null;
  file: string;
  line: number;
  column: number;
  client: CallClient;
  confidence: Confidence;
  evidence: string[];
}

export interface AnalysisResult {
  filesScanned: string[];
  calls: DetectedCall[];
}

export interface AnalyzeOptions {
  projectRoot: string;
  frontendRoot: string;
  tsconfigPath?: string;
  include?: string[];
  exclude?: string[];
}
