/** Converts between a typed value and its cookie string form. */
export interface Codec<T> {
  encode(value: T): string;
  /** Return `undefined` when the raw string is not a valid encoding. */
  decode(raw: string): T | undefined;
}

/** Identity codec. */
export const string: Codec<string> = {
  encode: (v) => v,
  decode: (raw) => raw,
};

/** Finite numbers; anything else decodes to `undefined`. */
export const number: Codec<number> = {
  encode: (v) => {
    if (!Number.isFinite(v)) throw new TypeError("number codec: value must be finite");
    return String(v);
  },
  decode: (raw) => {
    if (raw.trim() === "") return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  },
};

/** `"1"`/`"0"` on write; also accepts `true`/`false`/`yes`/`no`/`on`/`off` on read. */
export const boolean: Codec<boolean> = {
  encode: (v) => (v ? "1" : "0"),
  decode: (raw) => {
    switch (raw.trim().toLowerCase()) {
      case "1":
      case "true":
      case "yes":
      case "on":
        return true;
      case "0":
      case "false":
      case "no":
      case "off":
        return false;
      default:
        return undefined;
    }
  },
};

/** ISO-8601 dates. */
export const date: Codec<Date> = {
  encode: (v) => {
    if (Number.isNaN(v.getTime())) throw new TypeError("date codec: invalid date");
    return v.toISOString();
  },
  decode: (raw) => {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? undefined : d;
  },
};

/**
 * JSON codec. Pass a type guard / validator to reject unexpected shapes
 * (the validator may also transform: return `undefined` to reject).
 */
export function json<T>(validate?: ((value: unknown) => value is T) | ((value: unknown) => T | undefined)): Codec<T> {
  return {
    encode: (v) => JSON.stringify(v),
    decode: (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return undefined;
      }
      if (!validate) return parsed as T;
      const result: unknown = validate(parsed);
      if (result === true) return parsed as T;
      if (result === false || result === undefined) return undefined;
      return result as T;
    },
  };
}

/** String union codec: only listed values decode. */
export function oneOf<const T extends readonly string[]>(values: T): Codec<T[number]> {
  const set = new Set<string>(values);
  return {
    encode: (v) => {
      if (!set.has(v)) throw new TypeError(`oneOf codec: unexpected value ${JSON.stringify(v)}`);
      return v;
    },
    decode: (raw) => (set.has(raw) ? (raw as T[number]) : undefined),
  };
}

/** Grouped export: `codecs.number`, `codecs.json<T>()` … */
export const codecs = { string, number, boolean, date, json, oneOf } as const;
