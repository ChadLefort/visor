const CREDENTIALS =
  /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|npm_\w{20,}|glpat-[\w-]{20,})|((?:_authToken|_auth|_password|password|passwd|token|secret|api[_-]?key)["']?\s*[=:]\s*["']?)[^\s"',]+|(\bBearer\s+)\S+/gi;

const SECRET_NAME = /token|secret|password|passwd|api_?key|auth/i;

export const redact = (text: string, secrets: readonly string[] = []) =>
  [
    ...secrets,
    ...Object.entries(process.env).flatMap(([name, value]) =>
      SECRET_NAME.test(name) && value ? [value] : [],
    ),
  ]
    .filter((secret) => secret.length >= 8)
    .reduce((result, secret) => result.replaceAll(secret, '[redacted]'), text)
    .replace(
      CREDENTIALS,
      (_match, assignment?: string, bearer?: string) => `${assignment ?? bearer ?? ''}[redacted]`,
    );
