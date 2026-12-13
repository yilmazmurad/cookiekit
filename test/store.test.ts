import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CookieChange } from "../src/index.js";
import { createCookieJar, getDefaultJar, setDefaultJar } from "../src/index.js";
import { clearDocumentCookies, FakeBrowser, flush } from "./fake.js";

beforeEach(clearDocumentCookies);
afterEach(() => {
  vi.useRealTimers();
  setDefaultJar(undefined);
});

describe("document.cookie fallback (jsdom)", () => {
  it("selects the document backend when cookieStore is missing", () => {
    const jar = createCookieJar();
    expect(jar.backend).toBe("document");
  });

  it("reads existing cookies synchronously", () => {
    document.cookie = "a=1";
    document.cookie = "b=x%20y";
    const jar = createCookieJar({ cookieStore: null });
    expect(jar.get("a")).toBe("1");
    expect(jar.get("b")).toBe("x y");
    expect(jar.has("a")).toBe(true);
    expect(jar.has("zzz")).toBe(false);
    expect(jar.getAll()).toEqual({ a: "1", b: "x y" });
  });

  it("writes, encodes and deletes", async () => {
    const jar = createCookieJar({ cookieStore: null });
    await jar.set("greet", "merhaba; dünya");
    expect(document.cookie).toContain("greet=merhaba%3B%20d%C3%BCnya");
    expect(jar.get("greet")).toBe("merhaba; dünya");
    await jar.delete("greet");
    expect(jar.get("greet")).toBeUndefined();
    expect(document.cookie).not.toContain("greet");
  });

  it("emits same-tab changes immediately to subscribers", async () => {
    const jar = createCookieJar({ cookieStore: null, pollInterval: 0 });
    const seen: CookieChange[] = [];
    jar.subscribe((c) => seen.push(c));
    await jar.set("a", "1");
    await jar.set("a", "1"); // no-op: unchanged
    await jar.set("a", "2");
    await jar.delete("a");
    expect(seen).toEqual([
      { changed: [{ name: "a", value: "1" }], deleted: [] },
      { changed: [{ name: "a", value: "2" }], deleted: [] },
      { changed: [], deleted: [{ name: "a" }] },
    ]);
  });

  it("keeps getAll referentially stable until something changes", async () => {
    const jar = createCookieJar({ cookieStore: null });
    const first = jar.getAll();
    await jar.refresh();
    expect(jar.getAll()).toBe(first);
    await jar.set("k", "v");
    expect(jar.getAll()).not.toBe(first);
    expect(Object.isFrozen(jar.getAll())).toBe(true);
  });

  it("polls for external changes only while subscribed", () => {
    vi.useFakeTimers();
    const jar = createCookieJar({ cookieStore: null, pollInterval: 500 });
    const listener = vi.fn();
    const off = jar.subscribe(listener);
    document.cookie = "ext=1";
    vi.advanceTimersByTime(499);
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(listener).toHaveBeenCalledWith({ changed: [{ name: "ext", value: "1" }], deleted: [] });
    off();
    off(); // idempotent
    document.cookie = "ext=2";
    vi.advanceTimersByTime(2000);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refresh() picks up external writes without polling", async () => {
    const jar = createCookieJar({ cookieStore: null, pollInterval: 0 });
    const listener = vi.fn();
    jar.subscribe(listener);
    document.cookie = "late=yes";
    expect(jar.get("late")).toBeUndefined();
    await jar.refresh();
    expect(jar.get("late")).toBe("yes");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("applies default attributes and per-call overrides", async () => {
    const fake = new FakeBrowser();
    const jar = createCookieJar({ cookieStore: null, document: fake.document, defaults: { path: "/", sameSite: "lax" } });
    await jar.set("a", "1", { maxAge: 60 });
    await jar.set("b", "2", { path: "/app" });
    await jar.delete("a");
    await jar.delete("b", { path: "/app", domain: "example.com", partitioned: true });
    expect(fake.writes).toEqual([
      "a=1; Max-Age=60; Path=/; SameSite=Lax",
      "b=2; Path=/app; SameSite=Lax",
      "a=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
      "b=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Domain=example.com; Path=/app; Secure; Partitioned",
    ]);
  });

  it("supports raw (unencoded) mode", async () => {
    const fake = new FakeBrowser();
    const jar = createCookieJar({ cookieStore: null, document: fake.document, encode: false });
    await jar.set("t", "abc.def");
    expect(fake.writes[0]).toBe("t=abc.def");
    fake.jar.set("p", "%20");
    await jar.refresh();
    expect(jar.get("p")).toBe("%20");
    await expect(jar.set("bad", "a b")).rejects.toThrow(TypeError);
  });

  it("rejects invalid names", async () => {
    const jar = createCookieJar({ cookieStore: null });
    await expect(jar.set("a b", "1")).rejects.toThrow(/Invalid cookie name/);
    await expect(jar.delete("a=b")).rejects.toThrow(/Invalid cookie name/);
  });

  it("destroy() stops polling and ignores further subscriptions", async () => {
    vi.useFakeTimers();
    const jar = createCookieJar({ cookieStore: null, pollInterval: 100 });
    const listener = vi.fn();
    jar.subscribe(listener);
    jar.destroy();
    expect(vi.getTimerCount()).toBe(0);
    const off = jar.subscribe(listener);
    off();
    await jar.refresh();
    document.cookie = "x=1";
    vi.advanceTimersByTime(1000);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("Cookie Store API backend", () => {
  it("prefers globalThis.cookieStore when present", () => {
    const fake = new FakeBrowser();
    vi.stubGlobal("cookieStore", fake.cookieStore);
    try {
      expect(createCookieJar().backend).toBe("cookieStore");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("writes through cookieStore.set with converted attributes", async () => {
    const fake = new FakeBrowser();
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const jar = createCookieJar({ cookieStore: fake.cookieStore, document: fake.document, defaults: { path: "/" } });
    await jar.set("a", "x y", { maxAge: 10, domain: "example.com", sameSite: "strict", partitioned: true });
    await jar.set("b", "1", { expires: new Date(5_000_000) });
    await jar.set("c", "2", { expires: 6_000_000 });
    vi.restoreAllMocks();
    expect(fake.calls.map((c) => c.arg)).toEqual([
      { name: "a", value: "x%20y", expires: 1_010_000, domain: "example.com", path: "/", sameSite: "strict", partitioned: true },
      { name: "b", value: "1", expires: 5_000_000, path: "/" },
      { name: "c", value: "2", expires: 6_000_000, path: "/" },
    ]);
    expect(jar.get("a")).toBe("x y");
  });

  it("deletes through cookieStore.delete", async () => {
    const fake = new FakeBrowser();
    fake.jar.set("a", "1");
    const jar = createCookieJar({ cookieStore: fake.cookieStore, document: fake.document });
    expect(jar.get("a")).toBe("1");
    await jar.delete("a", { path: "/", domain: "example.com", partitioned: false });
    expect(fake.calls[0]).toEqual({ method: "delete", arg: { name: "a", path: "/", domain: "example.com", partitioned: false } });
    expect(jar.get("a")).toBeUndefined();
  });

  it("listens to native change events only while subscribed (no polling)", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const fake = new FakeBrowser();
    const jar = createCookieJar({ cookieStore: fake.cookieStore, document: fake.document });
    const listener = vi.fn();
    const off = jar.subscribe(listener);
    expect(fake.listenerCount).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    fake.external("srv", "1");
    await flush();
    expect(listener).toHaveBeenCalledWith({ changed: [{ name: "srv", value: "1" }], deleted: [] });
    off();
    expect(fake.listenerCount).toBe(0);
  });

  it("works without a document (service worker style)", async () => {
    const fake = new FakeBrowser();
    fake.jar.set("pre", "a%20b");
    const jar = createCookieJar({ cookieStore: fake.cookieStore, document: null });
    expect(jar.getAll()).toEqual({});
    const listener = vi.fn();
    jar.subscribe(listener);
    await flush();
    expect(jar.get("pre")).toBe("a b");
    await jar.set("n", "1");
    expect(jar.get("n")).toBe("1");
    fake.external("pre", undefined);
    await flush();
    expect(jar.has("pre")).toBe(false);
    await jar.delete("n");
    expect(jar.has("n")).toBe(false);
    await jar.refresh();
    expect(fake.calls.filter((c) => c.method === "getAll").length).toBeGreaterThanOrEqual(2);
  });

  it("ignores nameless entries and duplicate names from getAll", async () => {
    const fake = new FakeBrowser();
    const store = {
      ...fake.cookieStore,
      getAll: () => Promise.resolve([{ value: "x" }, { name: "a", value: "1" }, { name: "a", value: "2" }, { name: "e" }]),
    };
    const jar = createCookieJar({ cookieStore: store, document: null });
    await jar.refresh();
    expect(jar.getAll()).toEqual({ a: "1", e: "" });
  });
});

describe("memory backend (SSR)", () => {
  it("uses the initial header as the snapshot", async () => {
    const jar = createCookieJar({ cookieStore: null, document: null, initial: "theme=dark; n=%C3%A7" });
    expect(jar.backend).toBe("memory");
    expect(jar.getAll()).toEqual({ theme: "dark", n: "ç" });
    const listener = vi.fn();
    jar.subscribe(listener);
    await jar.set("theme", "light");
    await jar.delete("n");
    expect(jar.getAll()).toEqual({ theme: "light" });
    expect(listener).toHaveBeenCalledTimes(2);
    await expect(jar.set("x", "1", { maxAge: NaN })).rejects.toThrow(TypeError);
    await jar.refresh();
  });

  it("is empty without an initial header", () => {
    expect(createCookieJar({ cookieStore: null, document: null }).getAll()).toEqual({});
  });
});

describe("default jar", () => {
  it("is created lazily and can be replaced", () => {
    const a = getDefaultJar();
    expect(getDefaultJar()).toBe(a);
    const b = createCookieJar({ cookieStore: null, document: null });
    setDefaultJar(b);
    expect(getDefaultJar()).toBe(b);
  });
});
