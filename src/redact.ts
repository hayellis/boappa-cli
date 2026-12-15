/**
 * Keys whose values are secrets or personal data the CLI never prints in tables. `--json` prints
 * raw responses, but passes them through `redactSensitive` unless `--include-sensitive` is given.
 */
export const SENSITIVE_KEYS = new Set([
  "facebookToken",
  "facebookId",
  "token",
  "password",
  "birthDate",
  "personalNumber",
  "ssn",
]);

/** A copy of `value` with every SENSITIVE_KEYS entry, at any depth, replaced by "[redacted]". */
export function redactSensitive<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redactSensitive(v)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEYS.has(k) && v !== null && v !== "" ? "[redacted]" : redactSensitive(v)]),
    ) as T;
  }
  return value;
}
