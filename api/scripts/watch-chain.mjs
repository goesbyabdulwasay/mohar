#!/usr/bin/env node
// Live, read-only view of MOHAR's on-chain activity, for demos.
//
// Prints every buy (mint), sell (burn), send, reserve proof, price update, wallet
// registration and freeze as it lands, with grams in plain numbers, plus the running
// total supply. Reads contract addresses from contracts/deployments/<chainId>.json.
// Needs no keys and sends nothing.
//
//   node api/scripts/watch-chain.mjs                 # local Anvil, new activity only
//   node api/scripts/watch-chain.mjs --history       # also replay everything so far
//   RPC_URL=https://polygon-amoy-bor-rpc.publicnode.com node api/scripts/watch-chain.mjs   # Amoy, from now
//   FROM_BLOCK=… TO_BLOCK=… …                        # replay one block range and exit
//
// Ctrl+C to stop.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createPublicClient, http, parseAbi, formatUnits } from "viem";

const RPC_URL = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const HISTORY = process.argv.includes("--history");
const POLL_MS = Number(process.env.POLL_MS ?? 1500);
const MAX_RANGE = 2000n; // keep getLogs ranges small for public RPCs

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");

const client = createPublicClient({ transport: http(RPC_URL) });
const chainId = await client.getChainId();

let dep;
try {
  dep = JSON.parse(
    readFileSync(path.join(root, "contracts", "deployments", `${chainId}.json`), "utf8"),
  );
} catch {
  console.error(
    `No contracts/deployments/${chainId}.json. Is the chain running and the contracts deployed?`,
  );
  process.exit(1);
}

const token = dep.moharToken;
const reserve = dep.reserveRegistry;
const wallets = dep.walletRegistry;
const feed = dep.xauUsdFeed;
const explorer = chainId === 80002 ? "https://amoy.polygonscan.com" : null;

const abi = parseAbi([
  "event Minted(address indexed wallet, uint256 grams, uint256 oraclePrice, uint256 quotedPrice, bytes32 indexed allocationRef)",
  "event Burned(address indexed wallet, uint256 grams, uint256 oraclePrice, uint256 quotedPrice, bytes32 indexed deallocationRef)",
  "event OperatorTransfer(address indexed from, address indexed to, uint256 grams)",
  "event MintingPaused(address indexed by)",
  "event MintingUnpaused(address indexed by)",
  "event AttestationPublished(uint256 indexed nonce, uint256 totalGrams, bytes32 allocationsRoot, uint64 asOf, uint256 tokenSupply)",
  "event ReserveShortfall(uint256 indexed nonce, uint256 totalGrams, uint256 tokenSupply)",
  "event WalletRegistered(address indexed wallet, bytes32 indexed partnerId, bytes32 kycAttestationHash)",
  "event WalletFrozen(address indexed wallet, bytes32 reasonCode)",
  "event WalletUnfrozen(address indexed wallet)",
  "event AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

const g = (v) => `${formatUnits(v, 8)} g`;
const usd = (v) =>
  `$${Number(formatUnits(v, 8)).toLocaleString("en-US", { maximumFractionDigits: 2 })}/oz`;
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const bps = (q, o) =>
  q === 0n ? "" : ` (oracle ${((Number(o - q) / Number(q)) * 10000).toFixed(1)} bps from quote)`;
const time = () => new Date().toLocaleTimeString("en-GB");

const C = {
  gold: "\x1b[33m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  off: "\x1b[0m",
};

function describe(log) {
  const a = log.args;
  switch (log.eventName) {
    case "Minted":
      return `${C.green}BUY ${C.off}  ${C.bold}+${g(a.grams)}${C.off} to ${short(a.wallet)}  at ${usd(a.quotedPrice)}${bps(a.quotedPrice, a.oraclePrice)}`;
    case "Burned":
      return `${C.red}SELL${C.off}  ${C.bold}-${g(a.grams)}${C.off} from ${short(a.wallet)}  at ${usd(a.quotedPrice)}${bps(a.quotedPrice, a.oraclePrice)}`;
    case "OperatorTransfer":
      return `${C.gold}SEND${C.off}  ${g(a.grams)}  ${short(a.from)} → ${short(a.to)}`;
    case "AttestationPublished":
      return `${C.dim}PROOF #${a.nonce}  vault ${g(a.totalGrams)} vs customers ${g(a.tokenSupply)}  ${a.totalGrams >= a.tokenSupply ? "fully backed" : "SHORTFALL"}${C.off}`;
    case "ReserveShortfall":
      return `${C.red}SHORTFALL #${a.nonce}: vault ${g(a.totalGrams)} < supply ${g(a.tokenSupply)}, minting paused${C.off}`;
    case "MintingPaused":
      return `${C.red}MINTING PAUSED${C.off} by ${short(a.by)}`;
    case "MintingUnpaused":
      return `${C.green}MINTING RESUMED${C.off} by ${short(a.by)}`;
    case "WalletRegistered":
      return `NEW WALLET  ${short(a.wallet)}  partner ${a.partnerId.slice(0, 10)}…`;
    case "WalletFrozen":
      return `${C.red}FROZEN${C.off}  ${short(a.wallet)}`;
    case "WalletUnfrozen":
      return `${C.green}UNFROZEN${C.off}  ${short(a.wallet)}`;
    case "AnswerUpdated":
      return `${C.dim}PRICE  gold now ${usd(a.current)}${C.off}`;
    default:
      return log.eventName;
  }
}

async function logsBetween(from, to) {
  const out = [];
  for (let start = from; start <= to; start += MAX_RANGE) {
    const end = start + MAX_RANGE - 1n < to ? start + MAX_RANGE - 1n : to;
    out.push(
      ...(await client.getLogs({
        address: [token, reserve, wallets, feed],
        events: abi.filter((x) => x.type === "event"),
        fromBlock: start,
        toBlock: end,
      })),
    );
  }
  return out.sort((x, y) =>
    x.blockNumber === y.blockNumber
      ? x.logIndex - y.logIndex
      : Number(x.blockNumber - y.blockNumber),
  );
}

async function supplyLine() {
  const s = await client.readContract({ address: token, abi, functionName: "totalSupply" });
  return `${C.gold}total gold held by customers: ${g(s)}${C.off}`;
}

console.log(`${C.bold}MOHAR chain watch${C.off}  chain ${chainId}  ${RPC_URL}`);
console.log(`MoharToken ${token}${explorer ? `  ${explorer}/address/${token}` : ""}`);
console.log(await supplyLine());
console.log(C.dim + "waiting for activity… (Ctrl+C to stop)" + C.off);

const TO_BLOCK = process.env.TO_BLOCK ? BigInt(process.env.TO_BLOCK) : null; // one-shot range, for checks
let next = process.env.FROM_BLOCK
  ? BigInt(process.env.FROM_BLOCK)
  : HISTORY
    ? 0n
    : (await client.getBlockNumber()) + 1n;
let lastTx = null;

for (;;) {
  try {
    const head = TO_BLOCK ?? (await client.getBlockNumber());
    if (head >= next) {
      const logs = await logsBetween(next, head);
      let traded = false;
      for (const log of logs) {
        if (log.transactionHash !== lastTx) {
          lastTx = log.transactionHash;
          const link = explorer ? `${explorer}/tx/${log.transactionHash}` : log.transactionHash;
          console.log(`\n${C.dim}${time()}  block ${log.blockNumber}  ${link}${C.off}`);
        }
        console.log("  " + describe(log));
        if (["Minted", "Burned", "OperatorTransfer"].includes(log.eventName)) traded = true;
      }
      if (traded) console.log("  " + (await supplyLine()));
      next = head + 1n;
    }
    if (TO_BLOCK !== null) process.exit(0);
  } catch (err) {
    console.error(
      `${C.red}${time()} cannot reach ${RPC_URL}: ${err.shortMessage ?? err.message}${C.off}`,
    );
  }
  await new Promise((r) => setTimeout(r, POLL_MS));
}
