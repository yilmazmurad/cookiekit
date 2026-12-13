import type { CookieAttributes } from "./parse.js";
import { encodeCookieValue, isValidCookieName, parseCookies, safeDecode, serializeCookie } from "./parse.js";

/** Minimal structural type of `window.cookieStore` used by cookiekit. */
export interface CookieStoreLike {
  getAll(): Promise<{ name?: string; value?: string }[]>;
  set(init: {
    name: string;
    value: string;
    expires?: number | null;
    domain?: string | null;
    path?: string;
    sameSite?: "strict" | "lax" | "none";
    partitioned?: boolean;
  }): Promise<void>;
  delete(options: { name: string; domain?: string | null; path?: string; partitioned?: boolean }): Promise<void>;
  addEventListener(type: "change", listener: (event: Event) => void): void;
  removeEventListener(type: "change", listener: (event: Event) => void): void;
}

/** Minimal structural type of `document` (only `.cookie` is used). */
export interface CookieDocumentLike {
  cookie: string;
}

/** A batch of cookie changes, mirroring `CookieChangeEvent`. */
export interface CookieChange {
  changed: { name: string; value: string }[];
  deleted: { name: string }[];
}

export type CookieListener = (change: CookieChange) => void;

export type Backend = "cookieStore" | "document" | "memory";

export interface CookieStoreOptions {
  /**
   * Native store to use. Defaults to `globalThis.cookieStore`.
   * Pass `null` to force the `document.cookie` fallback.
   */
  cookieStore?: CookieStoreLike | null;
  /** Document to use. Defaults to `globalThis.document`. Pass `null` to disable. */
  document?: CookieDocumentLike | null;
  /**
   * Cookie header used as the snapshot when there is neither a document nor a
   * native store (SSR) — e.g. `request.headers.get("cookie")`.
   */
  initial?: string | null;
  /**
   * Poll interval (ms) used to notice external `document.cookie` changes when
   * the native store is unavailable. `0` disables polling. Default `1000`.
   */
  pollInterval?: number;
  /** Default attributes merged into every write (e.g. `{ path: "/" }`). */
  defaults?: CookieAttributes;
  /** Percent-encode values on write and decode on read. Default `true`. */
  encode?: boolean;
}

export interface CookieJar {
  /** Which backend is in use. */
  readonly backend: Backend;
  /** Synchronous read of a single cookie (decoded). */
  get(name: string): string | undefined;
  /** Synchronous, referentially stable snapshot of all visible cookies. */
  getAll(): Readonly<Record<string, string>>;
  has(name: string): boolean;
  set(name: string, value: string, attributes?: CookieAttributes): Promise<void>;
  delete(name: string, attributes?: Pick<CookieAttributes, "path" | "domain" | "partitioned">): Promise<void>;
  /** Re-read cookies from the backend and emit changes. */
  refresh(): Promise<void>;
  /** Subscribe to change batches. Returns an unsubscribe function. */
  subscribe(listener: CookieListener): () => void;
  /** Stop polling / native listeners and drop all subscribers. */
  destroy(): void;
}

const EMPTY: Readonly<Record<string, string>> = Object.freeze(Object.create(null) as Record<string, string>);

function diff(prev: Readonly<Record<string, string>>, next: Readonly<Record<string, string>>): CookieChange {
  const changed: CookieChange["changed"] = [];
  const deleted: CookieChange["deleted"] = [];
  for (const name of Object.keys(next)) {
    const value = next[name];
    if (value !== undefined && prev[name] !== value) changed.push({ name, value });
  }
  for (const name of Object.keys(prev)) {
    if (!(name in next)) deleted.push({ name });
  }
  return { changed, deleted };
}

function sameKeysAndValues(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  const ak = Object.keys(a);
  if (ak.length !== Object.keys(b).length) return false;
  return ak.every((k) => k in b && a[k] === b[k]);
}

function freeze(record: Record<string, string>): Readonly<Record<string, string>> {
  return Object.freeze(record);
}

/**
 * Create a cookie jar backed by the Cookie Store API when available, falling
 * back to `document.cookie` (with same-tab change emulation and optional
 * polling), or to an in-memory snapshot during SSR.
 */
export function createCookieJar(options: CookieStoreOptions = {}): CookieJar {
  const g = globalThis as { cookieStore?: CookieStoreLike; document?: CookieDocumentLike };
  const native = options.cookieStore === undefined ? (g.cookieStore ?? null) : options.cookieStore;
  const doc = options.document === undefined ? (g.document ?? null) : options.document;
  const encode = options.encode ?? true;
  const pollInterval = options.pollInterval ?? 1000;
  const defaults = options.defaults ?? {};
  const backend: Backend = native ? "cookieStore" : doc ? "document" : "memory";
  const decodeValue = (v: string) => (encode ? safeDecode(v) : v);

  let snapshot: Readonly<Record<string, string>> = EMPTY;
  const listeners = new Set<CookieListener>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let destroyed = false;

  const readDocument = (d: CookieDocumentLike): Readonly<Record<string, string>> =>
    freeze(parseCookies(d.cookie, { decode: encode }));

  const commit = (next: Readonly<Record<string, string>>) => {
    if (sameKeysAndValues(snapshot, next)) return;
    const change = diff(snapshot, next);
    snapshot = next;
    for (const l of [...listeners]) l(change);
  };

  const readNative = async (n: CookieStoreLike): Promise<Readonly<Record<string, string>>> => {
    const list = await n.getAll();
    const out = Object.create(null) as Record<string, string>;
    for (const c of list) {
      if (c.name !== undefined && !(c.name in out)) out[c.name] = decodeValue(c.value ?? "");
    }
    return freeze(out);
  };

  const syncRefresh = () => {
    if (doc) commit(readDocument(doc));
  };

  // Initial snapshot.
  if (doc) snapshot = readDocument(doc);
  else if (!native && options.initial) snapshot = freeze(parseCookies(options.initial, { decode: encode }));

  const refresh = async () => {
    if (destroyed) return;
    if (doc) syncRefresh();
    else if (native) commit(await readNative(native));
  };

  const onNativeChange = () => {
    void refresh();
  };

  const start = () => {
    if (native) {
      native.addEventListener("change", onNativeChange);
      if (!doc) void refresh();
    } else if (doc && pollInterval > 0) {
      timer = setInterval(syncRefresh, pollInterval);
    }
  };

  const stop = () => {
    if (native) native.removeEventListener("change", onNativeChange);
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  const assertName = (name: string) => {
    if (!isValidCookieName(name)) throw new TypeError(`Invalid cookie name: ${JSON.stringify(name)}`);
  };

  const memoryWrite = (name: string, value: string | undefined) => {
    const next = Object.create(null) as Record<string, string>;
    for (const [k, v] of Object.entries(snapshot)) if (k !== name) next[k] = v;
    if (value !== undefined) next[name] = value;
    commit(freeze(next));
  };

  return {
    backend,
    get: (name) => snapshot[name],
    getAll: () => snapshot,
    has: (name) => name in snapshot,
    async set(name, value, attributes = {}) {
      assertName(name);
      const attrs: CookieAttributes = { ...defaults, ...attributes };
      if (native) {
        const raw = encode ? encodeCookieValue(value) : value;
        let expires: number | undefined;
        if (attrs.maxAge !== undefined) expires = Date.now() + attrs.maxAge * 1000;
        else if (attrs.expires !== undefined) expires = typeof attrs.expires === "number" ? attrs.expires : attrs.expires.getTime();
        await native.set({
          name,
          value: raw,
          ...(expires !== undefined && { expires }),
          ...(attrs.domain !== undefined && { domain: attrs.domain }),
          ...(attrs.path !== undefined && { path: attrs.path }),
          ...(attrs.sameSite !== undefined && { sameSite: attrs.sameSite }),
          ...(attrs.partitioned !== undefined && { partitioned: attrs.partitioned }),
        });
        if (doc) syncRefresh();
        else memoryWrite(name, value);
      } else if (doc) {
        doc.cookie = serializeCookie(name, value, attrs, { encode });
        syncRefresh();
      } else {
        serializeCookie(name, value, attrs, { encode }); // validate
        memoryWrite(name, value);
      }
    },
    async delete(name, attributes = {}) {
      assertName(name);
      const path = attributes.path ?? defaults.path;
      const domain = attributes.domain ?? defaults.domain;
      const partitioned = attributes.partitioned ?? defaults.partitioned;
      if (native) {
        await native.delete({
          name,
          ...(path !== undefined && { path }),
          ...(domain !== undefined && { domain }),
          ...(partitioned !== undefined && { partitioned }),
        });
        if (doc) syncRefresh();
        else memoryWrite(name, undefined);
      } else if (doc) {
        const attrs: CookieAttributes = { maxAge: 0, expires: 0 };
        if (path !== undefined) attrs.path = path;
        if (domain !== undefined) attrs.domain = domain;
        if (partitioned !== undefined) attrs.partitioned = partitioned;
        doc.cookie = serializeCookie(name, "", attrs);
        syncRefresh();
      } else {
        memoryWrite(name, undefined);
      }
    },
    refresh,
    subscribe(listener) {
      if (destroyed) return () => {};
      listeners.add(listener);
      if (listeners.size === 1) start();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        listeners.delete(listener);
        if (listeners.size === 0) stop();
      };
    },
    destroy() {
      destroyed = true;
      listeners.clear();
      stop();
    },
  };
}

let shared: CookieJar | undefined;

/** Lazily created, process-wide default jar. */
export function getDefaultJar(): CookieJar {
  shared ??= createCookieJar();
  return shared;
}

/** Replace (or reset with `undefined`) the default jar — useful in tests. */
export function setDefaultJar(jar: CookieJar | undefined): void {
  shared = jar;
}
