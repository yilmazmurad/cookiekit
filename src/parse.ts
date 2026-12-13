/** Attributes accepted when writing a cookie. */
export interface CookieAttributes {
  /** Absolute expiry as a `Date` or epoch milliseconds. */
  expires?: Date | number;
  /** Lifetime in seconds (takes precedence over `expires`). */
  maxAge?: number;
  path?: string;
  domain?: string;
  sameSite?: "strict" | "lax" | "none";
  secure?: boolean;
  partitioned?: boolean;
}

// RFC 6265 / RFC 2616 token: any CHAR except CTLs or separators.
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// cookie-octet: %x21 / %x23-2B / %x2D-3A / %x3C-5B / %x5D-7E
const COOKIE_OCTETS = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;
const ATTR_VALUE = /^[\x20-\x3A\x3C-\x7E]*$/;

/** Returns true when `name` is a valid RFC 6265 cookie name. */
export function isValidCookieName(name: string): boolean {
  return TOKEN.test(name);
}

/** Percent-decode without throwing on malformed sequences. */
export function safeDecode(value: string): string {
  if (!value.includes("%")) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Encode an arbitrary string into RFC 6265 cookie-octets. */
export function encodeCookieValue(value: string): string {
  return encodeURIComponent(value);
}

/**
 * Parse a `Cookie` header / `document.cookie` string into a plain object.
 * The first occurrence of a name wins (matching browser precedence for the
 * most specific path). Values are percent-decoded unless `decode` is false.
 */
export function parseCookies(input: string | null | undefined, options: { decode?: boolean } = {}): Record<string, string> {
  const decode = options.decode ?? true;
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  if (!input) return out;
  for (const part of input.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (!name || name in out) continue;
    let value = part.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    out[name] = decode ? safeDecode(value) : value;
  }
  return out;
}

/**
 * Serialize a `Set-Cookie` / `document.cookie` assignment string.
 * Throws `TypeError` on invalid names, values or attributes.
 */
export function serializeCookie(
  name: string,
  value: string,
  attributes: CookieAttributes = {},
  options: { encode?: boolean } = {},
): string {
  if (!isValidCookieName(name)) throw new TypeError(`Invalid cookie name: ${JSON.stringify(name)}`);
  const encoded = (options.encode ?? true) ? encodeCookieValue(value) : value;
  if (!COOKIE_OCTETS.test(encoded)) throw new TypeError(`Invalid cookie value for ${name}`);
  let str = `${name}=${encoded}`;
  const { maxAge, expires, domain, path, sameSite, secure, partitioned } = attributes;
  if (maxAge !== undefined) {
    if (!Number.isFinite(maxAge)) throw new TypeError("maxAge must be a finite number");
    str += `; Max-Age=${Math.floor(maxAge)}`;
  }
  if (expires !== undefined) {
    const date = typeof expires === "number" ? new Date(expires) : expires;
    if (Number.isNaN(date.getTime())) throw new TypeError("expires must be a valid date");
    str += `; Expires=${date.toUTCString()}`;
  }
  if (domain !== undefined) {
    if (!domain || !ATTR_VALUE.test(domain)) throw new TypeError("Invalid cookie domain");
    str += `; Domain=${domain}`;
  }
  if (path !== undefined) {
    if (!ATTR_VALUE.test(path)) throw new TypeError("Invalid cookie path");
    str += `; Path=${path}`;
  }
  if (sameSite !== undefined) {
    str += `; SameSite=${sameSite.charAt(0).toUpperCase()}${sameSite.slice(1)}`;
  }
  if (secure || sameSite === "none" || partitioned) str += "; Secure";
  if (partitioned) str += "; Partitioned";
  return str;
}
