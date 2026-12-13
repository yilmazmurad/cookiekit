import { describe, expect, it } from "vitest";
import { encodeCookieValue, isValidCookieName, parseCookies, safeDecode, serializeCookie } from "../src/index.js";

describe("parseCookies", () => {
  it("parses a header", () => {
    expect(parseCookies("a=1; b=hello%20world;c=x")).toEqual({ a: "1", b: "hello world", c: "x" });
  });
  it("returns an empty object for empty input", () => {
    expect(parseCookies("")).toEqual({});
    expect(parseCookies(null)).toEqual({});
    expect(parseCookies(undefined)).toEqual({});
  });
  it("first occurrence wins", () => {
    expect(parseCookies("a=1; a=2")).toEqual({ a: "1" });
  });
  it("skips malformed parts and empty names", () => {
    expect(parseCookies("novalue; =x; ok=1;;")).toEqual({ ok: "1" });
  });
  it("strips DQUOTEs", () => {
    expect(parseCookies('a="quoted"; b="')).toEqual({ a: "quoted", b: '"' });
  });
  it("keeps values with '=' inside", () => {
    expect(parseCookies("t=abc==; u=a=b")).toEqual({ t: "abc==", u: "a=b" });
  });
  it("can skip decoding", () => {
    expect(parseCookies("a=%20", { decode: false })).toEqual({ a: "%20" });
  });
  it("tolerates malformed percent-encoding", () => {
    expect(parseCookies("a=%E0%A4%A")).toEqual({ a: "%E0%A4%A" });
  });
  it("is safe against prototype keys", () => {
    const out = parseCookies("__proto__=x; constructor=y");
    expect(out.__proto__).toBe("x");
    expect(Object.getPrototypeOf(out)).toBeNull();
  });
});

describe("safeDecode / encodeCookieValue", () => {
  it("round-trips unicode and separators", () => {
    const v = 'Çiğli; "İzmir", 100%';
    expect(safeDecode(encodeCookieValue(v))).toBe(v);
    expect(encodeCookieValue(v)).not.toMatch(/[;," ]/);
  });
  it("returns plain strings untouched", () => {
    expect(safeDecode("plain")).toBe("plain");
  });
});

describe("isValidCookieName", () => {
  it.each(["a", "session_id", "__Host-x", "A.b~c"])("accepts %s", (n) => {
    expect(isValidCookieName(n)).toBe(true);
  });
  it.each(["", "a b", "a=b", "a;b", "a,b", "ş", "(x)"])("rejects %j", (n) => {
    expect(isValidCookieName(n)).toBe(false);
  });
});

describe("serializeCookie", () => {
  it("serializes a bare pair with encoding", () => {
    expect(serializeCookie("a", "x y")).toBe("a=x%20y");
  });
  it("serializes all attributes in order", () => {
    const s = serializeCookie("id", "1", {
      maxAge: 60.9,
      expires: Date.UTC(2030, 0, 1),
      domain: "example.com",
      path: "/",
      sameSite: "lax",
      secure: true,
    });
    expect(s).toBe(
      "id=1; Max-Age=60; Expires=Tue, 01 Jan 2030 00:00:00 GMT; Domain=example.com; Path=/; SameSite=Lax; Secure",
    );
  });
  it("accepts Date objects for expires", () => {
    expect(serializeCookie("a", "b", { expires: new Date(0) })).toBe("a=b; Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  });
  it("forces Secure for SameSite=None and Partitioned", () => {
    expect(serializeCookie("a", "b", { sameSite: "none" })).toBe("a=b; SameSite=None; Secure");
    expect(serializeCookie("a", "b", { partitioned: true })).toBe("a=b; Secure; Partitioned");
  });
  it("capitalizes SameSite=Strict", () => {
    expect(serializeCookie("a", "b", { sameSite: "strict" })).toContain("SameSite=Strict");
  });
  it("rejects invalid names", () => {
    expect(() => serializeCookie("a b", "x")).toThrow(TypeError);
  });
  it("rejects unencoded invalid values", () => {
    expect(() => serializeCookie("a", "x;y", {}, { encode: false })).toThrow(/Invalid cookie value/);
    expect(serializeCookie("a", "raw-ok", {}, { encode: false })).toBe("a=raw-ok");
  });
  it("rejects bad attributes", () => {
    expect(() => serializeCookie("a", "b", { maxAge: Infinity })).toThrow(/maxAge/);
    expect(() => serializeCookie("a", "b", { expires: new Date("nope") })).toThrow(/expires/);
    expect(() => serializeCookie("a", "b", { domain: "" })).toThrow(/domain/);
    expect(() => serializeCookie("a", "b", { domain: "a;b" })).toThrow(/domain/);
    expect(() => serializeCookie("a", "b", { path: "/;x" })).toThrow(/path/);
  });
  it("round-trips through parseCookies", () => {
    const s = serializeCookie("prefs", '{"theme":"dark"}', { path: "/" });
    const pair = s.split(";")[0] ?? "";
    expect(parseCookies(pair)).toEqual({ prefs: '{"theme":"dark"}' });
  });
});
