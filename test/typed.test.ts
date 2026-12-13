import { afterEach, describe, expect, it, vi } from "vitest";
import { boolean, cookie, createCookieJar, json, number, setDefaultJar } from "../src/index.js";
import { FakeBrowser } from "./fake.js";

afterEach(() => setDefaultJar(undefined));

function setup() {
  const fake = new FakeBrowser();
  const jar = createCookieJar({ cookieStore: null, document: fake.document, pollInterval: 0 });
  return { fake, jar };
}

describe("cookie()", () => {
  it("defaults to the string codec and the default jar", async () => {
    const { jar } = setup();
    setDefaultJar(jar);
    const c = cookie("name");
    expect(c.jar).toBe(jar);
    expect(c.get()).toBeUndefined();
    await c.set("Murat");
    expect(c.get()).toBe("Murat");
    expect(c.raw()).toBe("Murat");
  });

  it("encodes and decodes typed values", async () => {
    const { jar, fake } = setup();
    const visits = cookie("visits", number, { jar, defaultValue: 0 });
    expect(visits.get()).toBe(0);
    await visits.set(3);
    expect(visits.get()).toBe(3);
    fake.jar.set("visits", "garbage");
    await jar.refresh();
    expect(visits.get()).toBe(0);
    expect(visits.raw()).toBe("garbage");
  });

  it("round-trips JSON through percent-encoding", async () => {
    const { jar } = setup();
    const prefs = cookie("prefs", json<{ theme: string; tags: string[] }>(), { jar });
    await prefs.set({ theme: "koyu; tema", tags: ["a", "b"] });
    expect(prefs.get()).toEqual({ theme: "koyu; tema", tags: ["a", "b"] });
  });

  it("merges bound attributes with per-call attributes", async () => {
    const { jar, fake } = setup();
    const c = cookie("flag", boolean, { jar, attributes: { path: "/", domain: "example.com", partitioned: true, maxAge: 10 } });
    await c.set(true, { maxAge: 99 });
    await c.remove();
    await c.remove({ path: "/x" });
    const bare = cookie("bare", boolean, { jar });
    await bare.remove();
    expect(fake.writes).toEqual([
      "flag=1; Max-Age=99; Domain=example.com; Path=/; Secure; Partitioned",
      "flag=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Domain=example.com; Path=/; Secure; Partitioned",
      "flag=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Domain=example.com; Path=/x; Secure; Partitioned",
      "bare=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    ]);
  });

  it("subscribes only to its own cookie", async () => {
    const { jar } = setup();
    const c = cookie("n", number, { jar });
    const listener = vi.fn();
    const off = c.subscribe(listener);
    await jar.set("other", "1");
    expect(listener).not.toHaveBeenCalled();
    await c.set(5);
    await c.remove();
    expect(listener.mock.calls).toEqual([[5], [undefined]]);
    off();
    await c.set(6);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("exposes name and codec", () => {
    const { jar } = setup();
    const c = cookie("n", number, { jar });
    expect(c.name).toBe("n");
    expect(c.codec).toBe(number);
  });
});
