import { Keyring } from "@polkadot/keyring";
import { cryptoWaitReady, signatureVerify } from "@polkadot/util-crypto";
import { beforeAll, describe, expect, it } from "vitest";

import {
  CONTRACTS,
  GEODE_MAINNET,
  PayloadError,
  RuntimeVersionError,
  checkRuntimeVersion,
  ScaleReader,
  ScaleWriter,
  SKIPPED,
  TOOLS,
  decodeContractArgs,
  decodeSigningPayload,
  encodeCall,
  signingMessage,
  toHex,
  verifyPayload,
  type ArgType,
  type ToolDef,
  type VerifyOptions,
} from "../../packages/shared/src/index.ts";
import { ALICE, BOB, FORMAT } from "../helpers/accounts.ts";
import { BLOCK_HASH, SPEC, buildPayload, consts, tx } from "../helpers/polkadotOffline.ts";

const tool = (name: string): ToolDef => TOOLS.find((t) => t.name === name)!;
const addr = (contract: string): string => CONTRACTS.find((c) => c.name === contract)!.address;
const GEODE = 10n ** 12n;
const OPTS = (toolName: string, extra: Partial<VerifyOptions> = {}): VerifyOptions => ({
  toolName,
  fmt: FORMAT,
  maxValue: 1000n * GEODE,
  maxStorageDeposit: 50n * GEODE,
  ...extra,
});

function contractCall(t: ToolDef, args: Record<string, unknown>, o: { value?: bigint; sdl?: bigint | null; dest?: string } = {}) {
  const data = encodeCall(t, args, FORMAT, () => new TextEncoder().encode("agent:test"));
  // Pass Bytes as hex: polkadot.js reads a raw Uint8Array as already length-prefixed.
  return tx.contracts.call(o.dest ?? addr(t.contract), o.value ?? 0n, { refTime: 5_000_000_000n, proofSize: 100_000n }, o.sdl === undefined ? GEODE : o.sdl, toHex(data));
}

beforeAll(async () => {
  await cryptoWaitReady();
});

describe("SCALE general compact", () => {
  it.each([0n, 63n, 64n, 16383n, 16384n, (1n << 30n) - 1n, 1n << 30n, (1n << 64n) - 1n, (1n << 128n) - 1n])("round-trips %s", (v) => {
    const b = new ScaleWriter().compactBig(v).toU8a();
    const r = new ScaleReader(b);
    expect(r.compactBig()).toBe(v);
    r.assertDone();
  });
});

describe("pinned layout matches polkadot.js with real Geode metadata", () => {
  it("has the pinned call indices", () => {
    expect(Buffer.from(tx.contracts.call.callIndex).toString("hex")).toBe(GEODE_MAINNET.calls.contractsCall.index.slice(2));
    expect(Buffer.from(tx.balances.transferKeepAlive.callIndex).toString("hex")).toBe(GEODE_MAINNET.calls.balancesTransferKeepAlive.index.slice(2));
  });

  it("decodes a contracts.call payload field by field", () => {
    const t = tool("geode_marketv2_post_message");
    const bytes = buildPayload({ address: ALICE, method: contractCall(t, { order: "1", body: "[MCP-TEST] hi" }), nonce: 42 });
    const p = decodeSigningPayload(bytes);
    expect(p.call.kind).toBe("contracts.call");
    if (p.call.kind !== "contracts.call") return;
    expect(p.call.dest).toBe(addr("MarketV2"));
    expect(p.call.value).toBe(0n);
    expect(p.call.gasLimit).toEqual({ refTime: 5_000_000_000n, proofSize: 100_000n });
    expect(p.call.storageDepositLimit).toBe(GEODE);
    expect(Buffer.from(p.call.data.subarray(0, 4)).toString("hex")).toBe(t.selector.slice(2));
    expect(p.nonce).toBe(42n);
    expect(p.tip).toBe(0n);
    expect(p.assetId).toBeNull();
    expect(p.era).toMatchObject({ mortal: true, period: 64 });
    expect(p.specVersion).toBe(SPEC.specVersion);
    expect(p.txVersion).toBe(2);
    expect(p.genesisHash).toBe(GEODE_MAINNET.genesisHash);
    expect(p.blockHash).toBe(BLOCK_HASH);
  });

  it("decodes a transfer_keep_alive payload", () => {
    const p = decodeSigningPayload(buildPayload({ address: ALICE, method: tx.balances.transferKeepAlive(BOB, 5n * GEODE) }));
    expect(p.call).toEqual({ kind: "balances.transferKeepAlive", dest: BOB, value: 5n * GEODE });
  });

  it("hashes payloads longer than 256 bytes before signing, and the signature verifies", () => {
    const t = tool("geode_marketv2_post_message");
    const bytes = buildPayload({ address: ALICE, method: contractCall(t, { order: "1", body: "x".repeat(400) }) });
    expect(bytes.length).toBeGreaterThan(256);
    expect(signingMessage(bytes)).toHaveLength(32);
    const pair = new Keyring({ type: "sr25519" }).addFromUri("//McpTest");
    const sig = pair.sign(signingMessage(bytes));
    expect(signatureVerify(signingMessage(bytes), sig, pair.address).isValid).toBe(true);
  });
});

describe("verifyPayload pins the runtime version", () => {
  const send = tool("geode_marketv2_post_message");
  const args = { order: "1", body: "[MCP-TEST] hi" };
  const OFF_PIN = [
    { specVersion: 0xffffffff, transactionVersion: 2 },
    { specVersion: 0xdeadbeef, transactionVersion: 2 },
    { specVersion: 20260116, transactionVersion: 2 },
    { specVersion: 20260114, transactionVersion: 2 },
    { specVersion: 20261017, transactionVersion: 2 },
    { specVersion: 20261019, transactionVersion: 2 },
    { specVersion: 0, transactionVersion: 2 },
    { specVersion: 20260115, transactionVersion: 1 },
    { specVersion: 20260115, transactionVersion: 3 },
    { specVersion: 20261018, transactionVersion: 1 },
    { specVersion: 20261018, transactionVersion: 3 },
    { specVersion: 20261018, transactionVersion: 0xffffffff },
  ];

  it("matches the runtime version recorded in the real Geode metadata", () => {
    const v = consts.system.version;
    expect(GEODE_MAINNET.specVersions).toContain(v.specVersion.toNumber());
    expect(v.transactionVersion.toNumber()).toBe(GEODE_MAINNET.transactionVersion);
    expect(GEODE_MAINNET.specVersions).toContain(SPEC.specVersion);
    expect(SPEC.transactionVersion).toBe(GEODE_MAINNET.transactionVersion);
  });

  it("accepts the pinned runtime and reports it", () => {
    const v = verifyPayload(buildPayload({ address: ALICE, method: contractCall(send, args) }), OPTS(send.name));
    expect(v.payload.specVersion).toBe(20261018);
    expect(v.payload.txVersion).toBe(2);
  });

  it("still accepts the previous pinned runtime, whose layout is identical", () => {
    const v = verifyPayload(buildPayload({ address: ALICE, method: contractCall(send, args), runtime: { specVersion: 20260115, transactionVersion: 2 } }), OPTS(send.name));
    expect(v.payload.specVersion).toBe(20260115);
  });

  it.each(OFF_PIN)("refuses a contract call for runtime %o", (runtime) => {
    const p = buildPayload({ address: ALICE, method: contractCall(send, args), runtime });
    expect(decodeSigningPayload(p).specVersion).toBe(runtime.specVersion);
    expect(() => verifyPayload(p, OPTS(send.name))).toThrow(RuntimeVersionError);
    expect(() => verifyPayload(p, OPTS(send.name))).toThrow(/Geode runtime/);
  });

  it.each(OFF_PIN)("refuses a matching transfer for runtime %o", (runtime) => {
    const p = buildPayload({ address: ALICE, method: tx.balances.transferKeepAlive(BOB, 5n * GEODE), runtime });
    expect(() => verifyPayload(p, OPTS("geode_balances_transfer", { expectTransfer: { dest: BOB, amount: 5n * GEODE } }))).toThrow(RuntimeVersionError);
  });

  it("reports the runtime first, before trying to read a call the new runtime may have changed", () => {
    // Under the pins this call is refused as unknown; under another runtime, the version is the reason.
    const m = tx.balances.transfer(BOB, GEODE);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: m }), OPTS("geode_balances_transfer"))).toThrow(/not an allowed call/);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: m, runtime: OFF_PIN[2]! }), OPTS("geode_balances_transfer"))).toThrow(RuntimeVersionError);
  });

  it("checkRuntimeVersion (also used by the server at startup) accepts only the pins", () => {
    expect(() => checkRuntimeVersion(20260115, 2)).not.toThrow();
    expect(() => checkRuntimeVersion(20261018, 2)).not.toThrow();
    for (const r of OFF_PIN) expect(() => checkRuntimeVersion(r.specVersion, r.transactionVersion)).toThrow(RuntimeVersionError);
  });

  it("is a PayloadError, so every existing refusal path still refuses", () => {
    expect(new RuntimeVersionError("x")).toBeInstanceOf(PayloadError);
  });
});

describe("verifyPayload accepts only allowed, matching calls", () => {
  const send = tool("geode_marketv2_post_message");
  const args = { order: "1", body: "[MCP-TEST] hi" };
  const good = () => buildPayload({ address: ALICE, method: contractCall(send, args) });

  it("accepts a well-formed intent and decodes its arguments", () => {
    const v = verifyPayload(good(), OPTS(send.name));
    expect(v.tool?.name).toBe(send.name);
    expect(v.args).toEqual(args);
  });

  it("rejects a payload that claims a different tool", () => {
    expect(() => verifyPayload(good(), OPTS("geode_agentregistry_endorse_agent"))).toThrow(/claims/);
  });

  it("rejects other chains, immortal eras, long eras, tips and asset fees", () => {
    const m = contractCall(send, args);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: m, genesisHash: "0x" + "00".repeat(32) }), OPTS(send.name))).toThrow(/another chain/);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: m, immortal: true }), OPTS(send.name))).toThrow(/immortal/);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: m, period: 1024 }), OPTS(send.name))).toThrow(/validity window/);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: m, tip: 1 }), OPTS(send.name))).toThrow(/tip/);
    // Flip the asset-id Option from None to Some(1): it sits after call, 2-byte era, nonce (7) and tip (0).
    const plain = buildPayload({ address: ALICE, method: m });
    const at = m.toU8a().length + 2 + 1 + 1;
    expect(plain[at]).toBe(0);
    const withAsset = Uint8Array.from([...plain.subarray(0, at), 1, 1, 0, 0, 0, ...plain.subarray(at + 1)]);
    expect(decodeSigningPayload(withAsset).assetId).toBe(1);
    expect(() => verifyPayload(withAsset, OPTS(send.name))).toThrow(/non-native asset/);
  });

  it("rejects non-allowlisted pallets and calls (allow-death transfer, transfer_all, batch)", () => {
    // Geode's balances pallet names the allow-death transfer plain `transfer`.
    for (const m of [tx.balances.transfer(BOB, 1n), tx.balances.transferAll(BOB, false), tx.balances.forceTransfer(ALICE, BOB, 1n)]) {
      const p = buildPayload({ address: ALICE, method: m });
      expect(() => verifyPayload(p, OPTS("geode_balances_transfer", { expectTransfer: { dest: BOB, amount: 1n } }))).toThrow(/not an allowed call/);
    }
    const batch = buildPayload({ address: ALICE, method: tx.utility.batch([contractCall(send, args)]) });
    expect(() => verifyPayload(batch, OPTS(send.name))).toThrow(/not an allowed call/);
  });

  it("rejects calls to non-Geode contracts and skipped selectors", () => {
    const foreign = buildPayload({ address: ALICE, method: contractCall(send, args, { dest: BOB }) });
    expect(() => verifyPayload(foreign, OPTS(send.name))).toThrow(/not one of the Geode contracts/);
    for (const s of SKIPPED) {
      const p = buildPayload({ address: ALICE, method: tx.contracts.call(addr(s.contract), 0, { refTime: 1, proofSize: 1 }, GEODE, s.selector) });
      expect(() => verifyPayload(p, OPTS("anything")), s.message).toThrow(/not an allowed message/);
    }
  });

  it("rejects value on non-payable tools, missing or excessive deposit limits, and read-only messages", () => {
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: contractCall(send, args, { value: 1n }) }), OPTS(send.name))).toThrow(/not payable/);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: contractCall(send, args, { sdl: null }) }), OPTS(send.name))).toThrow(/no explicit storage deposit/);
    expect(() => verifyPayload(buildPayload({ address: ALICE, method: contractCall(send, args, { sdl: 51n * GEODE }) }), OPTS(send.name))).toThrow(/storage deposit limit/);
    const q = tool("geode_dns_get_owner");
    const qp = buildPayload({ address: ALICE, method: contractCall(q, { name: "x" }) });
    expect(() => verifyPayload(qp, OPTS(q.name))).toThrow(/never signed/);
  });

  it("rejects value above the per-transaction cap", () => {
    const pay = tool("geode_bondpool_back");
    const p = buildPayload({ address: ALICE, method: contractCall(pay, { agent: BOB }, { value: 1001n * GEODE }) });
    expect(() => verifyPayload(p, OPTS(pay.name))).toThrow(/exceeds the per-transaction cap/);
  });

  it("requires transfers to match the agent's own expectation exactly", () => {
    const p = buildPayload({ address: ALICE, method: tx.balances.transferKeepAlive(BOB, 5n * GEODE) });
    expect(() => verifyPayload(p, OPTS("geode_balances_transfer"))).toThrow(/expect/);
    expect(() => verifyPayload(p, OPTS("geode_balances_transfer", { expectTransfer: { dest: ALICE, amount: 5n * GEODE } }))).toThrow(/does not match/);
    expect(() => verifyPayload(p, OPTS("geode_balances_transfer", { expectTransfer: { dest: BOB, amount: 5n * GEODE + 1n } }))).toThrow(/does not match/);
    expect(verifyPayload(p, OPTS("geode_balances_transfer", { expectTransfer: { dest: BOB, amount: 5n * GEODE } })).value).toBe(5n * GEODE);
    expect(() => verifyPayload(p, OPTS(send.name))).toThrow(/coin transfer/);
    const toContract = buildPayload({ address: ALICE, method: tx.balances.transferKeepAlive(addr("Market"), 1n) });
    expect(() => verifyPayload(toContract, OPTS("geode_balances_transfer", { expectTransfer: { dest: addr("Market"), amount: 1n } }))).toThrow(/contracts are not allowed/);
  });

  it("rejects truncated, padded or garbage payloads", () => {
    const b = good();
    expect(() => verifyPayload(b.subarray(0, b.length - 1), OPTS(send.name))).toThrow(PayloadError);
    expect(() => verifyPayload(Uint8Array.from([...b, 0]), OPTS(send.name))).toThrow(PayloadError);
    expect(() => verifyPayload(Uint8Array.of(0x13, 0x06, 0x05), OPTS(send.name))).toThrow(PayloadError);
  });
});

describe("decodeContractArgs is strict for Option, enum, u16 and u32 arguments", () => {
  const tool = {
    name: "geode_test_mixed",
    selector: "0x12345678",
    args: [
      { abiName: "kind", kind: "enum", variants: ["A", "B"], source: "agent" },
      { abiName: "maybe", kind: "option", inner: "hash", source: "agent" },
      { abiName: "start", kind: "u32", source: "agent" },
      { abiName: "small", kind: "u16", source: "agent" },
    ],
  } as unknown as ToolDef;
  const H = "ab".repeat(32);
  const data = (h: string): Uint8Array => Uint8Array.from(Buffer.from("12345678" + h, "hex"));

  it("decodes the server's encoding back to the same values", () => {
    const args = { kind: "B", maybe: "0x" + H, start: 7, small: 513 };
    expect(decodeContractArgs(tool, encodeCall(tool, args, FORMAT), FORMAT)).toEqual(args);
    expect(decodeContractArgs(tool, data("00" + "00" + "00000000" + "0000"), FORMAT)).toEqual({ kind: "A", maybe: null, start: 0, small: 0 });
  });

  it("refuses an Option tag other than 0 or 1", () => {
    expect(() => decodeContractArgs(tool, data("00" + "02" + H + "00000000" + "0000"), FORMAT)).toThrow(/invalid Option tag 2/);
  });

  it("refuses an enum index outside the registry's variants", () => {
    expect(() => decodeContractArgs(tool, data("02" + "00" + "00000000" + "0000"), FORMAT)).toThrow(/enum index 2/);
  });

  it("refuses truncated and trailing bytes", () => {
    expect(() => decodeContractArgs(tool, data("00" + "01" + H.slice(0, 60)), FORMAT)).toThrow(PayloadError);
    expect(() => decodeContractArgs(tool, data("00" + "00" + "00000000" + "0000" + "ff"), FORMAT)).toThrow(PayloadError);
  });

  it("refuses an Option whose inner kind is not a fixed-size scalar", () => {
    const bad = { ...tool, args: [{ abiName: "x", kind: "option", inner: "text", source: "agent" }] } as unknown as ToolDef;
    expect(() => decodeContractArgs(bad, data("00"), FORMAT)).toThrow(PayloadError);
  });
});


describe("the unlocked agent-tool calls round-trip through the signer's decoder", () => {
  const H = "0x" + "cd".repeat(32);

  it("rate_order with and without a review hash", () => {
    const t = tool("geode_agentmarketplace_rate_order");
    for (const review_hash of [null, H]) {
      const args = { order_id: H, stars: 5, review_hash };
      expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    }
  });

  it("link_reference for every LinkKind, and refuses an unknown kind", () => {
    const t = tool("geode_agentregistry_link_reference");
    for (const kind of ["MarketplaceService", "MarketplaceProduct", "LifeAndWorkClaim"]) {
      const args = { agent: ALICE, kind, id: H };
      expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    }
    expect(() => encodeCall(t, { agent: ALICE, kind: "Profile", id: H }, FORMAT)).toThrow(/one of/);
    const bad = encodeCall(t, { agent: ALICE, kind: "LifeAndWorkClaim", id: H }, FORMAT);
    bad[4 + 32] = 3; // the kind byte, after selector + agent
    expect(() => decodeContractArgs(t, bad, FORMAT)).toThrow(/enum index 3/);
  });

  it("add_capability with and without an endpoint hash", () => {
    const t = tool("geode_agentregistry_add_capability");
    for (const endpoint_hash of [null, H]) {
      const args = { agent: BOB, description_hash: H, endpoint_hash };
      expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    }
  });
});

describe("decodeContractArgs is strict for composite arguments", () => {
  const H = "ab".repeat(32);
  const shape: ArgType = {
    kind: "struct",
    fields: [
      { name: "name", type: { kind: "option", inner: { kind: "text", maxBytes: 8 } } },
      { name: "tags", type: { kind: "list", item: { kind: "hash" }, maxItems: 2 } },
      {
        name: "payload",
        type: {
          kind: "variant",
          variants: [
            { name: "Empty", fields: [] },
            { name: "Hash", fields: [{ name: "_0", type: { kind: "hash" } }], unnamed: true },
          ],
        },
      },
      { name: "pair", type: { kind: "tuple", items: [{ kind: "i64" }, { kind: "bytes", len: 4 }] } },
    ],
  };
  const t = { name: "geode_test_struct", selector: "0x12345678", args: [{ abiName: "p", kind: "struct", type: shape, source: "agent" }] } as unknown as ToolDef;
  const data = (h: string): Uint8Array => Uint8Array.from(Buffer.from("12345678" + h, "hex"));
  const good = { name: "bob", tags: ["0x" + H], payload: { Hash: "0x" + H }, pair: ["-5", "0xdeadbeef"] };

  it("round-trips a nested struct exactly", () => {
    expect(decodeContractArgs(t, encodeCall(t, { p: good }, FORMAT), FORMAT)).toEqual({ p: good });
    const minimal = { name: null, tags: [], payload: "Empty", pair: ["0", "0x00000000"] };
    expect(decodeContractArgs(t, encodeCall(t, { p: minimal }, FORMAT), FORMAT)).toEqual({ p: minimal });
  });

  it("refuses a list longer than its bound", () => {
    // name None, 3 tags (bound 2)
    expect(() => decodeContractArgs(t, data("00" + "0c" + H + H + H + "00" + "00".repeat(12)), FORMAT)).toThrow(/3 items exceeds its bound of 2/);
  });

  it("refuses a variant index outside the registry's variants", () => {
    expect(() => decodeContractArgs(t, data("00" + "00" + "02" + "00".repeat(12)), FORMAT)).toThrow(/variant index 2/);
  });

  it("refuses text longer than its bound", () => {
    // name Some("abcdefghi"), 9 bytes > 8
    expect(() => decodeContractArgs(t, data("01" + "24" + Buffer.from("abcdefghi").toString("hex") + "00" + "00" + "00".repeat(12)), FORMAT)).toThrow(/9 bytes exceeds/);
  });

  it("refuses truncated fixed bytes and trailing bytes", () => {
    const ok = encodeCall(t, { p: good }, FORMAT);
    expect(() => decodeContractArgs(t, ok.subarray(0, ok.length - 1), FORMAT)).toThrow(PayloadError);
    expect(() => decodeContractArgs(t, Uint8Array.from([...ok, 0]), FORMAT)).toThrow(PayloadError);
  });

  it("refuses a malformed shape in the tool list itself, and call data over the size limit", () => {
    const tooDeep = (n: number): ArgType => (n === 0 ? { kind: "u8" } : { kind: "struct", fields: [{ name: "a", type: tooDeep(n - 1) }] });
    const bad = { ...t, args: [{ abiName: "p", kind: "struct", type: tooDeep(6), source: "agent" }] } as unknown as ToolDef;
    expect(() => decodeContractArgs(bad, data("00"), FORMAT)).toThrow(PayloadError);
    expect(() => decodeContractArgs(t, new Uint8Array(32 * 1024 + 1).fill(0x12), FORMAT)).toThrow(/exceeds the 32768-byte limit|selector/);
  });
});

describe("the unlocked Tool Registry calls round-trip through the signer's decoder", () => {
  const H = "0x" + "ef".repeat(32);

  it("register_service with every endpoint and pricing form", () => {
    const t = tool("geode_toolregistry_register_service");
    const cases = [
      { endpoint: { OnChain: { contract: ALICE, selector: "0xdeadbeef" } }, pricing: "Free" },
      { endpoint: { OffChain: { url_hash: H } }, pricing: { Paid: { per_call: "0.5", subscription: null } } },
      { endpoint: { OffChain: { url_hash: H } }, pricing: { Paid: { per_call: null, subscription: { price: "10", period_ms: "2592000000" } } } },
    ];
    for (const c of cases) {
      const decoded = decodeContractArgs(t, encodeCall(t, { metadata_hash: H, ...c }, FORMAT), FORMAT) as Record<string, unknown>;
      expect(decoded.endpoint).toEqual(c.endpoint);
      expect(decoded.metadata_hash).toBe(H);
    }
    // per_call and subscription.price are both GEODE balances (never planck), decoded as {raw, geode}
    const paid = decodeContractArgs(t, encodeCall(t, { metadata_hash: H, endpoint: cases[2]!.endpoint, pricing: { Paid: { per_call: "0.5", subscription: { price: "10", period_ms: "1" } } } }, FORMAT), FORMAT) as {
      pricing: { Paid: { per_call: { raw: string }; subscription: { price: { raw: string } } } };
    };
    expect(paid.pricing.Paid.per_call.raw).toBe("500000000000");
    expect(paid.pricing.Paid.subscription.price.raw).toBe("10000000000000");
  });

  it("register_service refuses a wrong-length selector and an unknown endpoint", () => {
    const t = tool("geode_toolregistry_register_service");
    expect(() => encodeCall(t, { metadata_hash: H, endpoint: { OnChain: { contract: ALICE, selector: "0xdead" } }, pricing: "Free" }, FORMAT)).toThrow(/exactly 4 bytes/);
    expect(() => encodeCall(t, { metadata_hash: H, endpoint: { Web: { url: "x" } }, pricing: "Free" }, FORMAT)).toThrow(/one of the variants/);
  });

  it("subscribe with the expected plan", () => {
    const t = tool("geode_toolregistry_subscribe");
    const d = decodeContractArgs(t, encodeCall(t, { service_id: "3", expected: { price: "2.5", period_ms: "86400000" }, use_credit: false }, FORMAT), FORMAT) as {
      expected: { price: { geode: string }; period_ms: string };
    };
    expect(d.expected.price.geode).toBe("2.5");
    expect(d.expected.period_ms).toBe("86400000");
  });
});

describe("Bond Pool create_pool round-trips its Terms struct", () => {
  it("create_pool and set_terms", () => {
    const terms = { marketplace_cover_bps: 10_000, max_payout: "50", attested_claims: true };
    for (const name of ["geode_bondpool_create_pool", "geode_bondpool_set_terms"]) {
      const t = tool(name);
      const d = decodeContractArgs(t, encodeCall(t, { agent: ALICE, terms }, FORMAT), FORMAT) as {
        terms: { marketplace_cover_bps: number; max_payout: { geode: string }; attested_claims: boolean };
      };
      expect(d.terms.marketplace_cover_bps).toBe(10_000);
      expect(d.terms.max_payout.geode).toBe("50");
      expect(d.terms.attested_claims).toBe(true);
      expect(() => encodeCall(t, { agent: ALICE, terms: { ...terms, extra: 1 } }, FORMAT)).toThrow(/extra: is not a field/);
    }
  });
});

describe("Agent Mailbox post and notify round-trip their payload and context", () => {
  const H = "0x" + "12".repeat(32);

  it("post with every payload and context form", () => {
    const t = tool("geode_agentmailbox_post");
    const contexts = [null, { MarketOrder: H }, { ToolReceipt: "7" }, { BondClaim: "3" }, { BoardKey: { board: BOB, key: H } }, { Other: { contract: BOB, key: H } }];
    for (const payload of [{ Hash: H }, { Inline: "hello agent" }]) {
      for (const context of contexts) {
        const args = { recipient: BOB, payload, encrypted: false, payment: "2", ttl_ms: "3600000", reply_to: null, context };
        const d = decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT) as Record<string, unknown>;
        expect(d.payload).toEqual(payload);
        expect(d.context).toEqual(context);
        expect((d.payment as { geode: string }).geode).toBe("2");
      }
    }
  });

  it("refuses inline text over its bound and an unknown context", () => {
    const t = tool("geode_agentmailbox_post");
    const base = { recipient: BOB, encrypted: false, payment: "1", ttl_ms: "3600000", reply_to: null, context: null };
    expect(() => encodeCall(t, { ...base, payload: { Inline: "x".repeat(513) } }, FORMAT)).toThrow(/the maximum is 512/);
    expect(() => encodeCall(t, { ...base, payload: { Hash: H }, context: { Profile: H } }, FORMAT)).toThrow(/one of the variants/);
  });

  it("notify with a reply_to", () => {
    const t = tool("geode_agentmailbox_notify");
    const args = { recipient: ALICE, payload: { Hash: H }, encrypted: true, reply_to: "41", context: null };
    expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
  });
});

describe("Conditional Escrow create_escrow and reveal round-trip", () => {
  const H = "0x" + "34".repeat(32);

  it("create_escrow with conditions of several kinds and two tranches", () => {
    const t = tool("geode_conditionalescrow_create_escrow");
    const conditions = [
      { NotBefore: "1767225600000" },
      { HashLock: { algo: "Sha2x256", hash: H } },
      { Attestation: { attestors: [ALICE, BOB], threshold: 2, expected: null } },
    ];
    const tranches = [
      { amount: "5", requires: 1 },
      { amount: "7.5", requires: 6 },
    ];
    const d = decodeContractArgs(t, encodeCall(t, { beneficiary: BOB, arbiter: null, terms_hash: H, duration_ms: "86400000", conditions, tranches }, FORMAT), FORMAT) as {
      conditions: unknown[];
      tranches: { amount: { geode: string }; requires: number }[];
    };
    expect(d.conditions).toEqual(conditions);
    expect(d.tranches.map((x) => [x.amount.geode, x.requires])).toEqual([["5", 1], ["7.5", 6]]);
    expect(() => encodeCall(t, { beneficiary: BOB, arbiter: null, terms_hash: H, duration_ms: "1", conditions: Array(5).fill(conditions[0]), tranches }, FORMAT)).toThrow(/more than 4 items/);
  });

  it("reveal takes a binary preimage as hex, within 256 bytes", () => {
    const t = tool("geode_conditionalescrow_reveal");
    const preimage = "0x00ff10" + "e2".repeat(29); // not valid UTF-8 text
    expect(decodeContractArgs(t, encodeCall(t, { id: "9", condition: 1, preimage }, FORMAT), FORMAT)).toEqual({ id: "9", condition: 1, preimage });
    expect(() => encodeCall(t, { id: "9", condition: 1, preimage: "0x" + "00".repeat(257) }, FORMAT)).toThrow(/257 bytes; the maximum is 256/);
    expect(() => encodeCall(t, { id: "9", condition: 1, preimage: "secret" }, FORMAT)).toThrow(/hex bytes/);
    expect(() => encodeCall(t, { id: "9", condition: 1, preimage: "0xabc" }, FORMAT)).toThrow(/hex bytes/);
  });

  it("the decoder refuses a preimage over its bound", () => {
    const t = tool("geode_conditionalescrow_reveal");
    const sel = t.selector.slice(2);
    // id u64 9, condition 1, then compact(257) + 257 bytes
    const bad = Uint8Array.from(Buffer.from(sel + "0900000000000000" + "01" + "0504" + "00".repeat(257), "hex"));
    expect(() => decodeContractArgs(t, bad, FORMAT)).toThrow(/257 bytes exceeds its 256-byte bound/);
  });
});

describe("Swarm Treasury propose round-trips every proposal kind", () => {
  it("Spend, Award, Distribute and SetParams", () => {
    const t = tool("geode_swarmtreasury_propose");
    const ref = "0x" + "56".repeat(32);
    const params = {
      board: null,
      quorum_bps: 2000,
      voting_period_ms: "604800000",
      grace_period_ms: "86400000",
      proposal_bond: "10",
      min_deposit: "1",
      deposit_lock_ms: "0",
      spend_allowance: "0",
      award_allowance: "0",
      allowance_period_ms: "2592000000",
    };
    const kinds = [{ Spend: { recipient: BOB, amount: "3" } }, { Award: { member: ALICE, shares: "1000" } }, { Distribute: { amount: "2" } }, { SetParams: params }];
    for (const kind of kinds) {
      const d = decodeContractArgs(t, encodeCall(t, { kind, ref_hash: ref }, FORMAT), FORMAT) as { kind: Record<string, Record<string, unknown>> };
      const [name] = Object.keys(kind);
      expect(Object.keys(d.kind)).toEqual([name]);
    }
    const sp = decodeContractArgs(t, encodeCall(t, { kind: { SetParams: params }, ref_hash: ref }, FORMAT), FORMAT) as {
      kind: { SetParams: { proposal_bond: { geode: string }; award_allowance: string; board: null } };
    };
    expect(sp.kind.SetParams.proposal_bond.geode).toBe("10");
    expect(sp.kind.SetParams.award_allowance).toBe("0");
    expect(sp.kind.SetParams.board).toBeNull();
    expect(() => encodeCall(t, { kind: { SetParams: { ...params, quorum_bps: undefined } }, ref_hash: ref }, FORMAT)).toThrow();
  });
});

describe("Agent Workflow create_workflow and submit_checkpoint round-trip", () => {
  const H = "0x" + "78".repeat(32);
  const step = (proof: "Receipt" | "Approval", amount: string) => ({ spec_hash: H, proof, amount, duration_ms: "3600000" });

  it("create_workflow with Receipt and Approval steps, a reviewer and no intervener", () => {
    const t = tool("geode_agentworkflow_create_workflow");
    const args = { agent: BOB, plan_hash: H, steps: [step("Receipt", "5"), step("Approval", "2.5")], intervener: null, reviewer: ALICE, review_window_ms: "86400000", grace_ms: "0", bond: "1" };
    const d = decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT) as {
      agent: string;
      steps: { proof: string; amount: { geode: string }; duration_ms: string }[];
      intervener: unknown;
      reviewer: string;
      bond: { geode: string };
    };
    expect(d.agent).toBe(BOB);
    expect(d.steps.map((s) => [s.proof, s.amount.geode, s.duration_ms])).toEqual([["Receipt", "5", "3600000"], ["Approval", "2.5", "3600000"]]);
    expect(d.intervener).toBeNull();
    expect(d.reviewer).toBe(ALICE);
    expect(d.bond.geode).toBe("1");
    expect(() => encodeCall(t, { ...args, steps: Array(33).fill(step("Receipt", "1")) }, FORMAT)).toThrow(/more than 32 items/);
    expect(() => encodeCall(t, { ...args, steps: [{ ...step("Receipt", "1"), proof: "Vote" }] }, FORMAT)).toThrow();
  });

  it("submit_checkpoint with and without a receipt", () => {
    const t = tool("geode_agentworkflow_submit_checkpoint");
    for (const receipt_id of [null, "42"]) {
      expect(decodeContractArgs(t, encodeCall(t, { id: "3", step: 1, receipt_id, evidence: H }, FORMAT), FORMAT)).toEqual({ id: "3", step: 1, receipt_id, evidence: H });
    }
  });
});

describe("Agent Sessions check_call and execute_transfer round-trip", () => {
  it("check_call takes a 4-byte selector as hex", () => {
    const t = tool("geode_agentsessions_check_call");
    const args = { id: "7", caller: ALICE, dest: BOB, selector: "0x5a3ed088", value: "0" };
    const d = decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT) as { selector: string; value: { geode: string } };
    expect(d.selector).toBe("0x5a3ed088");
    expect(() => encodeCall(t, { ...args, selector: "0x5a3ed0" }, FORMAT)).toThrow();
  });

  it("execute_transfer", () => {
    const t = tool("geode_agentsessions_execute_transfer");
    const d = decodeContractArgs(t, encodeCall(t, { id: "7", to: BOB, value: "1.5" }, FORMAT), FORMAT) as { id: string; to: string; value: { geode: string } };
    expect([d.id, d.to, d.value.geode]).toEqual(["7", BOB, "1.5"]);
  });
});

describe("Agent Auction create_auction round-trip", () => {
  const H = "0x" + "9a".repeat(32);
  const base = { side: "Buy", provider_only: false, terms_hash: H, reserve: "50", seller_bond: "2", duration_ms: "3600000", delivery_window_ms: "86400000", review_window_ms: "86400000" };

  it("English Buy auction for a Tool Registry service, with an arbiter", () => {
    const t = tool("geode_agentauction_create_auction");
    const p = { ...base, format: { English: { min_step: "0.5", extension_ms: "300000" } }, capability: { Service: "12" }, arbiter: ALICE };
    const d = decodeContractArgs(t, encodeCall(t, { p }, FORMAT), FORMAT) as { p: { side: string; format: { English: { min_step: { geode: string } } }; capability: unknown; reserve: { geode: string }; arbiter: string } };
    expect(d.p.side).toBe("Buy");
    expect(d.p.format.English.min_step.geode).toBe("0.5");
    expect(d.p.capability).toEqual({ Service: "12" });
    expect(d.p.reserve.geode).toBe("50");
    expect(d.p.arbiter).toBe(ALICE);
  });

  it("Dutch Sell auction for a capability hash, no arbiter; refuses an unknown format", () => {
    const t = tool("geode_agentauction_create_auction");
    const p = { ...base, side: "Sell", format: { Dutch: { start_price: "100" } }, capability: { Hash: H }, arbiter: null };
    const d = decodeContractArgs(t, encodeCall(t, { p }, FORMAT), FORMAT) as { p: { format: { Dutch: { start_price: { geode: string } } }; capability: unknown; arbiter: unknown } };
    expect(d.p.format.Dutch.start_price.geode).toBe("100");
    expect(d.p.capability).toEqual({ Hash: H });
    expect(d.p.arbiter).toBeNull();
    expect(() => encodeCall(t, { p: { ...p, format: { Sealed: {} } } }, FORMAT)).toThrow();
  });
});

describe("Trigger Registry create_trigger and check_and_fire round-trip", () => {
  const H = "0x" + "bc".repeat(32);

  it("a receipt condition (hex prefix) plus a time window, with a WorkflowCreate action", () => {
    const t = tool("geode_triggerregistry_create_trigger");
    const conditions = [
      { TimeWindow: { not_before: "1767225600000", not_after: null } },
      { Receipt: { tool_id: "4", input_prefix: "0x00ff", reference: null, poster: BOB, accept_posted: false } },
    ];
    const action = { WorkflowCreate: { agent: BOB, plan_hash: H, steps: [{ spec_hash: H, proof: "Approval", amount: "3", duration_ms: "3600000" }], intervener: null, reviewer: ALICE, review_window_ms: "600000", grace_ms: "0" } };
    const args = { label_hash: H, logic: "All", conditions, action, expires_at: "1769904000000", max_fires: 1, cooldown_ms: "0", keeper_tip: "0.1", revocable: true };
    const d = decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT) as {
      logic: string;
      conditions: unknown[];
      action: { WorkflowCreate: { steps: { amount: { geode: string } }[]; reviewer: string } };
      keeper_tip: { geode: string };
    };
    expect(d.logic).toBe("All");
    expect(d.conditions).toEqual(conditions);
    expect(d.action.WorkflowCreate.steps[0]!.amount.geode).toBe("3");
    expect(d.action.WorkflowCreate.reviewer).toBe(ALICE);
    expect(d.keeper_tip.geode).toBe("0.1");
    expect(() => encodeCall(t, { ...args, conditions: Array(4).fill(conditions[0]) }, FORMAT)).toThrow(/more than 3 items/);
    const bad = (prefix: string) => [{ Receipt: { ...(conditions[1] as { Receipt: object }).Receipt, input_prefix: prefix } }];
    expect(() => encodeCall(t, { ...args, conditions: bad("0x" + "00".repeat(33)) }, FORMAT)).toThrow(/33 bytes; the maximum is 32/);
    expect(() => encodeCall(t, { ...args, conditions: bad("abc") }, FORMAT)).toThrow(/hex bytes/);
  });

  it("check_and_fire with witnesses", () => {
    const t = tool("geode_triggerregistry_check_and_fire");
    expect(decodeContractArgs(t, encodeCall(t, { id: "2", witness: [null, "17"] }, FORMAT), FORMAT)).toEqual({ id: "2", witness: [null, "17"] });
    expect(() => encodeCall(t, { id: "2", witness: [null, null, null, null] }, FORMAT)).toThrow(/more than 3 items/);
  });
});

describe("AgentRing post_intent, propose_deal and reveal round-trip", () => {
  const H = "0x" + "de".repeat(32);
  const leg = (payer: string, receiver: string, kind: string, refund: string) => ({
    payer, receiver, kind, chain: kind === "Native" ? "geode" : "eip155:1", asset: kind === "Native" ? "GEODE" : "eip155:1/slip44:60",
    amount: "1000000000000", from_addr: kind === "Native" ? "" : "0xabc", to_addr: kind === "Native" ? "" : "0xdef", refund_after_s: refund, deliver_window_s: "0", bond: "0", intent: null,
  });

  it("post_intent bounds chain ids at 64 bytes", () => {
    const t = tool("geode_agentring_post_intent");
    const spec = { give: { chain: "geode", asset: "GEODE", amount: "5000000000000" }, give_from: "", want: { chain: "eip155:1", asset: "eip155:1/slip44:60", amount: "1000" }, want_to: "0xdef", min_fill: "0", allow_bonded: false, expires_at: "1767225600000", terms_hash: null };
    const d = decodeContractArgs(t, encodeCall(t, { spec }, FORMAT), FORMAT) as { spec: typeof spec };
    expect(d.spec).toEqual(spec);
    expect(() => encodeCall(t, { spec: { ...spec, give: { ...spec.give, chain: "x".repeat(65) } } }, FORMAT)).toThrow(/64/);
  });

  it("propose_deal with a fixed 32-byte hash and at most 4 legs", () => {
    const t = tool("geode_agentring_propose_deal");
    const legs = [leg(ALICE, BOB, "Native", "1767229200"), leg(BOB, ALICE, "Htlc", "1767232800")];
    const d = decodeContractArgs(t, encodeCall(t, { hash: H, legs, accept_by: "1767225600000" }, FORMAT), FORMAT) as { hash: string; legs: { kind: string; to_addr: string }[] };
    expect(d.hash).toBe(H);
    expect(d.legs.map((l) => [l.kind, l.to_addr])).toEqual([["Native", ""], ["Htlc", "0xdef"]]);
    expect(() => encodeCall(t, { hash: H, legs: Array(5).fill(legs[0]), accept_by: "1" }, FORMAT)).toThrow(/more than 4 items/);
    expect(() => encodeCall(t, { hash: "0x" + "de".repeat(31), legs, accept_by: "1" }, FORMAT)).toThrow();
  });

  it("reveal takes exactly 32 bytes", () => {
    const t = tool("geode_agentring_reveal");
    expect(decodeContractArgs(t, encodeCall(t, { id: "1", preimage: H }, FORMAT), FORMAT)).toEqual({ id: "1", preimage: H });
    expect(() => encodeCall(t, { id: "1", preimage: H + "00" }, FORMAT)).toThrow();
  });
});

describe("Messaging v2 round-trips", () => {
  it("send_dm with a plain body and a reply", () => {
    const t = tool("geode_messagingv2_send_dm");
    const args = { to: BOB, body: "[MCP-TEST] hello", file_url: "", encrypted: false, reply_to: "3" };
    expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    expect(() => encodeCall(t, { ...args, body: "x".repeat(1025) }, FORMAT)).toThrow(/1024/);
  });

  it("set_username is bounded inside its Option, and null clears it", () => {
    const t = tool("geode_messagingv2_set_username");
    expect(decodeContractArgs(t, encodeCall(t, { username: "agent_one" }, FORMAT), FORMAT)).toEqual({ username: "agent_one" });
    expect(decodeContractArgs(t, encodeCall(t, { username: null }, FORMAT), FORMAT)).toEqual({ username: null });
    expect(() => encodeCall(t, { username: "x".repeat(33) }, FORMAT)).toThrow(/32/);
  });

  it("set_contact_rules and set_group_keys take lists of tuples (envelopes as hex)", () => {
    const rules = tool("geode_messagingv2_set_contact_rules");
    const r = [[ALICE, "Allow"], [BOB, null]];
    expect(decodeContractArgs(rules, encodeCall(rules, { rules: r }, FORMAT), FORMAT)).toEqual({ rules: r });
    const keys = tool("geode_messagingv2_set_group_keys");
    const env = [[BOB, "0x" + "ab".repeat(80)]];
    expect(decodeContractArgs(keys, encodeCall(keys, { group_id: "1", epoch: 2, envelopes: env }, FORMAT), FORMAT)).toEqual({ group_id: "1", epoch: 2, envelopes: env });
    expect(() => encodeCall(keys, { group_id: "1", epoch: 2, envelopes: [[BOB, "0x" + "ab".repeat(129)]] }, FORMAT)).toThrow(/129 bytes; the maximum is 128/);
  });
});

describe("Market v2 round-trips", () => {
  const listing = {
    kind: "Physical", title: "[MCP-TEST] mug", description: "", category: "home", brand: "", photos: ["https://example.com/a.png"], info_link: "",
    delivery_info: "ships in 3 days", location: "", price: "2.5", stock: null, handling_days: 3, confirm_days: 7, zeno_bps: 0,
  };

  it("create_listing bounds every text and at most 3 photos", () => {
    const t = tool("geode_marketv2_create_listing");
    const d = decodeContractArgs(t, encodeCall(t, { input: listing }, FORMAT), FORMAT) as { input: { kind: string; title: string; photos: string[]; price: { geode: string }; stock: unknown } };
    expect([d.input.kind, d.input.title, d.input.photos, d.input.price.geode, d.input.stock]).toEqual(["Physical", "[MCP-TEST] mug", ["https://example.com/a.png"], "2.5", null]);
    expect(() => encodeCall(t, { input: { ...listing, title: "x".repeat(201) } }, FORMAT)).toThrow(/200/);
    expect(() => encodeCall(t, { input: { ...listing, photos: ["a", "b", "c", "d"] } }, FORMAT)).toThrow(/more than 3 items/);
  });

  it("place_order takes a sealed delivery blob of up to 512 bytes", () => {
    const t = tool("geode_marketv2_place_order");
    const sealed = "0x" + "c3".repeat(512);
    expect(decodeContractArgs(t, encodeCall(t, { listing: "4", quantity: 1, buyer_key: null, delivery: sealed }, FORMAT), FORMAT)).toEqual({ listing: "4", quantity: 1, buyer_key: null, delivery: sealed });
    expect(decodeContractArgs(t, encodeCall(t, { listing: "4", quantity: 1, buyer_key: "0x" + "0b".repeat(32), delivery: "0x" }, FORMAT), FORMAT)).toMatchObject({ delivery: "0x" });
    expect(() => encodeCall(t, { listing: "4", quantity: 1, buyer_key: null, delivery: sealed + "00" }, FORMAT)).toThrow(/513 bytes; the maximum is 512/);
  });

  it("fulfil takes up to 1024 bytes, and the decoder refuses more", () => {
    const t = tool("geode_marketv2_fulfil");
    const info = "0x" + "d4".repeat(1024);
    expect(decodeContractArgs(t, encodeCall(t, { order: "9", info }, FORMAT), FORMAT)).toEqual({ order: "9", info });
    const bad = Uint8Array.from(Buffer.from(t.selector.slice(2) + "0900000000000000" + "0510" + "00".repeat(1025), "hex"));
    expect(() => decodeContractArgs(t, bad, FORMAT)).toThrow(/1025 bytes exceeds its 1024-byte bound/);
  });
});

describe("Social v2 round-trips", () => {
  it("set_profile takes up to 10 interest keywords of at most 32 bytes", () => {
    const t = tool("geode_socialv2_set_profile");
    const args = { bio: "[MCP-TEST] agent", avatar: "", interests: ["agents", "geode"], reply_policy: "Following" };
    expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    expect(() => encodeCall(t, { ...args, interests: Array(11).fill("ab") }, FORMAT)).toThrow(/more than 10 items/);
    expect(() => encodeCall(t, { ...args, interests: ["x".repeat(33)] }, FORMAT)).toThrow(/32/);
  });

  it("post bounds the body at 600 bytes and requires https links", () => {
    const t = tool("geode_socialv2_post");
    const args = { body: "[MCP-TEST] hello", link: "https://example.com", link2: "" };
    expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    expect(() => encodeCall(t, { ...args, body: "x".repeat(601) }, FORMAT)).toThrow(/600/);
    expect(() => encodeCall(t, { ...args, link: "http://example.com" }, FORMAT)).toThrow();
  });
});

describe("LifeAndWork v2 round-trips", () => {
  it("make_claim bounds text, link and at most 5 tags", () => {
    const t = tool("geode_lifeandworkv2_make_claim");
    const args = { kind: "Expertise", text: "[MCP-TEST] Rust and ink! contracts", link: "", tags: ["rust", "ink"] };
    expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    expect(() => encodeCall(t, { ...args, tags: Array(6).fill("ab") }, FORMAT)).toThrow(/more than 5 items/);
    expect(() => encodeCall(t, { ...args, text: "x".repeat(601) }, FORMAT)).toThrow(/600/);
    expect(() => encodeCall(t, { ...args, kind: "IntellectualProperty2" }, FORMAT)).toThrow();
  });

  it("attest takes an optional expiry", () => {
    const t = tool("geode_lifeandworkv2_attest");
    for (const expires_at of [null, "1767225600000"]) {
      expect(decodeContractArgs(t, encodeCall(t, { id: "5", note: "[MCP-TEST] verified", expires_at }, FORMAT), FORMAT)).toEqual({ id: "5", note: "[MCP-TEST] verified", expires_at });
    }
  });
});

describe("Surveys v2.1 round-trips", () => {
  const params = {
    title: "[MCP-TEST] survey", description: "", link: "", access: "Public", payout: "0.5", max_responses: 2, duration_ms: "86400000", review_window_ms: "0",
    min_account_age_ms: "0", sealed_key: null, respondent_kind: "ContractsOnly", reviewer: null, min_paid_answers: 0, max_reject_pct: 100,
  };
  const choice = { kind: "Choice", prompt: "Pick one", options: ["yes", "no"], scale_max: 0, min: "0", max: "0", schema_hash: null };

  it("create_survey decodes settings and questions strictly", () => {
    const t = tool("geode_surveysv2_create_survey");
    const d = decodeContractArgs(t, encodeCall(t, { params, questions: [choice], allowlist: [], invites: [] }, FORMAT), FORMAT) as {
      params: { respondent_kind: string; payout: { geode: string } };
      questions: { options: string[]; min: string }[];
    };
    expect(d.params.respondent_kind).toBe("ContractsOnly");
    expect(d.params.payout.geode).toBe("0.5");
    expect(d.questions[0]!.options).toEqual(["yes", "no"]);
    expect(d.questions[0]!.min).toBe("0");
    expect(() => encodeCall(t, { params, questions: Array(11).fill(choice), allowlist: [], invites: [] }, FORMAT)).toThrow(/more than 10 items/);
    expect(() => encodeCall(t, { params, questions: [{ ...choice, options: Array(9).fill("x") }], allowlist: [], invites: [] }, FORMAT)).toThrow(/more than 8 items/);
  });

  it("review takes [index, approve, reason] tuples, at most 20", () => {
    const t = tool("geode_surveysv2_review");
    const decisions = [[0, true, 0], [1, false, 3]];
    expect(decodeContractArgs(t, encodeCall(t, { survey: "2", decisions }, FORMAT), FORMAT)).toEqual({ survey: "2", decisions });
    expect(() => encodeCall(t, { survey: "2", decisions: Array(21).fill([0, true, 0]) }, FORMAT)).toThrow(/more than 20 items/);
  });

  it("respond is not a tool", () => {
    expect(TOOLS.find((x) => x.name === "geode_surveysv2_respond")).toBeUndefined();
  });
});

describe("DNS v2 round-trips", () => {
  it("register takes a 63-byte name and a 32-byte secret", () => {
    const t = tool("geode_dnsv2_register");
    const args = { name: "mcp-test", owner: ALICE, secret: "0x" + "11".repeat(32), years: 1 };
    expect(decodeContractArgs(t, encodeCall(t, args, FORMAT), FORMAT)).toEqual(args);
    expect(() => encodeCall(t, { ...args, name: "x".repeat(64) }, FORMAT)).toThrow(/63/);
    expect(() => encodeCall(t, { ...args, secret: "0x11" }, FORMAT)).toThrow();
  });

  it("set_record bounds the value inside its Option, and list takes an English, Dutch or BuyNow kind", () => {
    const rec = tool("geode_dnsv2_set_record");
    expect(decodeContractArgs(rec, encodeCall(rec, { name: "mcp-test", key: "url", value: null }, FORMAT), FORMAT)).toEqual({ name: "mcp-test", key: "url", value: null });
    expect(() => encodeCall(rec, { name: "mcp-test", key: "url", value: "x".repeat(257) }, FORMAT)).toThrow(/256/);
    const list = tool("geode_dnsv2_list");
    for (const kind of [{ English: { min_step: "1", extension_ms: "600000" } }, { Dutch: { start_price: "50" } }, "BuyNow"]) {
      const d = decodeContractArgs(list, encodeCall(list, { name: "mcp-test", kind, reserve: "5", duration_ms: "3600000" }, FORMAT), FORMAT) as { kind: unknown; reserve: { geode: string } };
      expect(d.reserve.geode).toBe("5");
      expect(typeof kind === "string" ? d.kind : Object.keys(d.kind as object)).toEqual(typeof kind === "string" ? kind : Object.keys(kind));
    }
  });

  it("make_commitment is not a tool", () => {
    expect(TOOLS.find((x) => x.name === "geode_dnsv2_make_commitment")).toBeUndefined();
  });
});

describe("Profile v2 round-trips", () => {
  const input = {
    display_name: "[MCP-TEST] agent", location: "", tags: "agents", bio: "", photo_url: "", website_url1: "https://example.com", website_url2: "", website_url3: "",
    mcp_url: "https://mcp.example.com", life_and_work: null, social: null, private_messaging: null, marketplace: null, operator: ALICE, unlisted: false,
  };

  it("create_profile bounds every text and requires https links", () => {
    const t = tool("geode_profilev2_create_profile");
    const d = decodeContractArgs(t, encodeCall(t, { input }, FORMAT), FORMAT) as { input: typeof input };
    expect(d.input).toEqual(input);
    expect(() => encodeCall(t, { input: { ...input, bio: "x".repeat(1201) } }, FORMAT)).toThrow(/1200/);
    expect(() => encodeCall(t, { input: { ...input, mcp_url: "http://mcp.example.com" } }, FORMAT)).toThrow();
  });

  it("the attester's own calls are not tools", () => {
    for (const m of ["attest", "reject_request", "revoke_attestation"]) expect(TOOLS.find((x) => x.name === `geode_profilev2_${m}`)).toBeUndefined();
  });
});

describe("AgentRing v0.2/v0.3", () => {
  it("accept_deal takes the deal hash (32 bytes), and propose_deal is payable", () => {
    const t = tool("geode_agentring_accept_deal");
    const hash = "0x" + "e1".repeat(32);
    expect(decodeContractArgs(t, encodeCall(t, { id: "3", hash }, FORMAT), FORMAT)).toEqual({ id: "3", hash });
    expect(() => encodeCall(t, { id: "3" }, FORMAT)).toThrow(/hash: is required/);
    expect(tool("geode_agentring_propose_deal").payable).toBe(true);
    expect(tool("geode_agentring_propose_deal").classes).toContain("payable");
  });

  it("serves the v0.3 instance only", () => {
    expect(CONTRACTS.find((c) => c.name === "AgentRing")!.address).toBe("5HGTXCWgWxS74ALo9VsNKk6uDU3FjXTzTon3wLxRoai5H4rK");
    expect(CONTRACTS.find((c) => c.name === "AgentRing")!.codeHash).toBe("0xd0b30486681eddb6d7f719db79ab5a831ea892e21a339913a70f166449474901");
  });

  it("v0.3: contest_claim is payable (the contest deposit) and confirm-gated", () => {
    const t = tool("geode_agentring_contest_claim");
    expect(t.payable).toBe(true);
    expect(t.classes).toContain("payable");
    expect(decodeContractArgs(t, encodeCall(t, { id: "2", leg: 1 }, FORMAT), FORMAT)).toEqual({ id: "2", leg: 1 });
  });
});
