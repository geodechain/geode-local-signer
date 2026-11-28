/**
 * Argument shapes as trees (ArgType), shared by the server's encoder, the signer's strict decoder and
 * the input-schema builder, so the three can never disagree.
 *
 * Arguments that were supported before composite types existed keep their flat ArgDef form
 * (kind + maxBytes / inner / variants); `argTypeOf` turns either form into a tree. `checkArgType`
 * enforces the hard limits in ARG_LIMITS and is run before any value is encoded or any byte decoded.
 */
import { ARG_LIMITS, OPTION_INNER_KINDS, type ArgDef, type ArgType } from "./types.ts";

const SCALAR_KINDS = new Set(["text", "url", "blob", "accountId", "accountIdList", "balance", "hash", "bool", "u8", "u16", "u32", "u64", "u128", "i8", "i16", "i32", "i64", "i128"]);

/** A registry/shape error: the tool list itself is malformed. Never caused by agent input. */
export class ArgTypeError extends Error {}

/** The tree for an argument, from its composite `type` or its flat (legacy) fields. */
export function argTypeOf(arg: Pick<ArgDef, "kind" | "maxBytes" | "inner" | "variants" | "type">): ArgType {
  if (arg.type !== undefined) {
    if (arg.type.kind !== arg.kind) throw new ArgTypeError(`argument kind ${arg.kind} does not match its type ${arg.type.kind}`);
    return arg.type;
  }
  switch (arg.kind) {
    case "option": {
      const inner = arg.inner;
      if (inner === undefined || !OPTION_INNER_KINDS.has(inner)) throw new ArgTypeError("Option argument without a supported inner kind");
      return { kind: "option", inner: arg.maxBytes === undefined ? { kind: inner as never } : { kind: inner as never, maxBytes: arg.maxBytes } };
    }
    case "enum":
      return { kind: "enum", variants: arg.variants ?? [] };
    case "bytes":
    case "list":
    case "struct":
    case "variant":
    case "tuple":
      throw new ArgTypeError(`${arg.kind} argument without a type tree`);
    default:
      return arg.maxBytes === undefined ? { kind: arg.kind } : { kind: arg.kind, maxBytes: arg.maxBytes };
  }
}

function checkName(name: unknown, what: string): void {
  if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) throw new ArgTypeError(`invalid ${what} name ${String(name)}`);
}

/**
 * Validate a shape tree against ARG_LIMITS. Throws ArgTypeError on anything the encoder and decoder
 * must not be asked to handle: excessive depth, unbounded lists or texts, nested options, duplicate
 * field names, empty or oversized variant lists.
 */
export function checkArgType(t: ArgType, depth = 0): void {
  if (depth > ARG_LIMITS.MAX_DEPTH) throw new ArgTypeError(`argument nesting deeper than ${ARG_LIMITS.MAX_DEPTH}`);
  switch (t.kind) {
    case "blob":
      if (t.maxBytes === undefined || !Number.isInteger(t.maxBytes) || t.maxBytes < 1 || t.maxBytes > ARG_LIMITS.MAX_FIXED_BYTES) {
        throw new ArgTypeError(`blob needs a byte bound of 1–${ARG_LIMITS.MAX_FIXED_BYTES}`);
      }
      return;
    case "text":
    case "url":
      if (t.maxBytes !== undefined && (!Number.isInteger(t.maxBytes) || t.maxBytes < 1 || t.maxBytes > ARG_LIMITS.MAX_CALL_DATA_BYTES)) {
        throw new ArgTypeError(`invalid text bound ${t.maxBytes}`);
      }
      return;
    case "enum":
      if (!Array.isArray(t.variants) || t.variants.length === 0 || t.variants.length > ARG_LIMITS.MAX_VARIANTS) throw new ArgTypeError("enum without a valid variant list");
      t.variants.forEach((v) => checkName(v, "variant"));
      if (new Set(t.variants).size !== t.variants.length) throw new ArgTypeError("duplicate enum variant");
      return;
    case "option":
      if (t.inner.kind === "option") throw new ArgTypeError("nested Option is not supported");
      checkArgType(t.inner, depth);
      return;
    case "bytes":
      if (!Number.isInteger(t.len) || t.len < 1 || t.len > ARG_LIMITS.MAX_FIXED_BYTES) throw new ArgTypeError(`invalid fixed byte length ${t.len}`);
      return;
    case "list":
      if (!Number.isInteger(t.maxItems) || t.maxItems < 1 || t.maxItems > ARG_LIMITS.MAX_LIST_ITEMS) throw new ArgTypeError(`invalid list bound ${t.maxItems}`);
      checkArgType(t.item, depth + 1);
      return;
    case "struct": {
      const names = new Set<string>();
      for (const f of t.fields) {
        checkName(f.name, "field");
        if (names.has(f.name)) throw new ArgTypeError(`duplicate field ${f.name}`);
        names.add(f.name);
        checkArgType(f.type, depth + 1);
      }
      return;
    }
    case "variant": {
      if (!Array.isArray(t.variants) || t.variants.length === 0 || t.variants.length > ARG_LIMITS.MAX_VARIANTS) throw new ArgTypeError("variant type without a valid variant list");
      const names = new Set<string>();
      for (const v of t.variants) {
        checkName(v.name, "variant");
        if (names.has(v.name)) throw new ArgTypeError(`duplicate variant ${v.name}`);
        names.add(v.name);
        if (v.unnamed === true) {
          if (v.fields.length === 0) throw new ArgTypeError(`unnamed variant ${v.name} without fields`);
          v.fields.forEach((f, i) => {
            if (f.name !== `_${i}`) throw new ArgTypeError(`unnamed variant ${v.name} field ${i} must be named _${i}`);
          });
        }
        checkArgType({ kind: "struct", fields: v.fields }, depth);
      }
      return;
    }
    case "tuple":
      if (!Array.isArray(t.items) || t.items.length < 2 || t.items.length > 16) throw new ArgTypeError("tuple must have 2–16 items");
      for (const item of t.items) checkArgType(item, depth + 1);
      return;
    default:
      if (!SCALAR_KINDS.has((t as { kind: string }).kind)) throw new ArgTypeError(`unknown argument kind ${(t as { kind: string }).kind}`);
  }
}

/** True for a plain object: not null, not an array, and inheriting from nothing but Object.prototype (or nothing at all). */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
