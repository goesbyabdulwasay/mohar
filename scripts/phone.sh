#!/usr/bin/env bash
#
# One command to show MOHAR Bank, MOHAR Wallet and the partner portal on a phone (docs/phone.md).
#
#   pnpm phone            continue where you left off (same chain, balances and history)
#   pnpm phone --fresh    start again from an empty chain
#
# Starts a Cloudflare quick tunnel per app, the local chain, the contracts, the API and the three
# apps; then checks every phone address end to end (through Cloudflare, as the phone will) and
# prints each with a QR code. Ctrl+C stops everything. Logs: .phone/*.log
#
# Needs Foundry (anvil, forge) and cloudflared on PATH. Keys and data stay on this laptop.
set -euo pipefail
cd "$(dirname "$0")/.."

LOGS=.phone
# The local chain is saved here when it stops (and every 10 s), and loaded on the next start.
CHAIN_STATE=$LOGS/chain-state.json
mkdir -p "$LOGS"
rm -f "$LOGS"/*.log
if [[ "${1:-}" == "--fresh" ]]; then
  rm -f "$CHAIN_STATE"
  echo "Starting fresh: empty chain, new contracts."
fi

for tool in anvil forge cloudflared curl; do
  command -v "$tool" >/dev/null || { echo "Missing $tool: see docs/phone.md" >&2; exit 1; }
done
for port in 8545 4000 3000 3001 3002; do
  if curl -s -o /dev/null "http://127.0.0.1:$port"; then
    echo "Port $port is already in use: stop the servers you started before (Ctrl+C), then run again." >&2
    exit 1
  fi
done

# Stop every process this script started, whatever way it ends.
cleanup() {
  trap "" EXIT INT TERM HUP # once only: kill 0 below signals this script too
  echo
  echo "Stopping…"
  kill 0 2>/dev/null
}
trap cleanup EXIT INT TERM HUP

# wait_for <what> <seconds> <command…>: retries the command once a second.
wait_for() {
  local what=$1 seconds=$2
  shift 2
  for _ in $(seq "$seconds"); do
    if "$@" >/dev/null 2>&1; then echo "  ✓ $what"; return 0; fi
    sleep 1
  done
  echo "  ✗ $what did not start: see $LOGS/" >&2
  exit 1
}

echo "1/5 Tunnels"
declare -A URL
TUNNEL_URL="https://[a-z0-9]+(-[a-z0-9]+)+\\.trycloudflare\\.com"
for app in bank:3000 wallet:3001 portal:3002; do
  name=${app%%:*} port=${app##*:}
  cloudflared tunnel --no-autoupdate --url "http://localhost:$port" >"$LOGS/tunnel-$name.log" 2>&1 &
done
for name in bank wallet portal; do
  # The address is words joined by hyphens; cloudflared also logs "trycloudflare.com" earlier.
  wait_for "$name tunnel" 60 grep -Eq "$TUNNEL_URL" "$LOGS/tunnel-$name.log"
  URL[$name]=$(grep -Eo "$TUNNEL_URL" "$LOGS/tunnel-$name.log" | head -1)
  echo "    ${URL[$name]}"
done

echo "2/5 Chain and contracts"
anvil --silent --state "$CHAIN_STATE" --state-interval 10 >"$LOGS/chain.log" 2>&1 &
wait_for "chain" 30 curl -sf -X POST -H 'content-type: application/json' \
  --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:8545
# A saved chain already has the contracts: deploying again would give new addresses and an
# empty token, so deploy only when the token from the last deployment is not on this chain.
token=$(node -e 'try{console.log(require("./contracts/deployments/31337.json").moharToken)}catch{}')
code=""
if [[ -n "$token" ]]; then
  code=$(curl -sf -X POST -H 'content-type: application/json' \
    --data "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_getCode\",\"params\":[\"$token\",\"latest\"]}" \
    http://127.0.0.1:8545 | grep -o '"result":"0x[0-9a-f]\+' || true)
fi
if [[ -n "$code" ]]; then
  echo "  ✓ continuing the saved chain (balances and history kept)"
else
  (cd contracts && forge script script/Deploy.s.sol --rpc-url local --broadcast) >"$LOGS/deploy.log" 2>&1 ||
    { echo "  ✗ deploy failed: see $LOGS/deploy.log" >&2; exit 1; }
  echo "  ✓ contracts deployed (new chain)"
fi

echo "3/5 API"
PORTAL_ORIGINS="http://localhost:3002,${URL[portal]}" \
  pnpm --filter @mohar/api dev >"$LOGS/api.log" 2>&1 &
wait_for "API" 60 curl -sf http://127.0.0.1:4000/v1/health

echo "4/5 Apps"
export PHONE_HOSTS="*.trycloudflare.com"
pnpm --filter @mohar/demo-bank dev >"$LOGS/bank.log" 2>&1 &
pnpm --filter @mohar/demo-bank dev:wallet >"$LOGS/wallet.log" 2>&1 &
pnpm --filter @mohar/portal dev >"$LOGS/portal.log" 2>&1 &
# The first request compiles the page, so allow time.
wait_for "MOHAR Bank" 120 curl -sf http://localhost:3000/login
wait_for "MOHAR Wallet" 120 curl -sf http://localhost:3001/login
wait_for "Partner portal" 120 curl -sf http://localhost:3002/login

echo "5/5 Phone addresses, checked through Cloudflare"
for name in bank wallet portal; do
  wait_for "$name: page" 60 curl -sf "${URL[$name]}/login"
  wait_for "$name: installable (manifest)" 30 curl -sf "${URL[$name]}/manifest.webmanifest"
done

qr() { node -e 'require("qrcode").toString(process.argv[1],{type:"terminal",small:true},(e,s)=>console.log(s))' "$1"; }
echo
echo "Everything is running. On the phone, open each address in Chrome, then menu → Install app."
for name in bank wallet portal; do
  echo
  echo "  $name: ${URL[$name]}"
  (cd portal && qr "${URL[$name]}") || true
done
echo "Keep this terminal open. Ctrl+C stops everything."
wait
