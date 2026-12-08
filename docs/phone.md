# Showing the apps on a phone

MOHAR Bank, MOHAR Wallet and the partner portal run on the laptop as usual. A Cloudflare quick
tunnel gives each one a temporary HTTPS address that a phone can open from anywhere, over Wi-Fi
or mobile data. Nothing moves off the laptop: the API keys, the Amoy keys and the data file stay
where they are, and the phone only ever sees the web pages.

HTTPS matters for the portal: its sign-in cookie is marked Secure as soon as it is served from
anywhere but `http://localhost`, so a plain `http://192.168…` address would not work.

## Once: install cloudflared (WSL)

```bash
mkdir -p ~/.local/bin
curl -L -o ~/.local/bin/cloudflared \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x ~/.local/bin/cloudflared
cloudflared --version
```

No Cloudflare account is needed for quick tunnels.

## Every time: one command

```bash
pnpm phone
```

`scripts/phone.sh` starts the tunnels, the chain, the contracts, the API and the three apps, then
checks every phone address end to end through Cloudflare (the page loads and the app is
installable) and prints each address with a QR code. Scan it, then in Chrome: menu →
**Install app**. Installed, each app opens full screen from its own icon and shows in the phone's
app list. Ctrl+C stops everything; logs are in `.phone/`.

The local chain is saved to `.phone/chain-state.json` when it stops (and every 10 seconds), and
the next `pnpm phone` continues from it: same contracts, balances and history, and the API keeps
its records because the chain's first block is unchanged. To start again from nothing:

```bash
pnpm phone --fresh
```

## By hand (what the script does)

1. Start the tunnels first, one terminal each, and note the `https://….trycloudflare.com`
   address each prints. The addresses change every time a tunnel starts.

   ```bash
   cloudflared tunnel --url http://localhost:3000   # bank
   cloudflared tunnel --url http://localhost:3001   # wallet
   cloudflared tunnel --url http://localhost:3002   # portal
   ```

2. Start the chain and the API, telling the API the portal's tunnel address:

   ```bash
   pnpm chain
   pnpm contracts:deploy:local
   PORTAL_ORIGINS=http://localhost:3002,https://<portal-address>.trycloudflare.com \
     pnpm --filter @mohar/api dev
   ```

3. Start the apps, allowing the tunnel's hostnames (`PHONE_HOSTS`, see `next.config.ts`):

   ```bash
   PHONE_HOSTS='*.trycloudflare.com' pnpm --filter @mohar/demo-bank dev
   PHONE_HOSTS='*.trycloudflare.com' pnpm --filter @mohar/demo-bank dev:wallet
   PHONE_HOSTS='*.trycloudflare.com' pnpm --filter @mohar/portal dev
   ```

4. Open the three addresses on the phone. In Chrome, menu → **Install app** puts each one on
   the home screen with its own icon (app/manifest.ts in each app).

The phone works only while the laptop, the servers and the tunnels are running. `PHONE_HOSTS`
unset keeps the apps on localhost only, exactly as before.
