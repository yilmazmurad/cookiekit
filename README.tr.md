[English](README.md) | **Türkçe**

# cookiekit

[![CI](https://github.com/yilmazmurad/cookiekit/actions/workflows/ci.yml/badge.svg)](https://github.com/yilmazmurad/cookiekit/actions/workflows/ci.yml)

[Cookie Store API](https://developer.mozilla.org/en-US/docs/Web/API/Cookie_Store_API) (`window.cookieStore`) için küçük, bağımlılıksız bir TypeScript araç seti. İçinde **tipli codec'ler**, otomatik **`document.cookie` yedeği**, **birleşik değişiklik aboneliği**, **RFC 6265 ayrıştırıcı/serileştirici** ve `useSyncExternalStore` üzerine kurulu **React 19 hook'ları** var.

## Neden?

`cookieStore` artık Baseline, ama gerçek bir uygulamada kullanmak hâlâ şu sorunları getiriyor:

- API **yalnızca asenkron** çalışıyor; React render'ı ise **senkron** bir anlık görüntü istiyor.
- Eski tarayıcılarda, WebView'larda ve güvenli olmayan bağlamlarda `document.cookie` yedeği gerekiyor. Onda da **hiç değişiklik olayı yok**, aynı sekmede yapılan yazmalar için bile.
- Her değer bir string. Sayı, boolean ve JSON için kodlama, çözme ve doğrulama gerekiyor.
- `document.cookie` string'lerinde dikkatli kaçış (`;`, `,`, boşluk, Unicode) ve öznitelik serileştirmesi gerekiyor.
- SSR tarafında iki API de yok, yalnızca `Cookie` istek başlığı var.

cookiekit bu farkları tek ve küçük bir `CookieJar` arkasına saklar.

## Özellikler

- 🪶 Sıfır çalışma zamanı bağımlılığı, ESM, strict TypeScript, tree-shake edilebilir (`sideEffects: false`).
- 🍪 Varsa `cookieStore` kullanılır (`set`/`delete`/`change` olayı), yoksa `document.cookie` yedeğine geçilir.
- 🔔 İki arka uç için tek değişiklik API'si (`{ changed, deleted }` paketleri). Aynı sekmedeki yazmalar anında yayınlanır. Dış değişiklikler yerel `change` olaylarından ya da isteğe bağlı yoklamadan gelir (varsayılan 1 sn, yalnızca abone varken).
- 🧊 Senkron, dondurulmuş ve referans olarak kararlı anlık görüntüler; `useSyncExternalStore` için uygun.
- 🔤 Codec'ler: `string`, `number`, `boolean`, `date`, `json<T>(doğrulayıcı?)`, `oneOf([...])` ya da kendi `{ encode, decode }` nesneniz.
- 🧾 Saf yardımcılar: `parseCookies()` ve `serializeCookie()` (RFC 6265 ad/değer doğrulaması, `Max-Age`, `Expires`, `Domain`, `Path`, `SameSite`, `Secure`, `Partitioned`).
- 🖥️ `Cookie` başlığından beslenen, SSR için güvenli bellek arka ucu.
- ⚛️ React hook'ları: `useCookie(ad, codec)` → `[değer, set, remove]`, `useCookies()`, `useHasCookie()`. React isteğe bağlı bir peer bağımlılığı.

## Kurulum

```bash
npm install github:yilmazmurad/cookiekit
```

## Kullanım

### Tipli çerezler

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

### Çerez kavanozu (jar)

```ts
import { createCookieJar } from "cookiekit";

const jar = createCookieJar({ defaults: { path: "/", sameSite: "lax" } });
jar.backend;            // "cookieStore" | "document" | "memory"
jar.get("session");     // senkron okuma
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
      <button onClick={() => resetTheme()}>sıfırla</button>
    </>
  );
}

function Debug() {
  return <pre>{JSON.stringify(useCookies(), null, 2)}</pre>;
}
```

`useCookie` yalnızca *kendi* çerezi değiştiğinde yeniden render eder. Çözülmüş değerler (örneğin JSON nesneleri) ham çerez string'i değişene kadar referans olarak aynı kalır.

### SSR

```ts
import { createCookieJar, setDefaultJar, parseCookies } from "cookiekit";

// her istek için:
const jar = createCookieJar({ initial: request.headers.get("cookie") });
// hook'lara `jar` seçeneğiyle verin (önerilen) ya da tek istekli ortamlarda:
setDefaultJar(jar);

parseCookies("a=1; b=x%20y"); // { a: "1", b: "x y" }
```

## API

### `createCookieJar(seçenekler?) → CookieJar`

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `cookieStore` | `globalThis.cookieStore` | Yerel depo; `null` verilirse yedek kullanılır. |
| `document` | `globalThis.document` | `.cookie` alanı kullanılacak belge; `null` devre dışı bırakır. |
| `initial` | — | SSR bellek arka ucu için `Cookie` başlığı. |
| `pollInterval` | `1000` | Abone varken yedek yoklama aralığı (ms); `0` kapatır. |
| `defaults` | `{}` | Her yazmaya eklenen öznitelikler. |
| `encode` | `true` | Yazarken yüzde-kodla, okurken çöz. |

`CookieJar`: `backend`, `get(ad)`, `getAll()`, `has(ad)`, `set(ad, değer, öznitelikler?)`, `delete(ad, { path, domain, partitioned }?)`, `refresh()`, `subscribe(dinleyici) → aboneliği bitir`, `destroy()`.

Hem `cookieStore` hem `document` varsa yazmalar `cookieStore` üzerinden yapılır, senkron anlık görüntü `document.cookie`'den okunur. Worker'larda (belge yok) anlık görüntü ilk abonelikte `cookieStore.getAll()` ile yüklenir.

### `cookie(ad, codec?, { jar?, attributes?, defaultValue? }) → TypedCookie<T>`

`get()`, `raw()`, `set(değer, öznitelikler?)`, `remove(öznitelikler?)`, `subscribe(dinleyici)`, `name`, `codec`, `jar`.

### Codec'ler

`string`, `number`, `boolean` (`"1"`/`"0"` yazar; `true/false/yes/no/on/off` okur), `date` (ISO-8601), `json<T>(doğrulayıcı?)` (tip koruyucu ya da reddetmek için `undefined` döndüren dönüştürücü), `oneOf(değerler)` ve hepsini toplayan `codecs` nesnesi. Geçersiz ham değerler `undefined` olarak çözülür (bu durumda `defaultValue` döner).

### Yardımcılar

- `parseCookies(başlık, { decode? })`: prototipsiz bir kayıt döndürür; aynı ad birden fazla geçerse ilki kazanır.
- `serializeCookie(ad, değer, öznitelikler?, { encode? })`: geçersiz girdide `TypeError` fırlatır; `SameSite=None` ve `Partitioned`, `Secure` gerektirir.
- `isValidCookieName(ad)`, `encodeCookieValue(değer)`, `safeDecode(değer)`.
- `getDefaultJar()`, `setDefaultJar(jar | undefined)`.

### React (`cookiekit/react`)

- `useCookie(ad, codec?, { jar?, defaultValue?, attributes? })` → `[değer, set, remove]`; `set` bir değer ya da güncelleyici fonksiyon alır.
- `useCookies(jar?)`: tüm çerezlerin dondurulmuş kaydı.
- `useHasCookie(ad, jar?)`: çerez var mı.

> HttpOnly çerezler ne `document.cookie` ne de `cookieStore` tarafından görülebilir; bu tasarım gereğidir.

## Geliştirme

```bash
npm install
npm test           # Vitest (jsdom)
npm run coverage   # kapsam eşikleriyle
npm run typecheck
npm run lint
npm run build
```

## Lisans

[MIT](LICENSE) © Murat Yılmaz
