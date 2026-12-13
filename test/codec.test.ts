import { describe, expect, it } from "vitest";
import { boolean, codecs, date, json, number, oneOf, string } from "../src/index.js";

describe("codecs", () => {
  it("string is identity", () => {
    expect(string.encode("x")).toBe("x");
    expect(string.decode("x")).toBe("x");
  });
  it("number", () => {
    expect(number.encode(4.5)).toBe("4.5");
    expect(number.decode("42")).toBe(42);
    expect(number.decode("-1e3")).toBe(-1000);
    expect(number.decode("abc")).toBeUndefined();
    expect(number.decode("")).toBeUndefined();
    expect(number.decode("Infinity")).toBeUndefined();
    expect(() => number.encode(NaN)).toThrow(TypeError);
  });
  it("boolean", () => {
    expect(boolean.encode(true)).toBe("1");
    expect(boolean.encode(false)).toBe("0");
    for (const t of ["1", "true", "YES", "on"]) expect(boolean.decode(t)).toBe(true);
    for (const f of ["0", "false", "No", "off"]) expect(boolean.decode(f)).toBe(false);
    expect(boolean.decode("maybe")).toBeUndefined();
  });
  it("date", () => {
    const d = new Date(Date.UTC(2026, 11, 13));
    expect(date.encode(d)).toBe("2026-12-13T00:00:00.000Z");
    expect(date.decode("2026-12-13T00:00:00.000Z")?.getTime()).toBe(d.getTime());
    expect(date.decode("not a date")).toBeUndefined();
    expect(() => date.encode(new Date("x"))).toThrow(TypeError);
  });
  it("json without validator", () => {
    const c = json<{ a: number }>();
    expect(c.encode({ a: 1 })).toBe('{"a":1}');
    expect(c.decode('{"a":1}')).toEqual({ a: 1 });
    expect(c.decode("{bad")).toBeUndefined();
  });
  it("json with a type guard", () => {
    const isPrefs = (v: unknown): v is { theme: string } =>
      typeof v === "object" && v !== null && typeof (v as { theme?: unknown }).theme === "string";
    const c = json(isPrefs);
    expect(c.decode('{"theme":"dark"}')).toEqual({ theme: "dark" });
    expect(c.decode('{"theme":1}')).toBeUndefined();
  });
  it("json with a transforming validator", () => {
    const c = json<number[]>((v) => (Array.isArray(v) ? v.map(Number) : undefined));
    expect(c.decode('["1","2"]')).toEqual([1, 2]);
    expect(c.decode('"x"')).toBeUndefined();
  });
  it("oneOf", () => {
    const theme = oneOf(["light", "dark"] as const);
    expect(theme.encode("dark")).toBe("dark");
    expect(theme.decode("light")).toBe("light");
    expect(theme.decode("blue")).toBeUndefined();
    expect(() => theme.encode("blue" as "dark")).toThrow(TypeError);
  });
  it("groups codecs", () => {
    expect(codecs.number).toBe(number);
    expect(typeof codecs.json).toBe("function");
  });
});
