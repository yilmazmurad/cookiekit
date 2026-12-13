**English** | [Türkçe](README.tr.md)

# cookiekit

[![CI](https://github.com/yilmazmurad/cookiekit/actions/workflows/ci.yml/badge.svg)](https://github.com/yilmazmurad/cookiekit/actions/workflows/ci.yml)

Tiny, zero-dependency TypeScript toolkit for the [Cookie Store API](https://developer.mozilla.org/en-US/docs/Web/API/Cookie_Store_API) (`window.cookieStore`) with **typed codecs**, an automatic **`document.cookie` fallback**, **unified change subscriptions**, an **RFC 6265 parser/serializer** and **React 19 hooks** built on `useSyncExternalStore`.

## Why?

`cookieStore` is finally Baseline, but using it in a real app still means:

- It is **async-only**, while React rendering needs a **synchronous** snapshot.
- Older browsers, WebViews and non-secure contexts need a `document.cookie` fallback, which has **no change events at all**, not even for writes made in the same tab.
- Every value is a string: numbers, booleans and JSON need encoding, decoding and validation.
- `document.cookie` strings need careful escaping (`;`, `,`, spaces, Unicode) and attribute serialization.
- SSR has neither API, only a `Cookie` request header.

cookiekit gives you one small `CookieJar` that hides those differences.

## Features

- 🪶 Zero runtime dependencies, ESM, strict TypeScript, tree-shakeable (`sideEffects: false`).
- 🍪 Uses `cookieStore` when available (`set`/`delete`/`change` event); otherwise falls back to `document.cookie`.
- 🔔 One change API (`{ changed, deleted }` batches) for both backends: same-tab writes are emitted immediately, and external changes come from native `change` events or optional polling (default 1 s, only while subscribed).
- 🧊 Synchronous, frozen, referentially stable snapshots, a good fit for `useSyncExternalStore`.
- 🔤 Codecs: `string`, `number`, `boolean`, `date`, `json<T>(validator?)`, `oneOf([...])`, or your own `{ encode, decode }`.
- 🧾 Pure helpers: `parseCookies()` and `serializeCookie()` (RFC 6265 name/value validation, `Max-Age`, `Expires`, `Domain`, `Path`, `SameSite`, `Secure`, `Partitioned`).
- 🖥️ SSR-safe memory backend seeded from a `Cookie` header.
- ⚛️ React hooks: `useCookie(name, codec)` → `[value, set, remove]`, `useCookies()`, `useHasCookie()`. React is an optional peer dependency.

## Install

```bash
npm install github:yilmazmurad/cookiekit
```

## Usage

### Typed cookies

```ts
import { cookie, number, json, oneOf } from "cookiekit";

const visits = cookie("visits", number, { defaultValue: 0, attributes: { path: "/", maxAge: 60 * 60 * 24 * 365 } });
await visits.set((visits.get() ?? 0) + 1);

const theme = cookie("theme", oneOf(["light", "dark"] as const), { defaultValue: "light" });
theme.subscribe((t) => document.documentElement.dataset.theme = t);

const isPrefs = (v: unknown): v is { lang: string } =>
  typeof v === "object" && v !== null && typeof (v as { lang?: unknown }).lang === "string";
const prefs = cookie("prefs", json(isPrefs));
await prefs.set({ lang: "tr" });
```

### The jar

```ts
import { createCookieJar } from "cookiekit";

const jar = createCookieJar({ defaults: { path: "/", sameSite: "lax" } });
jar.backend;            // "cookieStore" | "document" | "memory"
jar.get("session");     // synchronous read
await jar.set("greet", "merhaba; dünya", { maxAge: 3600 });
await jar.delete("greet");

const off = jar.subscribe(({ changed, deleted }) => console.log(changed, deleted));
```

### React 19

```tsx
import { oneOf } from "cookiekit";
import { useCookie, useCookies } from "cookiekit/react";

function ThemeToggle() {
  const [theme, setTheme, resetTheme] = useCookie("theme", oneOf(["light", "dark"] as const), {
    defaultValue: "light",
    attributes: { path: "/", maxAge: 31536000 },
  });
  return (
    <>
      <button onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>{theme}</button>
      <button onClick={() => resetTheme()}>reset</button>
    </>
  );
}

function Debug() {
  return <pre>{JSON.stringify(useCookies(), null, 2)}</pre>;
}
```

`useCookie` re-renders only when *its* cookie changes, and decoded values (for example JSON objects) stay referentially stable until the raw cookie string changes.

### SSR

```ts
import { createCookieJar, setDefaultJar, parseCookies } from "cookiekit";

// per request:
const jar = createCookieJar({ initial: request.headers.get("cookie") });
// pass it to hooks via the `jar` option (recommended), or for single-request environments:
setDefaultJar(jar);

parseCookies("a=1; b=x%20y"); // { a: "1", b: "x y" }
```

## API

### `createCookieJar(options?) → CookieJar`

| Option | Default | Description |
| --- | --- | --- |
| `cookieStore` | `globalThis.cookieStore` | Native store; `null` forces the fallback. |
| `document` | `globalThis.document` | Document whose `.cookie` is used; `null` disables. |
| `initial` | — | `Cookie` header for the SSR memory backend. |
| `pollInterval` | `1000` | Fallback polling (ms) while subscribed; `0` disables. |
| `defaults` | `{}` | Attributes merged into every write. |
| `encode` | `true` | Percent-encode values on write and decode on read. |

`CookieJar`: `backend`, `get(name)`, `getAll()`, `has(name)`, `set(name, value, attrs?)`, `delete(name, { path, domain, partitioned }?)`, `refresh()`, `subscribe(listener) → unsubscribe`, `destroy()`.

When both `cookieStore` and `document` exist, writes go through `cookieStore` and the synchronous snapshot is read from `document.cookie`. In workers (no document), the snapshot is loaded from `cookieStore.getAll()` on first subscribe.

### `cookie(name, codec?, { jar?, attributes?, defaultValue? }) → TypedCookie<T>`

`get()`, `raw()`, `set(value, attrs?)`, `remove(attrs?)`, `subscribe(listener)`, `name`, `codec`, `jar`.

### Codecs

`string`, `number`, `boolean` (`"1"`/`"0"`; reads `true/false/yes/no/on/off`), `date` (ISO-8601), `json<T>(validator?)` (a type guard, or a transformer that returns `undefined` to reject), `oneOf(values)`, and the grouped `codecs` object. Invalid raw values decode to `undefined` (then `defaultValue`).

### Helpers

- `parseCookies(header, { decode? })`: null-prototype record; the first occurrence wins.
- `serializeCookie(name, value, attrs?, { encode? })`: throws `TypeError` on invalid input; `SameSite=None` and `Partitioned` imply `Secure`.
- `isValidCookieName(name)`, `encodeCookieValue(value)`, `safeDecode(value)`.
- `getDefaultJar()`, `setDefaultJar(jar | undefined)`.

### React (`cookiekit/react`)

- `useCookie(name, codec?, { jar?, defaultValue?, attributes? })` → `[value, set, remove]`; `set` accepts a value or an updater function.
- `useCookies(jar?)`: frozen record of all cookies.
- `useHasCookie(name, jar?)`: whether the cookie is present.

> HttpOnly cookies are invisible to both `document.cookie` and `cookieStore`; that is by design.

## Development

```bash
npm install
npm test           # Vitest (jsdom)
npm run coverage   # with coverage thresholds
npm run typecheck
npm run lint
npm run build
```

## License

[MIT](LICENSE) © Murat Yılmaz
