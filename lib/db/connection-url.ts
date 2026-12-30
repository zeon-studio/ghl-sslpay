/**
 * Asks for the certificate check by name. `pg` already treats these weaker modes
 * as `verify-full`, but warns on every cold start, and its next major version
 * will stop checking the certificate for them.
 */
export function withVerifiedSsl(connectionString: string): string {
  if (/[?&]uselibpqcompat=true(?:&|$)/.test(connectionString)) {
    return connectionString;
  }
  return connectionString.replace(
    /([?&]sslmode=)(?:prefer|require|verify-ca)(?=&|$)/,
    "$1verify-full",
  );
}
