import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CookieJar } from "../src/index.js";
import { createCookieJar, json, number, oneOf, setDefaultJar } from "../src/index.js";
import { useCookie, useCookies, useHasCookie } from "../src/react.js";
import { FakeBrowser, flush } from "./fake.js";

afterEach(() => {
  cleanup();
  setDefaultJar(undefined);
});

function makeJar() {
  const fake = new FakeBrowser();
  const jar = createCookieJar({ cookieStore: fake.cookieStore, document: fake.document });
  return { fake, jar };
}

let setter: ((v: number | ((p: number | undefined) => number)) => Promise<void>) | undefined;
let remover: (() => Promise<void>) | undefined;

function Counter(props: { jar?: CookieJar; onRender?: () => void }) {
  props.onRender?.();
  const [count, set, remove] = useCookie("count", number, { jar: props.jar, defaultValue: 0, attributes: { path: "/" } });
  setter = set;
  remover = remove;
  return <p data-testid="count">{count}</p>;
}

describe("useCookie", () => {
  it("reads, writes with functional updates and removes", async () => {
    const { jar, fake } = makeJar();
    render(
      <StrictMode>
        <Counter jar={jar} />
      </StrictMode>,
    );
    expect(screen.getByTestId("count").textContent).toBe("0");
    await act(() => setter!(5));
    expect(screen.getByTestId("count").textContent).toBe("5");
    await act(() => setter!((p) => (p ?? 0) + 1));
    expect(screen.getByTestId("count").textContent).toBe("6");
    expect(fake.calls.at(-1)?.arg).toMatchObject({ name: "count", value: "6", path: "/" });
    await act(() => remover!());
    expect(screen.getByTestId("count").textContent).toBe("0");
    expect(fake.calls.at(-1)).toEqual({ method: "delete", arg: { name: "count", path: "/" } });
  });

  it("reacts to external (native change event) updates", async () => {
    const { jar, fake } = makeJar();
    render(<Counter jar={jar} />);
    await act(async () => {
      fake.external("count", "41");
      await flush();
    });
    expect(screen.getByTestId("count").textContent).toBe("41");
  });

  it("does not re-render for unrelated cookies", async () => {
    const { jar } = makeJar();
    const onRender = vi.fn();
    render(<Counter jar={jar} onRender={onRender} />);
    const before = onRender.mock.calls.length;
    await act(() => jar.set("unrelated", "x"));
    expect(onRender.mock.calls.length).toBe(before);
  });

  it("returns a stable decoded object for JSON values", async () => {
    const { jar } = makeJar();
    await jar.set("prefs", JSON.stringify({ theme: "dark" }));
    const seen: unknown[] = [];
    function Prefs() {
      const [prefs] = useCookie("prefs", json<{ theme: string }>(), { jar });
      seen.push(prefs);
      return <p>{prefs?.theme}</p>;
    }
    const view = render(<Prefs />);
    view.rerender(<Prefs />);
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen[0]).toBe(seen[seen.length - 1]);
  });

  it("uses the string codec and default jar by default; remove accepts overrides", async () => {
    const { jar, fake } = makeJar();
    setDefaultJar(jar);
    let api: ReturnType<typeof useCookie<string>> | undefined;
    function Name() {
      api = useCookie("name");
      return <p data-testid="name">{api[0] ?? "-"}</p>;
    }
    render(<Name />);
    expect(screen.getByTestId("name").textContent).toBe("-");
    await act(() => api![1]("Murat", { maxAge: 60 }));
    expect(screen.getByTestId("name").textContent).toBe("Murat");
    await act(() => api![2]({ path: "/p", domain: "example.com", partitioned: true }));
    expect(fake.calls.at(-1)).toEqual({
      method: "delete",
      arg: { name: "name", path: "/p", domain: "example.com", partitioned: true },
    });
  });

  it("functional update without default sees undefined", async () => {
    const { jar } = makeJar();
    let set: ((v: (p: "a" | "b" | undefined) => "a" | "b") => Promise<void>) | undefined;
    function Theme() {
      const [v, s] = useCookie("t", oneOf(["a", "b"] as const), { jar });
      set = s;
      return <p data-testid="t">{v ?? "none"}</p>;
    }
    render(<Theme />);
    await act(() => set!((p) => (p === undefined ? "a" : "b")));
    expect(screen.getByTestId("t").textContent).toBe("a");
    await act(() => set!((p) => (p === "a" ? "b" : "a")));
    expect(screen.getByTestId("t").textContent).toBe("b");
  });

  it("renders the SSR snapshot from an initial header", () => {
    const jar = createCookieJar({ cookieStore: null, document: null, initial: "count=7" });
    expect(renderToString(<Counter jar={jar} />)).toContain("7");
  });
});

describe("useCookies / useHasCookie", () => {
  it("returns all cookies and presence", async () => {
    const { jar } = makeJar();
    function All() {
      const all = useCookies(jar);
      const has = useHasCookie("a", jar);
      return <p data-testid="all">{`${JSON.stringify(all)}|${String(has)}`}</p>;
    }
    render(<All />);
    expect(screen.getByTestId("all").textContent).toBe("{}|false");
    await act(() => jar.set("a", "1"));
    expect(screen.getByTestId("all").textContent).toBe('{"a":"1"}|true');
    await act(() => jar.delete("a"));
    expect(screen.getByTestId("all").textContent).toBe("{}|false");
  });

  it("falls back to the default jar", () => {
    setDefaultJar(createCookieJar({ cookieStore: null, document: null, initial: "z=1" }));
    function All() {
      const all = useCookies();
      const has = useHasCookie("z");
      return <p>{`${Object.keys(all).join(",")}:${String(has)}`}</p>;
    }
    expect(renderToString(<All />)).toContain("z:true");
  });
});
