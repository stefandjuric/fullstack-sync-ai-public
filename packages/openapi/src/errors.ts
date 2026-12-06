export class OpenApiError extends Error {
  override readonly name = 'OpenApiError';

  constructor(message: string) {
    super(message);
  }
}
