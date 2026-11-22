const BEARER = /bearer\s+[a-z0-9._~+/-]+=*/gi;
const SECRET_TOKEN = /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]+\b/g;

export function redactText(value: string): string {
  return value.replace(BEARER, 'Bearer [redacted]').replace(SECRET_TOKEN, '[redacted]');
}

export function redactList(values: string[]): string[] {
  return values.map((value) => redactText(value));
}
