# MOHAR: Shariah-Compliant Gold Tokenization Infrastructure for Pakistani Financial Institutions

|             |                                                                                                                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project     | Final Year Project FT-SP26-003, BS FinTech                                                                                                                                              |
| Institution | FAST School of Management, FAST-NUCES Islamabad                                                                                                                                         |
| Supervisor  | Sir Adil A. Kazi                                                                                                                                                                        |
| Team        | Abdul Wasay (product manager; Shariah and compliance lead) · Ali Riaz (technical lead) |
| Status      | FYP-2 prototype, December 2026. Deployed and verified on Polygon Amoy (testnet). No real money or gold.                                                                                 |

## Contents

1. [Abstract](#1-abstract)
2. [Problem, objectives and scope](#2-problem-objectives-and-scope)
3. [System architecture](#3-system-architecture)
4. [Settlement design and Shariah conformance](#4-settlement-design-and-shariah-conformance)
5. [User interface and experience](#5-user-interface-and-experience)
6. [Repository structure](#6-repository-structure)
7. [Installation and reproduction](#7-installation-and-reproduction)
8. [Verification and testing](#8-verification-and-testing)
9. [Deployment on Polygon Amoy](#9-deployment-on-polygon-amoy)
10. [Security and limitations](#10-security-and-limitations)
11. [Development methodology](#11-development-methodology)
12. [AI-use declaration](#12-ai-use-declaration)
13. [References](#13-references)

## 1. Abstract

Pakistan consumes 60 to 90 tonnes of gold a year, and more than 90 per cent of the trade is
undocumented (Competition Commission of Pakistan, 2025). Households trust gold, yet one gram costs
about Rs 35,477, and no bank or wallet lets a customer save in documented gold from its app.
MOHAR is business-to-business infrastructure that closes this gap. A bank or wallet integrates
MOHAR through a server-side SDK and offers allocated gold from Rs 1,000 under its own brand. The
partner keeps the customer, the KYC and the rupees; MOHAR provides pricing, vault allocation,
spot settlement and Proof of Reserve. Each gram is a token on Polygon, settled in one transaction
only if a vault-signed allocation exists and the quoted price is within 50 basis points of the
oracle, so that the rules of sarf in AAOIFI Shariah Standard No. 57 are enforced by code. Four
hypotheses were tested on the deployed contracts: accessibility (H1), price certainty (H2),
Shariah conformance (H3) and time to market (H4). All four are supported: Rs 1,000 bought
0.0289 g; 3,000 seeded trades showed zero slippage; every SS-57 requirement is mapped and an
independent scholar approved the design with two conditions; and a partner's complete client is
46 lines of code.

## 2. Problem, objectives and scope

**Problem.** Pakistani savers need a way to buy gold in rupee amounts they can afford, at a price
they see in advance, with possession that is real and verifiable, from an institution they already
trust. Pakistani financial institutions need a way to provide this without becoming bullion
dealers, vault operators and Shariah boards themselves, before riba is to be eliminated on
1 January 2028.

**Objectives.**

1. Keep every customer relationship, all personal data and all rupee flows with the regulated partner.
2. Enforce allocation, a known price and spot settlement in smart contracts.
3. Deliver an API, an SDK, two partner applications and a partner portal.
4. Measure slippage, gas cost and the minimum viable ticket.
5. Map the design to AAOIFI SS-57 and obtain an independent scholar's review.
6. Test whether MOHAR is viable as a company.

**Scope.**

| In scope (delivered)                                             | Out of scope (requires a licence or a partner)                          |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Three contracts on Polygon Amoy, source-verified                 | A licensed custodian holding real gold                                  |
| MOHAR API, mock vault, relayer and `@mohar/sdk`                  | Mainnet deployment and real money                                       |
| Two partner apps (MOHAR Bank, MOHAR Wallet) and a partner portal | SECP, SBP or PVARA approval; Shariah board certification                |
| H1 to H4 experiments, user testing, financial model              | Real NADRA, Raast and sanctions integrations (simulated by the partner) |

## 3. System architecture

The design separates two responsibilities. **The partner owns the customer:** onboarding,
KYC and AML, and rupees. **MOHAR owns the gold:** price, vault allocation, settlement and Proof
of Reserve. No personal data is written on-chain; a wallet carries only a keyed hash of the
partner's KYC reference.

```
Customer (partner's app, no keys, no gas)
        │
Partner server (MOHAR Bank / MOHAR Wallet) ── keeps KYC and rupees
        │  @mohar/sdk, server-side only, API key
MOHAR API (Node.js, Express) ── mock vault: signs EIP-712 allocations and reserve attestations
        │  one relayer, one transaction queue
Polygon contracts: MoharToken · WalletRegistry · ReserveRegistry · XAU/USD price feed
```

| Component               | Role                                                                                                                            | Technology                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `MoharToken`            | 1 token = 1 gram (8 decimals); mint, burn and transfer under role control; checks the vault signature and the 50 bps price band | Solidity 0.8.24, OpenZeppelin 5        |
| `WalletRegistry`        | Partners and custodial wallets; freeze and unfreeze                                                                             | Solidity                               |
| `ReserveRegistry`       | Vault attestations (total grams, Merkle root); pauses minting on a shortfall, leaves burns open                                 | Solidity                               |
| MOHAR API               | Quotes, KYC limits, settlement, relayer queue, webhooks, portal back end                                                        | Node.js 24, Express 5, viem, SQLite    |
| `@mohar/sdk`            | Typed client a partner installs on its server                                                                                   | TypeScript, generated from OpenAPI 3.1 |
| Partner apps and portal | Customer journeys; partner custody, trading, compliance and developer pages                                                     | Next.js 16, React 19, Tailwind CSS 4   |

Interfaces are specified first: `docs/openapi.yaml` (API), `docs/contracts.md` and
`contracts/src/interfaces/` (on-chain). `docs/api.md` describes the queue, the vault book, the
store and the webhooks.

## 4. Settlement design and Shariah conformance

A purchase follows one path:

1. The partner's server requests a quote. The API fixes the grams and the price for 60 seconds.
2. The customer accepts. The request carries an idempotency key, so it cannot settle twice.
3. The vault signs an EIP-712 allocation of specific grams to the customer's wallet.
4. The relayer calls `MoharToken.mint`. The contract verifies the signature, re-reads the oracle
   and reverts if the price moved more than 50 basis points.
5. The token is minted, the vault publishes a new reserve attestation, and the partner receives
   a signed webhook. A sale follows the same path with a burn.

| AAOIFI SS-57 requirement   | Control in MOHAR                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| Spot exchange, no deferral | Debit, allocation and mint in one transaction, or nothing                                             |
| Known price at contract    | Price and grams fixed in a 60-second quote shown before acceptance                                    |
| Possession before resale   | Vault-signed allocation verified on-chain before the token exists                                     |
| Full allocation            | Total grams and a Merkle root of allocations after every trade; a shortfall pauses minting            |
| No riba                    | No lending of gold or of the rupee float; fees are ujrah (0.5 % per trade) and ijarah (0.40 % a year) |
| Fair price                 | Settlement only within 0.5 % of the oracle; otherwise refused at no charge                            |

The full matrix is Table 3.5 of the FYP-2 report.

## 5. User interface and experience

**Principles.** The customer never sees MOHAR: every screen carries the partner's brand, and
gold savings sit inside a familiar banking app. Each step states the exact grams, price and
charges before the customer commits, and the outcome after. Trust is shown, not claimed: the
home screen links to the customer's proof of reserve, and every receipt carries its ledger
reference.

**Design system.** One kit serves all three applications: a cream ground (`#F7F3EE`), cocoa
type (`#2A1A10`), the orange MOHAR seal (`#FF6A13`) and gold accents (`#B8894A`), set in Poppins.
The gold coin is rendered in 3D with three.js. A partner changes only three values in
`demo-bank/src/lib/partner.ts`: its primary colour, the text on it and its hero tint. MOHAR Bank
uses an orange primary on cream; MOHAR Wallet uses a cocoa primary. The portal shares the kit;
its tokens are in `portal/src/app/theme.css`.

**Customer journeys (MOHAR Bank and MOHAR Wallet).**

| Screen            | Purpose                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------- |
| Open an account   | The partner's two-step KYC (simulated), then the assigned level and limits                    |
| Home              | Gold balance in grams and rupees, Buy, Sell and Send, "Every gram backed", recent activity    |
| Buy and Sell      | Amount in rupees or grams on the app's own number pad                                         |
| Review            | Exact grams, price and charges, with the 60-second held-price timer                           |
| Done or Cancelled | The new balance and ledger reference, or the reason and confirmation that nothing was charged |
| Receipt           | A printable record of grams, price, margin and ledger reference                               |
| Send gold         | Customer-to-customer transfer within the partner                                              |
| Gold in the vault | Proof of Reserve and an on-chain check of the customer's own allocation                       |

**Partner portal.** Overview, Customers, Trading, Transactions, Limits and reserve, Compliance
(freeze requests and a hash-chained audit log anchored on-chain) and Developers (API keys and
webhooks). Sign-in uses Argon2id password hashing and TOTP two-factor authentication. Analytics
shown from the simulator are labelled as simulated on screen.

**Delivery.** All three applications are installable as progressive web apps. `pnpm phone` serves
them over temporary HTTPS tunnels so that they can be installed and demonstrated on a phone.

**Evaluation.** In user testing on Polygon Amoy (23 November 2026), 32 of 32 applications were
decided correctly and every purchase and sale settled, with a median purchase time of 9.5
seconds. Sending gold failed in 4 of 8 attempts; the defect was found and fixed.

## 6. Repository structure

| Path              | Contents                                                              | Documentation         |
| ----------------- | --------------------------------------------------------------------- | --------------------- |
| `contracts/`      | Smart contracts, deployment script, Foundry tests, deployment records | `docs/contracts.md`   |
| `api/`            | MOHAR API, mock vault, relayer, portal back end, live-ledger scripts  | `docs/api.md`         |
| `sdk/`            | `@mohar/sdk`                                                          | `sdk/src/client.ts`   |
| `demo-bank/`      | MOHAR Bank (port 3000) and MOHAR Wallet (port 3001)                   | `demo-bank/README.md` |
| `portal/`         | Partner portal (port 3002)                                            | `portal/README.md`    |
| `uat/`            | Acceptance runs of every feature as real users                        | `uat/README.md`       |
| `docs/`           | Specifications: OpenAPI, contracts, KYC limits, phone demo            |                       |
| `REVIEW.md`       | Security and engineering review brief                                 |                       |
| `CONTRIBUTING.md` | Conventions and working agreements                                    |                       |

## 7. Installation and reproduction

**Prerequisites.** Linux or macOS; on Windows, WSL2 with Ubuntu. Node.js 24 with pnpm, Foundry and
Git. Internet access is needed once, to install dependencies.

```bash
# Node.js 24 and pnpm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
nvm install 24 && corepack enable
# Foundry (forge, anvil)
curl -L https://foundry.paradigm.xyz | bash && foundryup
```

**Setup.**

```bash
git clone --recurse-submodules https://github.com/goesbyabdulwasay/mohar.git
cd moher
pnpm install
```

If the repository was cloned without submodules, run `git submodule update --init --recursive`.
No environment file is needed on a local chain: the defaults use Foundry's public test accounts.
`api/.env.example` documents every setting for a testnet.

**Run locally**, each command in its own terminal, in this order:

```bash
pnpm chain                                                      # 1. local blockchain (Anvil), :8545
pnpm contracts:deploy:local                                     # 2. deploy the contracts
pnpm --filter @mohar/sdk build && pnpm --filter @mohar/api dev  # 3. MOHAR API, :4000
pnpm --filter @mohar/demo-bank dev                              # 4. MOHAR Bank, :3000
pnpm --filter @mohar/demo-bank dev:wallet                       # 5. MOHAR Wallet, :3001
pnpm --filter @mohar/portal dev                                 # 6. Partner portal, :3002
node api/scripts/watch-web.mjs                                  # 7. live ledger, :5200
```

Open http://localhost:3000 and buy gold as Hassan. The portal needs a user first:
`pnpm --filter @mohar/api portal:user add --email dev@demo-bank.test --role developer --partner demo-bank`.
Demo data for the portal's analytics: `pnpm --filter @mohar/api simulate --partner sim-bank`.

**Single command.** `pnpm phone` starts the chain, contracts, API and all three applications,
and prints phone addresses with QR codes (requires `cloudflared`; see `docs/phone.md`).

## 8. Verification and testing

```bash
pnpm contracts:test   # 74 Foundry tests, fuzzed with 1,000 runs
pnpm test             # 170 API tests and 11 SDK tests
pnpm test:e2e         # 31 end-to-end tests: Anvil, API, SDK and the portal in a browser
pnpm typecheck && pnpm lint && pnpm spec:lint
```

All 286 tests run on every pull request in GitHub Actions, together with formatting, a
dependency audit, an ABI drift check and an SDK drift check.

| Hypothesis             | Result                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| H1 Accessibility       | Rs 1,000 bought 0.0289 g on Amoy; break-even ticket Rs 38 to 72                                                        |
| H2 Price certainty     | 3,000 seeded trades: zero slippage; 99th percentile gap 12.75 bps; 893 of 1,000 stress trades refused, none moved gold |
| H3 Shariah conformance | Every SS-57 requirement mapped; approved by an independent scholar with two conditions                                 |
| H4 Time to market      | A partner's complete client is 46 lines; the second partner went live in one sprint                                    |

## 9. Deployment on Polygon Amoy

Deployed on 14 November 2026 (chain id 80002) and verified on Polygonscan and Sourcify. Records
are in `contracts/deployments/80002.json`.

| Contract                                       | Address                                      |
| ---------------------------------------------- | -------------------------------------------- |
| MoharToken                                     | `0x0e400045515297fd9Ffd2B48fc2f491C353df4Ab` |
| WalletRegistry                                 | `0xA55d6387Add80091A1A928fB5F111Ff1fC3d9B0E` |
| ReserveRegistry                                | `0x19722fb8F7B497509B48501879122C6D37dFFE4D` |
| XAU/USD feed (mock, mirrors Chainlink mainnet) | `0x231B8C62c734e76fd0935226cC7aAC9029cf3E19` |

Explorer: `https://amoy.polygonscan.com/address/<address>`. Running the API against Amoy requires
the project's own testnet keys, which are not part of this repository.

## 10. Security and limitations

Controls in place include role-based access on every contract function, single-use vault
receipts, a price band checked on-chain, a simulation before every transaction, idempotency keys,
HMAC-signed webhooks, per-partner rate limits, Argon2id and TOTP for the portal, and a
hash-chained audit log. The prototype has known limitations:

1. Keys are held in environment files, with no multisig or hardware security module.
2. The relayer's operator role can move balances without a partner signature.
3. On Amoy the gold price is a mock feed mirroring Chainlink's mainnet feed.
4. One relayer and one queue limit throughput to about one trade per block.
5. The mock vault derives its book from the token supply, so the reserve proof is not yet independent.
6. Signatures use ECDSA only; there is no post-quantum option.

Each has a planned remedy. `REVIEW.md` gives the threat model, the evidence and a reviewer
checklist.

## 11. Development methodology

The team worked in Scrum with one-week sprints. Interfaces were specified before code. Every
change was made on a branch and merged through a pull request with passing continuous
integration; `main` is protected and always demonstrable. Conventions, units and commands are in
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## 12. AI-use declaration

An AI coding assistant was used to draft code, tests and documentation and to review changes.
Every change was reviewed by the team through a pull request, and the team can explain every
part of the system. Assistance is declared in the pull requests concerned and on the university's
AI declaration form.

## 13. References

- AAOIFI. (2016). _Shari'ah standard No. 57: Gold and its trading controls_.
- Competition Commission of Pakistan. (2025). _Competition assessment study of the gold sector in Pakistan_.
- MOHAR team. (2026). _MOHAR: FYP-2 final report_ (FT-SP26-003). FAST-NUCES.

The complete reference list is in the FYP-2 report.
