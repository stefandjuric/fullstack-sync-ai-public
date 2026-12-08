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

export type SchemaKind =
  'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null' | 'unknown';

export interface ContractSchema {
  kind: SchemaKind;
  nullable: boolean;
  /**
   * Set when the schema lists more than one non-null type, such as `["integer", "string"]`.
   * `kind` stays `unknown` so a single kind is not invented. A value is compatible when it
   * matches any entry.
   */
  kinds?: SchemaKind[];
  enum?: Array<string | number | boolean | null>;
  required?: string[];
  properties?: Record<string, ContractSchema>;
  /**
   * True unless the document explicitly sets `additionalProperties` to false.
   * A schema object for additionalProperties is treated as allowed and is not
   * deeply checked in this version.
   */
  additionalProperties?: boolean;
  items?: ContractSchema;
  refName?: string;
  format?: string;
  circular?: boolean;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
}

export interface ContractParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required: boolean;
  schema: ContractSchema;
}

export interface ContractRequestBody {
  required: boolean;
  contentType: string | null;
  schema: ContractSchema | null;
}

export interface ContractResponse {
  status: string;
  contentType: string | null;
  schema: ContractSchema | null;
}

export interface ContractOperation {
  method: HttpMethod;
  path: string;
  operationId: string | null;
  parameters: ContractParameter[];
  requestBody: ContractRequestBody | null;
  responses: ContractResponse[];
}

export interface ApiContract {
  openapi: string;
  operations: ContractOperation[];
  schemas: Record<string, ContractSchema>;
}
