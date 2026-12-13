import type { CookieDocumentLike, CookieStoreLike } from "../src/index.js";

/** A cookie jar shared by a fake document and a fake cookieStore. */
export class FakeBrowser {
  readonly jar = new Map<string, string>();
  readonly writes: string[] = [];
  readonly calls: { method: string; arg: unknown }[] = [];
  private readonly target = new EventTarget();
  listenerCount = 0;

  readonly document: CookieDocumentLike;
  readonly cookieStore: CookieStoreLike;

  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.document = {
      get cookie() {
        return [...self.jar].map(([k, v]) => `${k}=${v}`).join("; ");
      },
      set cookie(str: string) {
        self.writes.push(str);
        const [pair = "", ...attrs] = str.split(";").map((s) => s.trim());
        const eq = pair.indexOf("=");
        const name = pair.slice(0, eq);
        const value = pair.slice(eq + 1);
        const expired = attrs.some((a) => /^max-age=(0|-\d+)$/i.test(a));
        if (expired) self.jar.delete(name);
        else self.jar.set(name, value);
      },
    };
    this.cookieStore = {
      getAll: () => {
        self.calls.push({ method: "getAll", arg: undefined });
        return Promise.resolve([...self.jar].map(([name, value]) => ({ name, value })));
      },
      set: (init) => {
        self.calls.push({ method: "set", arg: init });
        if (init.expires != null && init.expires <= Date.now()) self.jar.delete(init.name);
        else self.jar.set(init.name, init.value);
        self.fire([{ name: init.name, value: init.value }], []);
        return Promise.resolve();
      },
      delete: (opts) => {
        self.calls.push({ method: "delete", arg: opts });
        self.jar.delete(opts.name);
        self.fire([], [{ name: opts.name }]);
        return Promise.resolve();
      },
      addEventListener: (type, l) => {
        self.listenerCount++;
        self.target.addEventListener(type, l);
      },
      removeEventListener: (type, l) => {
        self.listenerCount--;
        self.target.removeEventListener(type, l);
      },
    };
  }

  /** Simulate a change made elsewhere (server, other tab). */
  external(name: string, value: string | undefined): void {
    if (value === undefined) this.jar.delete(name);
    else this.jar.set(name, value);
    this.fire(value === undefined ? [] : [{ name, value }], value === undefined ? [{ name }] : []);
  }

  fire(changed: unknown[], deleted: unknown[]): void {
    const ev = new Event("change");
    Object.assign(ev, { changed, deleted });
    this.target.dispatchEvent(ev);
  }
}

export const flush = () => new Promise<void>((r) => setTimeout(r, 0));

export function clearDocumentCookies(): void {
  for (const part of document.cookie.split(";")) {
    const name = part.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; Max-Age=0`;
  }
}
