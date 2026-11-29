/** Wire-level kinds that every contract argument is mapped onto. */
export type ArgKind =
  | "text" // Vec<u8> carrying UTF-8 text
  | "url" // Vec<u8> carrying an https URL (or empty)
  | "blob" // Vec<u8> of raw bytes (opt-in per argument): 0x-hex on the wire, at most maxBytes bytes
  | "accountId" // AccountId (SS58 on the wire)
  | "accountIdList" // Vec<AccountId>
  | "balance" // Balance (u128 planck; decimal GEODE on the wire)
  | "hash" // Hash ([u8; 32], 0x-hex on the wire)
  | "bool"
  | "u8"
  | "u16"
  | "u32"
  | "u64"
  | "u128"
  | "i8"
  | "i16"
  | "i32" // signed integers: a JSON number
  | "i64"
  | "i128" // signed integers: a string of digits with an optional leading "-"
  | "option" // Option<…>: null on the wire = None. Scalar inner: `inner`; any other inner: `type`
  | "enum" // fieldless enum: one of `variants` on the wire, encoded as its u8 index
  // Composite kinds: the full shape is in ArgDef.type (an ArgType tree).
  | "bytes" // [u8; N]: 0x-hex of exactly N bytes
  | "list" // Vec<T>: a JSON array of at most `maxItems` items
  | "struct" // a JSON object with exactly the struct's fields
  | "variant" // enum with data: {"Variant": {fields}}, {"Variant": value}, {"Variant": [values]}, or "Variant"
  | "tuple"; // (A, B, …): a JSON array of exactly that many values

/** Kinds that are a single flat value (no nesting). */
export type ScalarKind =
  | "text"
  | "url"
  | "blob"
  | "accountId"
  | "accountIdList"
  | "balance"
  | "hash"
  | "bool"
  | "u8"
  | "u16"
  | "u32"
  | "u64"
  | "u128"
  | "i8"
  | "i16"
  | "i32"
  | "i64"
  | "i128";

export interface FieldType {
  name: string;
  type: ArgType;
}

/**
 * The exact shape of an argument, as a tree. The signer decodes against its own copy of this tree
 * (from the generated registry), never against anything the server sends.
 */
export type ArgType =
  | { kind: ScalarKind; maxBytes?: number }
  | { kind: "enum"; variants: string[] }
  | { kind: "option"; inner: ArgType }
  | { kind: "bytes"; len: number }
  | { kind: "list"; item: ArgType; maxItems: number }
  | { kind: "struct"; fields: FieldType[] }
  | { kind: "variant"; variants: VariantType[] }
  | { kind: "tuple"; items: ArgType[] };

/**
 * One variant of a data-carrying enum. Named fields (`V { a, b }`) are a JSON object; unnamed fields
 * (`V(a)`, `V(a, b)`; `unnamed: true`, fields named _0, _1, …) are the bare value or an array.
 */
export interface VariantType {
  name: string;
  fields: FieldType[];
  unnamed?: boolean;
}

/** Hard limits on argument shapes, enforced by the generator, the encoder and the signer's decoder. */
export const ARG_LIMITS = {
  /** Nesting depth of composite types (a top-level struct is depth 1). */
  MAX_DEPTH: 4,
  /** Default and absolute maximum items in a list argument. */
  DEFAULT_LIST_ITEMS: 16,
  MAX_LIST_ITEMS: 64,
  /** Largest fixed byte array ([u8; N]). */
  MAX_FIXED_BYTES: 256,
  /** Largest raw-bytes ("blob") argument, e.g. a sealed delivery address or fulfilment. */
  MAX_BLOB_BYTES: 4096,
  /** Largest variant count for enum/variant kinds (the index is one byte). */
  MAX_VARIANTS: 256,
  /** Largest contract call data (selector + args) the server builds or the signer accepts. */
  MAX_CALL_DATA_BYTES: 32 * 1024,
} as const;

/** Kinds allowed inside an Option: fixed-size scalars only. */
export const OPTION_INNER_KINDS: ReadonlySet<ArgKind> = new Set<ArgKind>(["accountId", "hash", "balance", "bool", "u8", "u16", "u32", "u64", "u128"]);

/**
 * Where an argument's value comes from.
 * - agent: supplied by the calling agent (validated by the codec)
 * - server_agent_ip_hash: filled by the server from the authenticated agent's address
 * - server_ip_hash_of_input: filled by the server from another agent-supplied input (see `input`)
 */
export type ArgSource = "agent" | "server_agent_ip_hash" | "server_ip_hash_of_input";

export interface ArgDef {
  /** Name as it appears in the contract ABI (and on the wire, in order). */
  abiName: string;
  kind: ArgKind;
  /** Max UTF-8 byte length for text/url kinds. */
  maxBytes?: number;
  /** For kind "option": the kind of the Some value (one of OPTION_INNER_KINDS). */
  inner?: ArgKind;
  /** For kind "enum": variant names in index order (variant i is encoded as the byte i). */
  variants?: string[];
  /** For composite kinds (bytes/list/struct/variant, or an option whose inner is not a scalar): the full shape. */
  type?: ArgType;
  source: ArgSource;
  /** For server_ip_hash_of_input: the agent-facing input that replaces this arg. */
  input?: { name: string; kind: ArgKind };
}

export type PolicyClass = "read" | "write" | "payable" | "destructive";

export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  openWorldHint: boolean;
}

export interface ToolDef {
  /** MCP tool name: geode_<contract slug>_<message>. */
  name: string;
  contract: string;
  message: string;
  /** Position of the message in the ABI / tool log. */
  index: number;
  /** 4-byte ink! selector, 0x-hex. */
  selector: string;
  kind: "query" | "tx";
  payable: boolean;
  classes: PolicyClass[];
  description: string;
  args: ArgDef[];
  /** Type id of the message return type in the contract's ABI type registry. */
  returnTypeId: number;
  annotations: ToolAnnotations;
}

export interface ContractDef {
  name: string;
  slug: string;
  address: string;
  /** File under abis/ holding the metadata-only ABI. */
  abiFile: string;
  /** Code hash recorded in the ABI; must equal the on-chain codeHash at startup. */
  codeHash: string;
}

export interface SkippedMessage {
  contract: string;
  message: string;
  selector: string;
}
