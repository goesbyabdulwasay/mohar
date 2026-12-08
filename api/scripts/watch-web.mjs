#!/usr/bin/env node
// Live MOHAR ledger in the browser. Read-only: no keys, sends nothing.
//   node api/scripts/watch-web.mjs            then open http://localhost:5200
//   RPC_URL=<amoy rpc> node api/scripts/watch-web.mjs   (Amoy, with Polygonscan links)
import http from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createPublicClient, http as rpc, parseAbi, formatUnits } from "viem";

const RPC_URL = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const PORT = Number(process.env.PORT ?? 5200);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const client = createPublicClient({ transport: rpc(RPC_URL) });
const chainId = await client.getChainId();
const dep = JSON.parse(
  readFileSync(path.join(root, "contracts", "deployments", `${chainId}.json`), "utf8"),
);
const explorer = chainId === 80002 ? "https://amoy.polygonscan.com" : null;
const partners = { [dep.demoPartnerId ?? ""]: "MOHAR Bank" };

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
  "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
]);
const events = abi.filter((x) => x.type === "event");
const g = (v) => formatUnits(v, 8);
const usd = (v) => Number(formatUnits(v, 8));
const bps = (q, o) => (q === 0n ? 0 : (Number(o - q) / Number(q)) * 10000);

const state = {
  chainId,
  rpc: RPC_URL,
  token: dep.moharToken,
  explorer,
  supply: "0",
  price: null,
  proof: null,
  trades: 0,
  feed: [],
};
const clients = new Set();
const push = (type, data) => {
  for (const res of clients) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
};

function toItem(log, ts) {
  const a = log.args;
  const base = { block: Number(log.blockNumber), tx: log.transactionHash, ts };
  switch (log.eventName) {
    case "Minted":
      return {
        ...base,
        kind: "buy",
        grams: g(a.grams),
        wallet: a.wallet,
        price: usd(a.quotedPrice),
        bps: bps(a.quotedPrice, a.oraclePrice),
      };
    case "Burned":
      return {
        ...base,
        kind: "sell",
        grams: g(a.grams),
        wallet: a.wallet,
        price: usd(a.quotedPrice),
        bps: bps(a.quotedPrice, a.oraclePrice),
      };
    case "OperatorTransfer":
      return { ...base, kind: "send", grams: g(a.grams), from: a.from, to: a.to };
    case "AttestationPublished":
      return {
        ...base,
        kind: "proof",
        nonce: Number(a.nonce),
        vault: g(a.totalGrams),
        customers: g(a.tokenSupply),
        backed: a.totalGrams >= a.tokenSupply,
      };
    case "ReserveShortfall":
      return { ...base, kind: "shortfall", vault: g(a.totalGrams), customers: g(a.tokenSupply) };
    case "WalletRegistered":
      if (!partners[a.partnerId])
        partners[a.partnerId] =
          Object.keys(partners).length === 1
            ? "MOHAR Wallet"
            : `Partner ${a.partnerId.slice(0, 8)}`;
      return { ...base, kind: "wallet", wallet: a.wallet, partner: partners[a.partnerId] };
    case "WalletFrozen":
      return { ...base, kind: "frozen", wallet: a.wallet };
    case "WalletUnfrozen":
      return { ...base, kind: "unfrozen", wallet: a.wallet };
    case "MintingPaused":
      return { ...base, kind: "paused" };
    case "MintingUnpaused":
      return { ...base, kind: "resumed" };
    case "AnswerUpdated":
      return { ...base, kind: "price", price: usd(a.current) };
  }
  return null;
}

async function scan(from, to) {
  const out = [];
  for (let s = from; s <= to; s += 2000n) {
    const e = s + 1999n < to ? s + 1999n : to;
    out.push(
      ...(await client.getLogs({
        address: [dep.moharToken, dep.reserveRegistry, dep.walletRegistry, dep.xauUsdFeed],
        events,
        fromBlock: s,
        toBlock: e,
      })),
    );
  }
  return out.sort((x, y) =>
    x.blockNumber === y.blockNumber
      ? x.logIndex - y.logIndex
      : Number(x.blockNumber - y.blockNumber),
  );
}

async function apply(logs, live) {
  const times = {};
  for (const log of logs) {
    const n = log.blockNumber;
    if (!(n in times))
      times[n] = Number((await client.getBlock({ blockNumber: n })).timestamp) * 1000;
    const item = toItem(log, times[n]);
    if (!item) continue;
    if (item.kind === "price") state.price = item.price;
    if (item.kind === "proof") state.proof = item;
    if (["buy", "sell", "send"].includes(item.kind)) state.trades++;
    state.feed.unshift(item);
    if (state.feed.length > 300) state.feed.pop();
    if (live) push("item", item);
  }
  state.supply = g(
    await client.readContract({ address: dep.moharToken, abi, functionName: "totalSupply" }),
  );
  if (live && logs.length)
    push("state", {
      supply: state.supply,
      price: state.price,
      proof: state.proof,
      trades: state.trades,
    });
}

const startBlock = process.env.FROM_BLOCK
  ? BigInt(process.env.FROM_BLOCK)
  : chainId === 80002
    ? (await client.getBlockNumber()) - 5000n
    : 0n;
let next = startBlock;
try {
  const r = await client.readContract({
    address: dep.xauUsdFeed,
    abi,
    functionName: "latestRoundData",
  });
  state.price = usd(r[1]);
} catch {}
const head0 = process.env.TO_BLOCK ? BigInt(process.env.TO_BLOCK) : await client.getBlockNumber();
await apply(await scan(next, head0), false);
next = head0 + 1n;

setInterval(async () => {
  try {
    const head = await client.getBlockNumber();
    if (head >= next) {
      const logs = await scan(next, head);
      next = head + 1n;
      await apply(logs, true);
    }
    push("ping", { head: Number(head) });
  } catch (err) {
    push("down", { message: err.shortMessage ?? err.message });
  }
}, 1500);

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MOHAR live ledger</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap">
<style>
:root{--night:#1A120C;--cocoa:#2A1A10;--edge:#3B2818;--cream:#D9C7B0;--paper:#F7F3EE;--muted:#8C7A68;--gold:#D4A762;--orange:#FF6A13;--green:#7FB069;--red:#E0763A}
*{box-sizing:border-box}body{margin:0;background:var(--night);color:var(--cream);font-family:Poppins,Arial,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;padding:24px 40px;border-bottom:1px solid var(--edge)}
h1{margin:0;font-size:32px;font-weight:800;color:var(--paper);letter-spacing:-1px}h1 span{color:var(--orange)}
.live{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--muted)}.dot{width:10px;height:10px;border-radius:50%;background:var(--green);box-shadow:0 0 0 0 #7FB06980;animation:p 1.6s infinite}
.dot.off{background:var(--red);animation:none}@keyframes p{70%{box-shadow:0 0 0 10px #7FB06900}100%{box-shadow:0 0 0 0 #7FB06900}}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding:24px 40px}
.stat{background:var(--cocoa);border:1px solid var(--edge);border-radius:20px;padding:18px 22px}
.stat small{display:block;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:var(--gold);font-weight:600}
.stat b{display:block;font-size:30px;font-weight:800;color:var(--paper);margin-top:6px}.stat i{font-style:normal;font-size:13px;color:var(--muted)}
.ok{color:var(--green)!important}.bad{color:var(--red)!important}
main{padding:0 40px 40px}.row{display:grid;grid-template-columns:110px 1fr 200px 150px;gap:16px;align-items:center;background:var(--cocoa);border:1px solid var(--edge);border-radius:16px;padding:14px 20px;margin-bottom:10px}
.row.new{animation:in .9s ease}@keyframes in{from{opacity:0;transform:translateY(-12px);background:#4a2e14}to{opacity:1}}
.tag{font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;padding:6px 10px;border-radius:999px;text-align:center}
.buy{background:#2f4a22;color:#cfe8bf}.sell{background:#5a2a12;color:#ffd9c2}.send{background:#5a4416;color:#f5dfae}.proof{background:#2a2a2a;color:var(--cream)}
.price{background:#1f2a3a;color:#c9d8ef}.wallet{background:#3b2818;color:var(--paper)}.alert{background:#6b1d0d;color:#fff}
.main{font-size:16px;color:var(--paper)}.main .sub{display:block;font-size:13px;color:var(--muted);margin-top:2px}
.g{font-weight:700;color:var(--gold)}.mono{font-family:'JetBrains Mono',monospace;font-size:12px;color:var(--muted)}
a{color:var(--gold)}.t{font-size:13px;color:var(--muted);text-align:right}
</style></head><body>
<header><h1>mohar <span>live ledger</span></h1><div class="live"><div id="dot" class="dot"></div><span id="net"></span></div></header>
<section class="stats">
<div class="stat"><small>Gold held by customers</small><b id="supply">…</b><i>on chain, total supply</i></div>
<div class="stat"><small>Reserve</small><b id="reserve">…</b><i id="reserveSub"></i></div>
<div class="stat"><small>Gold price</small><b id="price">…</b><i>XAU/USD per troy ounce</i></div>
<div class="stat"><small>Trades</small><b id="trades">0</b><i>buys, sells and sends</i></div>
</section><main id="feed"></main>
<script>
const S=${"${STATE}"};
const $=id=>document.getElementById(id);
const short=a=>a?a.slice(0,6)+"…"+a.slice(-4):"";
const usd=p=>p==null?"…":"$"+p.toLocaleString("en-US",{maximumFractionDigits:2});
const when=t=>new Date(t).toLocaleTimeString("en-GB");
const txl=tx=>S.explorer?'<a target="_blank" href="'+S.explorer+'/tx/'+tx+'">'+tx.slice(0,10)+'…</a>':'<span class="mono">'+tx.slice(0,10)+'…</span>';
function view(it){
  const m={buy:["buy","Buy"],sell:["sell","Sell"],send:["send","Send"],proof:["proof","Proof"],price:["price","Price"],wallet:["wallet","New wallet"],shortfall:["alert","Shortfall"],frozen:["alert","Frozen"],unfrozen:["wallet","Unfrozen"],paused:["alert","Paused"],resumed:["wallet","Resumed"]}[it.kind];
  let main="";
  if(it.kind==="buy")main='<span class="g">+'+it.grams+' g</span> to '+short(it.wallet)+'<span class="sub">at '+usd(it.price)+' · oracle '+it.bps.toFixed(1)+' bps from quote</span>';
  if(it.kind==="sell")main='<span class="g">−'+it.grams+' g</span> from '+short(it.wallet)+'<span class="sub">at '+usd(it.price)+' · oracle '+it.bps.toFixed(1)+' bps from quote</span>';
  if(it.kind==="send")main='<span class="g">'+it.grams+' g</span> '+short(it.from)+' → '+short(it.to)+'<span class="sub">customer to customer, no fee</span>';
  if(it.kind==="proof")main='Proof #'+it.nonce+': vault '+it.vault+' g vs customers '+it.customers+' g<span class="sub '+(it.backed?'ok':'bad')+'">'+(it.backed?'fully backed':'shortfall')+'</span>';
  if(it.kind==="price")main='Gold now '+usd(it.price)+'<span class="sub">price feed update</span>';
  if(it.kind==="wallet")main=short(it.wallet)+'<span class="sub">'+(it.partner||'')+'</span>';
  if(["frozen","unfrozen"].includes(it.kind))main=short(it.wallet);
  if(it.kind==="shortfall")main='Vault '+it.vault+' g below customers '+it.customers+' g<span class="sub bad">minting paused</span>';
  if(["paused","resumed"].includes(it.kind))main='Minting '+(it.kind==="paused"?"paused":"resumed");
  return '<span class="tag '+m[0]+'">'+m[1]+'</span><div class="main">'+main+'</div><div>'+txl(it.tx)+'<span class="mono" style="display:block">block '+it.block+'</span></div><div class="t">'+when(it.ts)+'</div>';
}
function add(it,fresh){const d=document.createElement("div");d.className="row"+(fresh?" new":"");d.innerHTML=view(it);fresh?$("feed").prepend(d):$("feed").append(d);}
function stats(s){$("supply").textContent=s.supply+" g";$("price").textContent=usd(s.price);$("trades").textContent=s.trades;
 if(s.proof){$("reserve").textContent=s.proof.backed?"100% backed":"Shortfall";$("reserve").className=s.proof.backed?"ok":"bad";$("reserveSub").textContent="proof #"+s.proof.nonce+": "+s.proof.vault+" g in vault";}}
$("net").textContent="chain "+S.chainId+(S.chainId===80002?" · Polygon Amoy":" · local Anvil");
S.feed.forEach(it=>add(it,false));stats(S);
const es=new EventSource("/events");
es.addEventListener("item",e=>add(JSON.parse(e.data),true));
es.addEventListener("state",e=>stats(JSON.parse(e.data)));
es.addEventListener("ping",()=>{$("dot").className="dot"});
es.addEventListener("down",()=>{$("dot").className="dot off"});
es.onerror=()=>{$("dot").className="dot off"};
</script></body></html>`;

http
  .createServer((req, res) => {
    if (req.url === "/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(PAGE.replace("${STATE}", JSON.stringify(state).replace(/</g, "\\u003c")));
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`MOHAR live ledger: http://localhost:${PORT}  (chain ${chainId}, ${RPC_URL})`);
    console.log("Ctrl+C to stop.");
  });
