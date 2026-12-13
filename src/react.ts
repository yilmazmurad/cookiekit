import { useCallback, useRef, useSyncExternalStore } from "react";
import type { Codec } from "./codec.js";
import { string } from "./codec.js";
import type { CookieAttributes } from "./parse.js";
import type { CookieJar } from "./store.js";
import { getDefaultJar } from "./store.js";

export interface UseCookieOptions<T> {
  /** Jar to use; defaults to the shared default jar. */
  jar?: CookieJar | undefined;
  /** Returned when the cookie is missing or fails to decode. */
  defaultValue?: T | undefined;
  /** Attributes applied to every write/delete from this hook. */
  attributes?: CookieAttributes | undefined;
}

export type CookieSetter<T> = (value: T | ((prev: T | undefined) => T), attributes?: CookieAttributes) => Promise<void>;
export type CookieRemover = (attributes?: Pick<CookieAttributes, "path" | "domain" | "partitioned">) => Promise<void>;


function useJarSubscribe(jar: CookieJar) {
  return useCallback((onChange: () => void) => jar.subscribe(onChange), [jar]);
}

/**
 * Read and write one cookie through a codec.
 * Returns `[value, set, remove]`. Re-renders only when this cookie changes.
 */
export function useCookie<T = string>(
  name: string,
  codec?: Codec<T>,
  options: UseCookieOptions<T> = {},
): [T | undefined, CookieSetter<T>, CookieRemover] {
  const jar = options.jar ?? getDefaultJar();
  const c = (codec ?? string) as Codec<T>;
  const subscribe = useJarSubscribe(jar);
  const raw = useSyncExternalStore(
    subscribe,
    () => jar.get(name),
    () => jar.get(name),
  );
  const { defaultValue, attributes } = options;
  // Decode only when the raw string changes, so inline codecs such as
  // `json<T>()` still yield a referentially stable value between renders.
  const cache = useRef<{ raw: string | undefined; decoded: T | undefined } | null>(null);
  if (cache.current === null || cache.current.raw !== raw) {
    cache.current = { raw, decoded: raw === undefined ? undefined : c.decode(raw) };
  }
  const decoded = cache.current.decoded;
  const value = decoded === undefined ? defaultValue : decoded;

  const latest = useRef({ codec: c, defaultValue, attributes });
  latest.current = { codec: c, defaultValue, attributes };

  const set = useCallback<CookieSetter<T>>(
    (next, extra) => {
      const { codec: cc, defaultValue: dv, attributes: base } = latest.current;
      let resolved: T;
      if (typeof next === "function") {
        const r = jar.get(name);
        const decoded = r === undefined ? undefined : cc.decode(r);
        resolved = (next as (prev: T | undefined) => T)(decoded === undefined ? dv : decoded);
      } else {
        resolved = next;
      }
      return jar.set(name, cc.encode(resolved), { ...base, ...extra });
    },
    [jar, name],
  );
  const remove = useCallback<CookieRemover>(
    (extra) => {
      const base = latest.current.attributes ?? {};
      const merged: Pick<CookieAttributes, "path" | "domain" | "partitioned"> = {};
      const path = extra?.path ?? base.path;
      const domain = extra?.domain ?? base.domain;
      const partitioned = extra?.partitioned ?? base.partitioned;
      if (path !== undefined) merged.path = path;
      if (domain !== undefined) merged.domain = domain;
      if (partitioned !== undefined) merged.partitioned = partitioned;
      return jar.delete(name, merged);
    },
    [jar, name],
  );
  return [value, set, remove];
}

/** All visible cookies as a stable, frozen record. */
export function useCookies(jar?: CookieJar): Readonly<Record<string, string>> {
  const j = jar ?? getDefaultJar();
  const subscribe = useJarSubscribe(j);
  return useSyncExternalStore(subscribe, j.getAll, j.getAll);
}

/** Whether a cookie is present. */
export function useHasCookie(name: string, jar?: CookieJar): boolean {
  const j = jar ?? getDefaultJar();
  const subscribe = useJarSubscribe(j);
  return useSyncExternalStore(
    subscribe,
    () => j.has(name),
    () => j.has(name),
  );
}

