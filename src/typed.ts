import type { Codec } from "./codec.js";
import { string } from "./codec.js";
import type { CookieAttributes } from "./parse.js";
import type { CookieJar } from "./store.js";
import { getDefaultJar } from "./store.js";

export interface TypedCookieOptions<T> {
  /** Jar to use; defaults to the shared default jar. */
  jar?: CookieJar | undefined;
  /** Attributes applied to every write/delete of this cookie. */
  attributes?: CookieAttributes | undefined;
  /** Value returned by `get()` when the cookie is missing or invalid. */
  defaultValue?: T | undefined;
}

export interface TypedCookie<T> {
  readonly name: string;
  readonly codec: Codec<T>;
  readonly jar: CookieJar;
  /** Raw (decoded string) value, or `undefined`. */
  raw(): string | undefined;
  /** Decoded value, falling back to `defaultValue`. */
  get(): T | undefined;
  set(value: T, attributes?: CookieAttributes): Promise<void>;
  remove(attributes?: Pick<CookieAttributes, "path" | "domain" | "partitioned">): Promise<void>;
  /** Called with the new decoded value whenever this cookie changes. */
  subscribe(listener: (value: T | undefined) => void): () => void;
}

/** Bind a cookie name to a codec for typed reads/writes. */
export function cookie<T = string>(name: string, codec?: Codec<T>, options: TypedCookieOptions<T> = {}): TypedCookie<T> {
  const c = (codec ?? string) as Codec<T>;
  const jar = options.jar ?? getDefaultJar();
  const base = options.attributes ?? {};
  const decode = (raw: string | undefined): T | undefined => {
    const v = raw === undefined ? undefined : c.decode(raw);
    return v === undefined ? options.defaultValue : v;
  };
  return {
    name,
    codec: c,
    jar,
    raw: () => jar.get(name),
    get: () => decode(jar.get(name)),
    set: (value, attributes) => jar.set(name, c.encode(value), { ...base, ...attributes }),
    remove: (attributes) => {
      const merged: Pick<CookieAttributes, "path" | "domain" | "partitioned"> = {};
      const path = attributes?.path ?? base.path;
      const domain = attributes?.domain ?? base.domain;
      const partitioned = attributes?.partitioned ?? base.partitioned;
      if (path !== undefined) merged.path = path;
      if (domain !== undefined) merged.domain = domain;
      if (partitioned !== undefined) merged.partitioned = partitioned;
      return jar.delete(name, merged);
    },
    subscribe: (listener) =>
      jar.subscribe((change) => {
        if (change.changed.some((x) => x.name === name) || change.deleted.some((x) => x.name === name)) {
          listener(decode(jar.get(name)));
        }
      }),
  };
}
