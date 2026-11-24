export class TaskContextError extends Error {
  override readonly name = 'TaskContextError';

  constructor(message: string) {
    super(message);
  }
}
