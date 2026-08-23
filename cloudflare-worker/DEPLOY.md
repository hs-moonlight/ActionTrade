# ActionTrade — Cloudflare Worker proxy (Twelve Data): setup & deployment

This Worker sits between your GitHub Pages app and **Twelve Data**. It keeps your API
key off the browser, adds CORS headers, and caches responses so you stay well under
the free daily credit budget.

> **Why Twelve Data?** Its free tier allows ~800 requests/day (vs Alpha Vantage's 25),
> includes the daily + weekly history this app needs, and works reliably from a
> Cloudflare Worker's server IP. Alpha Vantage's free tier throttles requests coming
> from shared datacenter IPs, which made it unusable behind a Worker.

Files:
- `worker.js` — the proxy code
- `wrangler.toml` — config (only used for the CLI path)

---

## Already set up the Alpha Vantage version? Migrate in 3 steps

If you previously deployed the Alpha Vantage Worker, you do **not** need to recreate it:

1. **Get a Twelve Data key** (see below) and, in your Worker → **Bindings / Variables and
   Secrets**, **delete** the old `AV_KEY` secret and **add** a new secret named `TD_KEY`
   with your Twelve Data key (tick **Secret/Encrypt**).
2. Open the Worker's **Edit code** editor, delete everything, paste in the new `worker.js`,
   and **Deploy**.
3. Keep your existing KV binding (`CACHE`) as-is. Done — skip to **Test it** below.

---

## Get a Twelve Data API key (free)

1. Go to https://twelvedata.com/pricing and sign up for the free **Basic** plan (no card).
2. Open your dashboard → **API Keys**, and copy your key.

---

## Path A — Deploy from the Cloudflare dashboard (recommended, no install)

### 1. Create a Cloudflare account
1. Go to https://dash.cloudflare.com/sign-up, sign up, and verify your email. No card needed.

### 2. Create the Worker
1. Sidebar → **Compute (Workers)** / **Workers & Pages** → **Create application** → **Create Worker**.
2. When asked how to start, choose **Start with Hello World**.
3. Name it `actiontrade-proxy` → **Deploy**.
4. Click **Edit code**, delete the sample, paste the entire contents of `worker.js`, then **Deploy**.

Your Worker is live at: `https://actiontrade-proxy.<your-subdomain>.workers.dev`

### 3. Add your Twelve Data key as a secret
1. Open the Worker → **Settings** (or **Bindings** tab, depending on your dashboard version)
   → **Variables and Secrets** → **Add**.
   - Name: `TD_KEY`   (exactly this, case-sensitive)
   - Value: your Twelve Data key
   - Tick **Secret / Encrypt**.
2. Save. (Secrets apply to new requests automatically — no redeploy needed.)

### 4. (Recommended) Add the KV cache
1. Sidebar → **Storage & Databases** → **KV** → **Create a namespace**, name it `actiontrade-cache`.
2. Worker → **Bindings** → **Add binding** → **KV namespace**:
   - Variable name: `CACHE`   (exactly this)
   - Namespace: `actiontrade-cache`
3. Save. (Skip this and the Worker still works — it just won't cache.)

### 5. Test it
Open (replace the subdomain):
`https://actiontrade-proxy.<your-subdomain>.workers.dev/daily?ticker=IONQ`
You should see JSON with `"status":"ok"` and a `"values": [ ... ]` array of daily bars.
Reload and the `X-Cache` response header flips `MISS` -> `HIT` (browser dev-tools Network tab).

---

## Path B — Deploy with the Wrangler CLI (optional)

Requires Node.js (https://nodejs.org).

```bash
npm install -g wrangler
wrangler login

# from the folder with worker.js and wrangler.toml:
wrangler kv namespace create CACHE        # optional; paste id into wrangler.toml, uncomment the block
wrangler secret put TD_KEY                 # paste your Twelve Data key when prompted
wrangler deploy
```

---

## Point the app at your Worker

1. Open the ActionTrade app (index.html).
2. In **Price data**, paste your Worker URL into **Cloudflare Worker URL**, e.g.
   `https://actiontrade-proxy.<your-subdomain>.workers.dev`
3. Leave the API-key field blank (the key lives on the Worker).
4. Enter a ticker → **Calculate plan**.

---

## Notes & tuning

- **Cache duration** lives in `worker.js`: 12 h weekly, 5 min daily. Adjust the `ttl` seconds.
- **Credits:** each daily or weekly lookup for a new ticker is 1 Twelve Data credit. With the
  cache, repeat calculations on a ticker you've already pulled cost nothing.
- **CORS is locked** to the origins in the `ALLOWED_ORIGINS` array near the top of `worker.js`
  (currently `https://hs-moonlight.github.io`). To allow another site — or local testing —
  add its origin (e.g. `http://localhost:8000`) to that array and redeploy. A browser on any
  other origin will be blocked; direct URL tests in the address bar still work (no Origin header).
- **Symbols:** Twelve Data covers US equities and ETFs on the free tier. Some non-US or exotic
  symbols may require a paid plan; you'll see an error message in the response if so.
