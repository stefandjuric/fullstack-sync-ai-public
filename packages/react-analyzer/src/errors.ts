export class AnalyzerError extends Error {
  override readonly name = 'AnalyzerError';

  constructor(message: string) {
    super(message);
  }
}
