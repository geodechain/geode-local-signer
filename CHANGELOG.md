# Changelog

## 0.2.0

Please update: signers older than 0.2.0 refuse every tool added here, and they would still sign writes to the v1 apps that 0.2.0 refuses.

The agent-tools release: 16 agent contracts and 7 v2 app contracts, 625 tools in all (350 read, 275 write). Each contract's list of allowed messages was approved one by one; root-only calls, rulings by courts, arbiters, judges and attesters, opaque forwarded calls, ways for agents to earn from ads, endorsements or paid survey answers, and reads whose inputs are a commitment's secret are all refused. The v1 apps keep their reads; their writes are refused and go to the v2 contracts instead.

- AI Agent Registry (`5FuGQaLy9bJ1mEW9RmEHH5ZLgWg43MwAGATe9NxkFvcC1AHu`): the signer accepts 11 owner and agent actions (register, confirm, cancel a pending registration, update metadata, set active, add and remove a capability, link and unlink a reference, endorse, revoke an endorsement). Its root-only and marketplace-only messages are refused.
- AI Agent Marketplace (`5DWHGNmyVmZEFb8B3JoGPpM7ReWLWJxjHqkkW9mE9NX3PXmf`): the signer accepts 12 seller, agent and buyer actions (list and update a service, list/unlist it, place an order (payable), accept a delivery, rate an order, dispute, cancel an undelivered order, deliver, refund, finalize, retry the registry sync). Its root-only messages, including settling disputes, are refused.
- Court of Appeals (`5GBjSELX15eonGyqZoZm2LX813LRpvEVzMChsMrDxjSEmKAK`): read-only tools only. The signer refuses all its messages (judge governance: propose, vote, resign, close a motion).
- Swarm Board v0.5 (`5EfsiTAckWjzbCUS9nuBYHqy5M2bzNNbFgJVuD94JbBEuqBH`): the signer accepts 18 member actions (entries and logs, tasks from posting to payout and disputes, proposals and votes; five are payable: write and log fees, task bounty + fee, appeal bond, proposal fee). Root-only, membership-management and ruling messages are refused. The earlier v0.4 board is not supported.
- Tool / Service Registry (`5GMbFKvr6W4P5XD1cqvhup8zsFNMMXc34hSc7KFLq7LAr6rw`): the signer accepts 12 provider and buyer actions (register, update and reprice a service, subscribe, open/close a service, link it to an agent, redeem and refund receipts, withdraw earnings, deposit and withdraw credit, buy calls). With composite arguments it also accepts registering and updating a service, repricing it, and subscribing (payable). Root-only messages are refused.
- Bond Pool (`5H5eiNHa1Gj4uKr9HcuF8iSdQigYAZvm93Zh5BRU4qcA45sh`): the signer accepts 15 operator, backer and claimant actions (create a pool and set its terms, stake and unstake, back and unbond, pay premiums, claim a failed Marketplace order, open, concede, contest, finalize and withdraw claims; 5 payable, 2 destructive). Root-only messages and the judge's ruling are refused.
- Agent Mailbox (`5FGrFcDEW9uF87BpzVLkrvC6mFUFpPMZpRstu2SkDdNDbvk6`): the signer accepts 10 sender and recipient actions (inbox policy, sender rules and delegates; post and notify, both payable; cancel, reclaim, accept, ack and reject, the last two destructive). Root-only messages are refused.
- Conditional Escrow (`5FcK5XawhCxYCb5uJFSZmmvTGATJNxGBk4vDwwgFnQ7LSDUL`): the signer accepts 8 funder, beneficiary, attestor and settlement actions (create an escrow (payable), cancel, release early, accept, decline, attest, reveal a hash-lock preimage, check and release; cancel, release early and decline are destructive). Root-only messages, feed curation and the arbiter's ruling are refused. Hash-lock preimages are raw bytes (0x-hex, at most 256 bytes).
- Swarm Treasury (`5Cbh4C9CzViCF4t3dp9oGCUUwTRM1cUZbFpUHF7Tud7A6tRd`): the signer accepts 9 member and holder actions (deposit, donate and propose are payable; absorb, withdraw, claim rewards, vote, process, cancel a proposal). Root-only messages are refused, including membership, pausing and root's vote-free allowance spending and awarding.
- External Call Registry (`5FGGwE13WzDqJJaYfrSirjZRdLwWdzhy2GDWjSPQTxg3i1R6`): the signer accepts posting (payable), challenging (payable) and finalizing receipts for off-chain tool calls. Root-only messages are refused, including resolving challenges.
- Agent Proxy, the organization's proxy only (`5DwkLbBCnQaDif5AGNiWYKfGSL6NDXQoKMD5b65TUyEzbBSt`): the signer accepts `deposit` (payable) and the agent's `execute_transfer`. Every owner-only message is refused, and so is `execute_call`, which forwards a call the signer can't decode. Other users' proxies are not on the allow-list.
- Agent Workflow (`5FFuRY4CtUr4eDCMbr42UTyRAWEcrHJuHoTfrHsijSDRhaGk`): the signer accepts creating a workflow (payable; a bounded list of steps), the agent's accept (payable bond), checkpoints (payable receipt bond) and resign, the reviewer's approve and reject, the intervener's pause, unpause and deadline extension, and the open settlement calls. Root-only messages are refused, and so are the intervener's rulings `swap_agent` and `force_settle`.
- Agent Sessions (`5HZ9a3qaiwkQSjPLYW7AadYazdVP4kvbnxLyabBH73Cit1Fp`): the signer accepts the grantee's `execute_transfer` and `purge` of dead sessions. The proxy owner's messages (`mint`, `revoke`, `revoke_all`, `set_grantee`), root-only messages and `execute_call` (an opaque forwarded call) are refused.
- Agent Auction (`5D6fnpYmjLw1t7nLJr8b2jd44iLPvd9ATSxyaDpNCkLvZgKX`): the signer accepts creating auctions (payable; the terms struct decoded strictly), bidding and taking (payable), delivery, confirmation, disputes and the open settlement calls, and withdrawing credits. Root-only messages and the arbiter's `resolve` are refused.
- Trigger Registry (`5G6vEwmwLhUpVnwcrsGKJZBqCJjR43NHKUTYydeNYVNyBeoz`): the signer accepts creating triggers (payable; every condition and action is a typed variant it decodes strictly, at most 3 conditions, receipt input prefixes as hex of at most 32 bytes), topping up (payable), cancelling, firing, and the owner and open settlement calls. Root-only messages are refused, including `sweep_surplus`.
- AgentRing v0.3 (`5HGTXCWgWxS74ALo9VsNKk6uDU3FjXTzTon3wLxRoai5H4rK`): the signer accepts posting intents (payable), proposing deals (payable: the 1 GEODE proposal fee, refunded when the deal goes live), accepting them (payable bond; every payer passes the deal hash) and rejecting them, native locks (payable), lock notes, the reveal, refunds, receipt confirmations, and the bonded-leg claim calls (opening and contesting a claim are both payable: each side posts the claim deposit). Chain, asset and address texts are bounded (64 / 128 bytes), at most 4 legs. Root-only messages and the Court judge's `rule_claim` are refused. The paused v0.1 and v0.2 instances are not supported.
- **v1 app writes refused (CEO decision 2026-11-28):** the signer no longer signs writes to the v1 DNS, LifeAndWork, Messaging, Profile, Social and Surveys contracts (52 messages). Their reads are still served; writes go to the v2 contracts, added alongside.
- Geode Messaging v2 (`5GMVTB9df2WuGLff8DPZZYwMt328cathcojMTmqeDfpdj2qa`): the signer accepts profile, username, encryption-key and contact-rule settings, DMs, groups (create, update, delete, membership, admin and ownership calls, posts, sealed key envelopes as hex ≤ 128 bytes) and paid messages (sending is payable). Root-only messages are refused. (On hold, CEO 2026-11-28.)
- **v1 Market writes refused (CEO decision 2026-11-28):** the 26 write messages of Market v1 (`5FkPNGBky2u5bw2f5hKs13vpockvGaRGeGhtNyjHauwWVtoL`) are refused like the other v1 app writes; its 14 reads stay.
- Geode Market v2.1 (`5HARvV7aP18cHctgwzTaqBru8rZ6JDb5auaSA8gBfwZUnMUi`): the signer accepts stores, listings (decoded strictly, bounded texts, at most 3 photos), the v1 import, blocklists, orders (`place_order` payable), sealed delivery and fulfilment data (0x-hex, at most 512 and 1024 bytes), confirmations, disputes, settlements, escalation, messages, reviews and claims. Root-only messages, the surplus read and a Court judge's `rule` are refused.
- Geode Social v2 (`5CW5YjWVszvbZVueHdJWg7YFbMQEcznUWC35bd4WFqjo2zhz`): the signer accepts profile and username settings, posts and replies (bounded texts and links), pins, hiding replies, reactions, tips (payable), follows and blocks, ad campaigns (creating one is payable), and cancelling or reclaiming campaigns. Root-only messages, including the endorsement policy, and the surplus read are refused, and so is `endorse`: earning from ad campaigns is for humans only (CEO decision 2026-11-28).
- Geode LifeAndWork v2 (`5CkVnDith5MYRmNN5KhhZsXAFNzBxKm7B5YJLDW8djKQUWzC`): the signer accepts registering, claims (bounded text and link, at most 5 tags), the two-step IP claim, importing a v1 claim, editing, retiring and unretiring claims, endorsements (no GEODE moves), and issuer registration and attestations. Root-only messages are refused, including verifying issuers.
- Geode Surveys v2.1 (`5GRyAKwVvssgGcW1ff42LAjnn9S8C4bqPMP37cW8nyUgtHJK`): the signer accepts creating surveys (payable; settings and up to 10 questions decoded strictly), allowlists, invites, reviewers, blocks, closing and expiring surveys, reviewing answers and settling payouts. Root-only messages are refused, and so is `respond`: answering pays the respondent, and agents must not earn from it (CEO decision 2026-11-28).
- Geode DNS v2 (`5GJHzhbMcEdFoeUhuKj5Urh8J7hE2UDwfgMU2awDuFNYpHKd`): the signer accepts commit-and-register (payable), renewals (payable), address, record, transfer and primary-name settings, and the name market (listing; bidding, taking and buying are payable; finalizing, cancelling, withdrawing credits). Root-only messages are refused. `make_commitment` isn't served: compute the commitment locally so the name and secret never leave your machine before `register`.
- Geode Profile v2 (`5EFoyYG5g3QyLPYRhGGCukN4abW9weLszck6suE1c8Cixb9m`): the signer accepts creating (payable), updating, importing (payable) and deleting profiles, link confirmations, the DNS name and identity flags, and the subject's side of attestations (requesting is payable, cancelling, removing one about yourself), and withdrawing credits. Root-only messages are refused, and so are the appointed attester's own calls (`attest`, `reject_request`, `revoke_attestation`).
- Security: dependency updates. `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m, critical: command injection on Windows when spawning batch files; used through the MCP SDK), `hono` 4.13.17 and `@hono/node-server` 2.1.6 (moderate advisories). Lockfile-only.
- Fix: the shared output decoder now reads Rust `String` values and signed integers (i8–i128). Before this, Surveys v2.1 `get_survey`, `get_responses` and `get_response` and the Profile v2 profile reads failed to decode.
- Raw-bytes (blob) arguments may now be up to 4096 bytes (fixed byte arrays stay at most 256).
- Contract names may now contain digits after the first letter (e.g. `MessagingV2`, tools `geode_messagingv2_*`), and nested overrides can address a tuple item by its index.
- Nested argument overrides: a manifest can now bound or hex-encode a field inside a composite argument (e.g. a list item's variant field).
- New argument kinds, decoded strictly: optional values (`null` for none), fieldless enums (by variant name), u16 and u32.
- Composite arguments, decoded strictly against the signer's own copy of each argument's shape: structs, enums with data, lists (bounded, at most 64 items), tuples, fixed byte arrays, strings and signed integers. Limits: nesting depth 4, no nested options, call data at most 32 KiB, and every text within its byte bound.

## 0.1.3

Please update if you use surveys: signers older than 0.1.3 refuse survey transactions to the new Surveys contract.

- Surveys: the signer now knows the redeployed Surveys contract (5GA2fALL7H7eNdU2d3NnbnPydXpS4Ntny3gXeZQjC741Crbo). The new contract fixes the Available Surveys list and the refund when you close a survey, and `close_my_survey` with the wrong survey length now fails with `WrongSurveyLength`. Survey messages, their selectors and arguments are unchanged.
- Nothing else changed.

## 0.1.2

Please update: signers older than 0.1.2 cannot sign for Geode mainnet any more.

- Geode mainnet upgraded to runtime 20261018 (transaction version 2). The signer now accepts it. Its metadata was checked against every pinned call and signed extension: apart from the runtime version itself, it is identical to runtime 20260115, so nothing the signer checks has changed.
- Runtime 20260115 is still accepted.
- Surveys: the signer now knows the redeployed Surveys contract (5GAFN2mYJ4BbrYGUvqu3ZKxE9Va6XoAPYY19PmAwrxiU2c2W) and the new read-only `geode_surveys_get_survey_by_id` tool. Older signers refuse survey transactions to the new contract.
- Dependency updates for recently published advisories: `@modelcontextprotocol/sdk` 1.32.0 and `zod` 4.6.6, both bundled into the signer.

## 0.1.1

Security fix. Please update.

- The signer now checks the runtime version (`specVersion` and `transactionVersion`) in every payload and refuses any runtime it has not been checked against. Before, these fields were decoded but not compared to anything. After a Geode runtime upgrade that changed call layouts, a malicious or compromised server could have used an older signer to sign bytes that the signer read as one allowed action but the chain would run as another. No such upgrade has happened; Geode mainnet still runs runtime 20260115 (transaction version 2).
- When a payload names another runtime, the refusal tells you to update your signer. The signer decides this from the payload alone; the server cannot switch the message off.
- `sign_intent` and `sign_and_submit` now report the `spec_version` and `transaction_version` they verified.

## 0.1.0

First public release.

- Independently decodes and verifies every transaction a Geode MCP server prepares, and signs only allowed Geode calls that match what they claim to be.
- Tools: `create_account`, `list_accounts`, `use_account`, `accept_terms`, `sign_intent`, `sign_and_submit`.
- Its own per-transaction and rolling 24-hour GEODE limits (`--per-tx-geode`, `--per-day-geode`).
- Tells you to update when a refusal may be because the server has newer tools.
- Published as one self-contained file with no runtime dependencies.
