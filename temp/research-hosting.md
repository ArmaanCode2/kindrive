# KinDrive: free hosting, capacity, backend language and overload handling

All sources were checked on **2026-12-11**. Every claim cites a URL. "Page date" means the date the page shows, or its `dateModified` metadata where the visible text has none. This file builds on `research-netcode.md` and does not redo it. Numbers taken from that file are marked "(netcode file)" and their inputs were re-checked today where they come from a pricing page.

The labels match the netcode file:

- **Sourced:** the cited page says it.
- **Arithmetic:** my own calculation from sourced inputs or stated assumptions. The working is shown.
- **Design:** my proposal. No source makes this claim.
- **Unverified:** I could not confirm it from an official or primary source.
- **Snippet-only:** the page returned HTTP 403 to my fetch, so the claim rests on a search-engine snippet.

---

## 0. Answers in brief

1. **How many players can a free server handle? Can it handle 100, and how many lobbies?**
   - With Architecture A (cars go peer-to-peer and the server is only a control plane) on Cloudflare Workers + Durable Objects Free: **yes, 100 concurrent players (about 13 eight-player lobbies) fit.**
     - Durable Object requests allow 100 players for 24 h/day, using about 82% of the daily request quota.
     - The binding limit for all-day play is **Cloudflare TURN's 1,000 GB/month**. It covers 100 concurrent players for about **11-23 hours a day** on a monthly average, depending on how many players need a relay and how Cloudflare bills the relay legs.
     - In a 4-hour evening peak the ceiling is roughly **280-565 concurrent players (35-70 lobbies)** at a 22% relay share. TURN binds there; DO requests alone would allow about 660.
   - With Architecture B (the server relays all car state): **no.**
     - On Cloudflare Free, 100 players exhaust the daily request quota in about **17 minutes**.
     - On Railway Free ($5/month credit), 100 players last about **0.5-1.2 hours a day** before egress spending runs out.
2. **Best free hosting with no card:**
   - **Cloudflare Workers + Durable Objects** for the lobby, signalling and arbitration.
   - **GitHub Pages** (or Vercel Hobby, non-commercial) for the game files. This keeps the menu up if the Worker quota runs out; Workers static assets serve as a second copy.
   - **Cloudflare Realtime TURN**, but whether TURN can be enabled without a card is **contested**. Section 1.3 gives the test to run.
   - **Railway Free** is the only container host whose official page says "no credit card". **Render Free** works without a card but includes only 5 GB/month of outbound bandwidth.
3. **Backend language:**
   - Use **TypeScript**. On Cloudflare it is the native language, and the two things Cloudflare bills (requests, and wall-clock duration at a fixed 128 MB) do not shrink with a faster language.
   - "JS takes a lot of CPU" is not true at this load. Architecture A sends the server about 12.5 messages/s for 100 players. Node handles tens of thousands of WebSocket messages per second on one core.
   - Go, or Node or Bun with uWebSockets, only becomes worth it on a paid VPS with tens of thousands of connections.
4. **"Server is busy":**
   - The room Durable Object enforces the per-lobby cap.
   - A singleton **gatekeeper Durable Object** enforces a global player cap and a **daily-budget gate**, fed by a cron job that reads Cloudflare's analytics.
   - Joins go through an HTTP preflight that returns typed errors: HTTP 503 with `Retry-After`. The client then retries with full-jitter backoff.
   - The client detects the case where the Worker quota is exhausted and its code cannot run at all, by comparing a static probe with an API probe.
5. **3-4 free servers with "send me to one that isn't full"** (section E):
   - **Several free accounts on the same provider:** prohibited or risky.
     - Explicit rules: Railway allows "one account per person", and Supabase's free project limit applies "across all organizations" a person owns.
     - General circumvention clauses that would likely apply: Cloudflare forbids use "intended to circumvent … usage limits, quotas", and Vercel and Render ban circumventing limits.
   - **One account each on different providers:** I found nothing against it.
   - **Routing:** a static server list plus a client-side least-loaded pick, with the server ID as the first character of the room code.
   - **Portable code:** room logic in plain TypeScript, with a Durable Object adapter and a Node `ws` adapter.
   - **It mostly buys resilience.** For Architecture A, the shared TURN pool stays the ceiling.
   - **Vercel Hobby** works for the static front-end and a status aggregator, but it is non-commercial only. Its WebSockets close at 300 s, so it cannot host game rooms.

---

## 1. Free hosts (checked 2026-12-11)

### 1.1 Comparison table

"WS" means persistent WebSocket support.

| Host | Card required? | WS? | Free limits that matter | Languages | Terms / disqualifiers | Sources (page date) |
|---|---|---|---|---|---|---|
| **Cloudflare Workers + Durable Objects (Workers Free plan)** | **No (sourced).** Product pages say "Start building for free — no credit card required." This is the same site-wide footer discounted for TURN in 1.3. I accept it here because no contrary report exists and the Workers Free plan is the default for new accounts. | **Yes.** DO WebSocket Hibernation API, up to 32,768 hibernatable WebSockets per object. | **Workers:** 100,000 requests/day, 10 ms CPU per request, 128 MB per isolate, 5 Cron Triggers.<br>**DOs:** 100,000 requests/day; 13,000 GB-s/day; incoming WS messages billed 20:1, outgoing free; billed at 128 MB regardless of use; SQLite only, 5 GB total, 5M rows read/day, 100,000 rows written/day.<br>**Reset:** 00:00 UTC. | JS/TS native. Python (DO bindings listed). Rust via workers-rs (crate `worker` 0.9.0, 2026-11-11, has the DO hibernation API). | Developer Platform terms: Cloudflare "may temporarily limit … the number of requests" if processing them "would put an undue burden on the Cloudflare network". No game or WebSocket prohibition found. | [products/workers](https://www.cloudflare.com/products/workers/), [DO product page](https://www.cloudflare.com/developer-platform/products/durable-objects/) (HTML grep, 2026-12-11); [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) (2026-11-25); [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) (2026-11-13); [DO limits](https://developers.cloudflare.com/durable-objects/platform/limits/) (2026-11-13); [DO State API](https://developers.cloudflare.com/durable-objects/api/state/) (2026-09-30); [terms](https://www.cloudflare.com/service-specific-terms-developer-platform/) (updated 2026-09-28) |
| **Cloudflare Realtime TURN** | **Contested (unverified).** See 1.3. | n/a | 1,000 GB/month free, shared with SFU, then $0.05/GB of egress from Cloudflare to the client. STUN free and unlimited. Credentials last up to 48 h. No stated allocation limit. | Any (REST call for credentials) | Realtime terms: "may not use Cloudflare Realtime to operate or enable any telecommunications service". Cloudflare may "temporarily limit the number of concurrent video calls". | [Realtime pricing](https://developers.cloudflare.com/realtime/pricing/) (2026-09-22); [TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/) (2026-07-14); [TURN overview](https://developers.cloudflare.com/realtime/turn/) (2026-09-25) |
| **Workers static assets / Cloudflare Pages** (game files) | No (same account) | n/a | Static asset requests are "free and unlimited". Pages: 500 builds/month, 20,000 files, 25 MiB per file. | Static | Requests matched by `run_worker_first` get **429** once the free limit is exceeded. | [static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) (2026-11-12); [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) (2026-11-28) |
| **GitHub Pages** (game files, fallback) | Not stated on the limits page (unverified). Pages for public repos is part of GitHub Free. | n/a | 1 GB site, 100 GB/month soft bandwidth, 10 builds/hour soft limit | Static | Not "to run your online business" or sites "primarily directed at … commercial transactions". | [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) |
| **Deno Deploy** | Not stated | Not stated on the pricing page | Free: 1M requests/month, 20 GiB egress, 10 h active CPU, 150 GiB-hr memory time, 10 apps | JS/TS | **Disqualified: shutting down.** Deno joined Cloudflare on 2026-10-09, and Deploy "will continue operating for six months before shutting down". The pricing page banner says it "will be sunset in April 2027". | [Deno blog](https://deno.com/blog/cloudflare) (2026-10-09); [pricing](https://deno.com/deploy/pricing) |
| **Render Free** | **No (sourced by implication).** The docs say "If you haven't added a payment method, Render instead suspends all of your Free services" when bandwidth runs out. | Yes. "WebSocket messages from existing connections" count as activity. | 750 instance-hours/month; 0.1 CPU / 512 MB; sleeps after 15 min without inbound traffic, about 1 min to wake; **5 GB/month outbound** on Hobby, then $0.15/GB. Exceeding without a card suspends all free services for the month. | Any | "Do not use them for production applications." "Render might restart a Free web service at any time." Services with "an uncommonly high volume of traffic" may be suspended. | [Render free docs](https://render.com/docs/free); [Render pricing](https://render.com/pricing) |
| **Koyeb** | **Yes.** "We require a credit card to prevent fraud and abuse", with a $29 pre-authorisation hold. | Yes | 1 free instance (512 MB, 0.1 vCPU, 2 GB SSD) in Frankfurt or Washington DC; scales to zero after 1 h without traffic | Any | **Disqualified (card).** | [Koyeb pricing FAQ](https://www.koyeb.com/docs/faqs/pricing) (updated 2026-05-27); [instances](https://www.koyeb.com/docs/reference/instances) (2026-05-27) |
| **Railway Free** | **No.** "$5 of resource usage each month, no credit card". | Yes. Services sleep "after 5 to 10 minutes without outbound traffic". | $5/month credit (no rollover). 1 project, up to 3 services, each ≤1 vCPU and 0.5 GB RAM. RAM $10/GB-month, CPU $20/vCPU-month, egress $0.05/GB. "When the $5 runs out, your services stop until the next billing cycle". | Any | Separate 30-day trial with $5 one-time credit | [Railway free trial/plan](https://docs.railway.com/reference/pricing/free-trial); [Railway plans](https://docs.railway.com/reference/pricing/plans) |
| **Fly.io** | **Effectively yes.** $1 credit without a card; $5/month usage needs a card. "All organizations (except for Linked Organizations) require a credit card on file." | Yes | Up to 3 Machines; smallest $2.19/month | Any | **Disqualified (card)** | [Fly pricing](https://docs.fly.io/about/pricing) |
| **Oracle Cloud Always Free** | **Yes.** "most users need a mobile phone number and a credit card". | Yes (VM) | The doc page mentions up to 2 OCPUs / 12 GB across Ampere A1 instances (older marketing said more; unverified) | Any | **Disqualified (card)** | [OCI Free Tier doc](https://docs.oracle.com/iaas/Content/FreeTier/freetier.htm) |
| **Google Cloud e2-micro** | **Yes.** Free Trial: "you must provide a credit card or other payment method". Free Tier: "A Google Cloud billing account is required". | Yes (VM) | 1 e2-micro in us-west1, us-central1 or us-east1; 30 GB disk; **1 GB/month egress** | Any | **Disqualified (billing account)** | [GCP free features](https://docs.cloud.google.com/free/docs/free-cloud-features) |
| **AWS Free plan** | "No. A payment method isn't required to sign up for most new customers" (AWS may still ask) | Yes | $100-200 credits; "You cannot extend your Free plan beyond 6 months" | Any | **Not sustainable (ends at 6 months)** | [AWS Free Tier FAQ](https://aws.amazon.com/free/faqs/) |
| **Azure free account** | **Yes.** Phone plus a non-prepaid credit or debit card (search summary of the Microsoft FAQ). Azure for Students needs no card, only an academic email. | Yes | $200 credit for 30 days | Any | **Disqualified (card)** | [Azure free account FAQ](https://azure.microsoft.com/free/free-account-faq) (via search); [Azure free services](https://azure.microsoft.com/en-us/pricing/free-services) |
| **Hugging Face Spaces** | n/a | Docker Spaces only. Outbound requests limited to ports 80, 443 and 8080. | CPU Basic hardware (2 vCPU, 16 GB) is free, **but** "Gradio and Docker Spaces run on compute and require a paid plan to create". Free hardware sleeps when unused. | Any (Docker) | **Disqualified:** only Static Spaces are free | [Spaces overview](https://huggingface.co/docs/hub/spaces-overview) |
| **Supabase Realtime (Free)** | Not stated on the pricing page (unverified) | Managed | 200 concurrent connections, 100 messages/s, 100 channel joins/s, 2M messages/month. A broadcast counts "one message sent plus one message per subscribed client". Projects pause after 1 week of inactivity; 2 active projects. | JS client | Over quota: email notice and a "grace period" | [Realtime limits](https://supabase.com/docs/guides/realtime/limits); [pricing](https://supabase.com/pricing); [message counting](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages) |
| **Firebase Realtime Database (Spark)** | **No.** "No payment method needed". | Managed | **100 simultaneous connections**, 1 GB stored, 10 GB/month download | SDKs | Hard 100-connection cap | [Firebase pricing](https://firebase.google.com/pricing); [RTDB limits](https://firebase.google.com/docs/database/usage/limits) |
| **Ably (Free)** | **No.** "No credit card is required to sign up." | Managed | 6M messages/month, 500 concurrent connections, 500 channels. Over the limit: "1,600 messages per hour until the start of the following month". Counts 1 inbound plus 1 per subscriber, plus an echo by default. | SDKs | n/a | [Ably free package](https://ably.com/docs/platform/pricing/free); [message counting FAQ](https://faqs.ably.com/how-does-ably-count-messages) (search summary) |
| **Pusher Channels (Sandbox)** | Not stated | Managed | 200k messages/day, 100 concurrent connections. "if you publish one message to 50 subscribers, that's 51 messages" (search summary). | SDKs | n/a | [Pusher pricing](https://pusher.com/channels/pricing/) |
| **PeerJS cloud server** | No account | Signalling only | "Use our free cloud server or host your own PeerServer". No published limits or SLA. | JS | No arbiter, clock or global cap | [peerjs.com](https://peerjs.com/) |
| **Trystero** (signalling over public Nostr, MQTT, BitTorrent and others) | No account | Signalling only | "Trystero skips the backend entirely". Offers are "encrypted with AES-256-GCM before touching any relay". Reliability of the public relays is not documented. | JS | Third-party relays with no SLA; no arbiter or global cap | [github.com/dmotz/trystero](https://github.com/dmotz/trystero) |
| **Metered free TURN** | **No.** "No credit card required". | TURN | **500 MB/month** (ingress plus egress) | Any | The [Open Relay page](https://www.metered.ca/tools/openrelay/) says "20 GB of free TURN Usage every month", which conflicts with the pricing page. Treat 20 GB as unverified. | [Metered pricing](https://www.metered.ca/pricing) |
| **Cloudflare TURN via a Hugging Face token** | No card | TURN | "10 GB of TURN bandwidth each month using just a Hugging Face access token" | n/a | Offered to **FastRTC** users. Whether a game may use it is unverified. Not recommended. | [Cloudflare blog](https://blog.cloudflare.com/introducing-cloudflare-realtime-and-realtimekit/) (2025-04-09) |

### 1.2 What survives the "no card, sustainable, can run a server" filter

| Role | Usable no-card options |
|---|---|
| Control plane (lobby, signalling, arbiter, clock) | **Cloudflare Workers + DO** (best fit). **Railway Free** (a container; $5/month credit). **Render Free** (sleeps, restarts at random, 5 GB/month egress). |
| Static game files | Workers static assets (free and unlimited), Cloudflare Pages, GitHub Pages |
| TURN | Cloudflare Realtime (card status contested), Metered (500 MB/month), Open Relay (20 GB claimed, unverified) |
| Signalling without your own server | Trystero public relays, PeerJS cloud. Both lack an arbiter and a global cap, so they are a fallback at most. |

The managed pub/sub services (Supabase, Firebase, Ably, Pusher) cannot carry Architecture B (section 2.4). They could carry Architecture A signalling, but their connection caps (100-500) become a hard player cap.

### 1.3 Cloudflare TURN card status: contested

- **For no card (sourced):** the Workers, Durable Objects and TURN/SFU product pages all carry the same footer sentence: "Start building for free — no credit card required." I confirmed it by fetching the HTML of https://www.cloudflare.com/products/turn-sfu/ on 2026-12-11. It is a site-wide call to action, not a TURN-specific billing statement.
- **Against (snippet-only):** a Cloudflare Community feature request titled "No-CC TURN free tier" (https://community.cloudflare.com/t/no-cc-turn-free-tier/846152, 403 on fetch, about late 2025 per the search summary) reports that "you get hit by the billing screen when you go to set up the TURN server".
- **Also against:** a streamlit-webrtc PR merged 2026-09-18 removed its "no credit card" claim for Cloudflare TURN, "which the Cloudflare FAQ does not state" (https://github.com/whitphx/streamlit-webrtc/pull/2622).
- **Official docs are silent.** The pricing, TURN overview and FAQ pages do not say whether a payment method is needed. They also don't say what happens at 1,000 GB on an account with no card.
- **Test before committing (design):** on a card-less Cloudflare account, open Dashboard → Realtime → TURN and try to create a TURN key. If a billing screen appears, use the fallbacks below and expect some players to fail to connect.
- **Fallback sizes (arithmetic):** a relayed player uses about 18.6 KB/s each way (netcode file), so about 134 MB/hour counting both directions.
  - Metered's 500 MB/month: 500 ÷ 134 ≈ **3.7 relayed-player-hours per month**. That is only enough for testing.
  - Open Relay's claimed 20 GB: 20,000 ÷ 134 ≈ **149 relayed-player-hours per month**.
  - Relaying those players through the DO WebSocket instead costs 3,600 billed DO requests per player-hour (section 2.3), so it is no rescue at scale.

---

## 2. Capacity math

### 2.1 Inputs

| Input | Value | Label and source |
|---|---|---|
| DO free requests | 100,000/day, reset 00:00 UTC | Sourced: [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| DO free duration | 13,000 GB-s/day, billed at 128 MB per active object | Sourced: same page |
| Incoming WS messages | Billed 20:1. Outgoing messages and protocol pings are free. "A request is needed to create a WebSocket connection." | Sourced: same page |
| RPC calls | "Every RPC method call on a Durable Objects stub is its own RPC session and therefore a single billed request". Alarm invocations count as requests too. | Sourced: same page (`index.md` version) |
| Hibernation | "Durable Objects that are idle and eligible for hibernation are not billed for duration". The pricing page's hibernation example bills duration as messages × 10 ms. | Sourced: same page |
| Workers free requests | 100,000/day; exceeding gives error 1027 | Sourced: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| TURN free | 1,000 GB/month of egress | Sourced: [Realtime pricing](https://developers.cloudflare.com/realtime/pricing/) |
| Control traffic per 8-player room (Architecture A) | Clock ping every 10 s per client (0.1 msg/s per player) plus about 0.2 msg/s of other control messages per room | Design (netcode file, sections 3.4 and 6) |
| Signalling burst | About 340 messages per 8-player mesh setup | Arithmetic estimate (netcode file, 3.4) |
| Relayed player's TURN traffic | 18.6 KB/s ≈ 67 MB/hour downstream. If the relay-to-peer leg is also billed, about 134 MB/hour. | Arithmetic with estimated packet overhead (netcode file, 3.3 and 3.5). The overhead is unverified. |
| Share of players needing TURN | 22% (callstats, 2016). Range 12-25%. | Sourced but old (netcode file, 1.4). Planning assumption. |
| Architecture B server egress per player | 15.1 KB/s if each message is forwarded; 6.1 KB/s if batched per tick | Arithmetic with estimated overhead (netcode file, 3.3) |
| Average play session | 30 minutes | Design assumption |

### 2.2 Architecture A on Cloudflare Workers + DO Free (recommended)

**DO requests per player-hour (arithmetic):**

| Item | Calculation | Billed DO requests |
|---|---|---|
| Clock pings | 0.1 msg/s × 3,600 ÷ 20 | 18.0 |
| Other control messages | (0.2 ÷ 8) msg/s × 3,600 ÷ 20 | 4.5 |
| Gatekeeper lease refresh (design, 2.5 and 4.2) | 12 per room-hour ÷ 8 players | 1.5 |
| Per session: WS connect (1) + signalling share (340 ÷ 8 ÷ 20 = 2.1) + admit RPC (1) + room open/close share (0.25) = 4.4 | × 2 sessions/hour | 8.75 |
| **Total** | | **≈ 32.75** (≈ 28.4 with 60-minute sessions) |

**Daily DO budget:**

- Fixed overhead: about 2,880 status reads (a 30 s cache miss at one Cloudflare location) plus 96 cron runs ≈ 2,976. More locations mean more misses; see 4.5.
- Keep a 10% reserve (10,000) so running rooms can finish.
- Budget left for players: 100,000 − 2,976 − 10,000 = **87,024 requests/day**.
- 87,024 ÷ 32.75 = **2,657 player-hours/day**, or 2,963 without the reserve.

**Workers requests:** about 5 per session (status, join preflight, WS upgrade, TURN credentials, plus one spare), so about 10 per player-hour. 100,000 ÷ 10 = 10,000 player-hours/day. **Not binding.** Static files are free and unlimited.

**Duration:**

- With hibernation and no timers: about 510 handled messages per player-hour × 10 ms × 0.128 GB ≈ 0.65 GB-s per player-hour. 13,000 ÷ 0.65 ≈ **19,900 player-hours/day**. Not binding.
- **If hibernation is broken** (a `setTimeout`/`setInterval`, or `ws.accept()` instead of `ctx.acceptWebSocket()`), each room bills 460.8 GB-s/hour = 57.6 GB-s per player-hour. Capacity collapses to 13,000 ÷ 57.6 ≈ **226 player-hours/day**, and duration becomes the binding limit. Hibernation discipline is mandatory.

**DO SQLite writes:** 100,000 rows written/day free (sourced, DO pricing). Persist only lobby structure (start, seed, seats), not every claim. Each `setAlarm()` also counts as a row write.

**TURN (monthly, per player-hour = relayed share × MB per relayed hour):**

| Relayed share | Legs billed | MB per player-hour | Player-hours per month | Per day (30 days) | Concurrent players, 24/7 | Hours/day at 100 players |
|---|---|---|---|---|---|---|
| 12% | client leg only | 8.0 | 124,378 | 4,146 | 173 | 41 (all day) |
| 12% | both legs | 16.1 | 62,189 | 2,073 | 86 | 20.7 |
| **22%** | client leg only | 14.7 | 67,843 | 2,261 | 94 | **22.6** |
| **22%** | both legs | 29.5 | 33,921 | 1,131 | 47 | **11.3** |
| 25% | both legs | 33.5 | 29,851 | 995 | 41 | 10.0 |

**100 concurrent players (about 12.5 full eight-player lobbies, or 25 four-player lobbies):**

| Hours/day at 100 players | DO requests/day | % of 100k | TURN GB/month (22%; one leg / both legs) | Verdict |
|---|---|---|---|---|
| 2 | 9,526 | 9.5% | 88 / 177 | Fits easily |
| 4 | 16,076 | 16% | 177 / 354 | Fits |
| 8 | 29,176 | 29% | 354 / 708 | Fits |
| 24 | 81,576 | 82% | **1,061 / 2,123** | DO fits. **TURN exceeds 1,000 GB** after about 28 days (one leg) or 14 days (both legs). |

**Which limit runs out first (arithmetic):**

- **Steady every-day play:** TURN GB/month binds first at a 22% relay share. That is 47-94 concurrent players 24/7, against about 110 allowed by DO requests. At a 12% relay share with one leg billed, DO requests bind first.
- **One very busy day:** DO requests/day bind first, at about 2,657 player-hours. TURN is a monthly pool, so a single day cannot exhaust it.
- **Evening peak, all play in a 4-hour window:**
  - DO requests allow 2,657 ÷ 4 ≈ **664 concurrent players**.
  - TURN allows 565 (one leg) or 283 (both legs).
  - So **about 280-565 concurrent players, or 35-70 eight-player lobbies, at a 22% relay share**. About 660 is possible only if fewer players need TURN (for example 12% with one leg billed), which leaves DO requests as the binding limit.
- **Lobbies are not a separate limit.** Each lobby is its own DO, and the number of objects is "Unlimited" (DO limits page). Each DO has a soft limit of 1,000 requests/s, far above about 1 msg/s per room.

### 2.3 Architecture B on Cloudflare DO Free

- Billed requests per player-hour: 20 msg/s × 3,600 ÷ 20 = **3,600** (arithmetic).
- 100,000 ÷ 3,600 = **27.8 player-hours/day**:
  - one 8-player lobby for 3.47 h/day;
  - **100 concurrent players for about 17 minutes/day**;
  - about 1.2 players if spread over 24 hours.
- Duration (the room is never idle): 57.6 GB-s per player-hour gives 226 player-hours/day, so requests bind first.
- **Verdict: not viable for 100 players.** The netcode file reached the same conclusion for one room.

### 2.4 Architecture B elsewhere (no card)

- **Railway Free ($5/month).**
  - Assume about $1/month of base RAM and CPU for one small always-on service. This is an assumption: about 60 MB RSS × $10/GB-month plus idle CPU.
  - That leaves about $4 for egress at $0.05/GB, so about 80 GB/month.
  - Batched: 80,000 MB ÷ 22.0 MB per player-hour = 3,643 player-hours/month ≈ 121/day, so **100 players for about 1.2 h/day**.
  - Unbatched: 54.4 MB per player-hour gives 49/day, so **about 0.5 h/day**.
  - Once the $5 is spent, services stop until the next cycle (sourced).
  - CPU is not the limit; see section 3.3.
- **Render Free (5 GB/month outbound).** Batched: 5,000 ÷ 22 = 228 player-hours/month, so 100 players for **about 2.3 hours per month**. Exceeding the allowance without a card suspends all free services for the month.
- **Managed pub/sub, one 8-player room at 20 Hz.** That is 160 publishes/s; counting 1 + 7 deliveries per publish gives about 1,280 counted messages/s.
  - Supabase: 160 publishes/s already exceeds the "100 messages per second" cap, and 2M/month ≈ 26 minutes per month.
  - Ably: 6M/month ≈ 69-78 minutes per month.
  - Pusher: 200k/day ≈ 2.6 minutes/day, with a 100-connection cap.
  - Firebase RTDB: a 100-connection cap and 10 GB/month download.
  - **None is viable.**

### 2.5 Plain answer to "can it handle 100 players?"

- **Architecture A on Cloudflare Free:** yes, for **11-23 hours/day averaged over a month** (the TURN limit) and up to 24 h/day on DO requests. A realistic hobby pattern (100 players for a few evening hours) uses **under 20% of DO requests and under 40% of TURN**.
- **Architecture B:** no, on any no-card free host. About 17 min/day on Cloudflare, and about 0.5-1.2 h/day on Railway.
- **Set the global cap at 100 players / 13 lobbies to start.** Raise it after measuring real requests per player-hour and the relay share in the dashboards.

---

## 3. Backend language

### 3.1 Measurements found (do not merge into one ranking)

The benchmarks below differ in hardware, workload and who published them.

| Source | Workload | Result | Caveat |
|---|---|---|---|
| Lemire, "WebSocket servers in JavaScript … in 2026" (2026-10-10), [link](https://lemire.me/blog/2026/10/10/websocket-servers-in-javascript-node-js-bun-and-deno-in-2026/) | Ping-pong over loopback, server pinned to 1 core, Xeon Gold 6548N | Round trips/s: C relay 54,000; **Node 26 + uWebSockets.js 49,000**; **Node + ws 45,000**; Bun + ws 41,000; Deno.serve 40,000; Bun.serve 37,000; Deno + ws 34,000 | One pair of clients. Measures latency and throughput, not memory. |
| wpixel-benchmark (run 2026-10-04, "Treat these numbers as provisional"), [link](https://github.com/mokyabun/wpixel-benchmark) | OCI A1 ARM. Echo (64 B, 100 connections) and 20-user chat rooms. | Echo msg/s on 1 core: Rust axum 83,624; Bun 69,546; Go coder/websocket 41,640; **Node ws 27,291**. Max users per core in rooms: Bun ≥40k, Rust 20k, Go 10k, Node 5k. Memory per user: Bun 7 KB, Node 26 KB, Go 56 KB, Rust 142 KB. | Hobby project, work in progress. Per-user memory includes per-member queues, so it is not an idle-connection figure. Conflicts with Lemire on Bun vs Node because the workloads differ. |
| AnyCable 2026 comparison, [link](https://anycable.io/compare/nodejs-websocket/) | 1M idle connections on a Railway box | **uWebSockets.js 5.4 KB per idle connection** (1,018,366 held, 5.45 GB). Socket.io about 52 KB, capped at about 120k. | Published by a vendor that is one of the tested products. Hardware description is inconsistent. `ws` not tested. |
| Microsoft, ASP.NET Core 6 performance (2022-01-27), [link](https://devblogs.microsoft.com/dotnet/performance-improvements-in-aspnet-core-6) | 10,000 idle WSS connections | net6.0: 160.8 MB (arithmetic: about 16 KB per connection including TLS). net5.0: 603.1 MB. | Older .NET version. Includes TLS. |
| Mail.ru, "A Million WebSockets and Go" (2017-08-02), [link](https://www.freecodecamp.org/news/million-websockets-and-go-cc58418460bb/) | Goroutine-per-connection design | About 72 GB for 3M connections before optimisation (arithmetic: about 24 KB each), most of which was removed by epoll and zero-copy techniques | Old Go version |
| Eran Yanay, GopherCon Israel 2019, [link](https://github.com/eranyanay/1m-go-websockets) | 1M connections | "more than a million websockets connections with less than 1GB of ram" | Uses epoll and gobwas, not the plain one-goroutine-per-connection style |
| Phoenix blog (2015-11-03), [link](https://phoenixframework.org/blog/the-road-to-2-million-websocket-connections) | Phoenix channels | 2 million clients on a 40-core / 128 GB machine. Chris McCord: "~ 2 million uses 58GB" ([Akita on Rails](https://akitaonrails.com/2015/10/29/phoenix-experiment-holding-2-million-websocket-clients/), 2015-10-29); arithmetic: about 29 KB each. | 2015 |
| c410-f3r, "The fastest WebSocket implementation" (undated), [link](https://c410-f3r.github.io/thoughts/the-fastest-websocket-implementation/) | Throughput, laptop i5-1135G7 | Average ms (lower is better): wtx 6,350; tokio-tungstenite 7,603; uWebSockets 8,394; fastwebsockets 10,141; gorilla/websocket 10,900 | Written by the wtx author |
| Bun docs, [link](https://bun.sh/docs/api/websockets) | Chat room, 16 clients | Bun is "built on uWebSockets". It claims "7x more messages per second than Node.js + ws" (Bun v0.2.1 vs Node 18.10). | Old versions, vendor claim. Lemire's 2026 run does not reproduce it. |
| Rust tokio-tungstenite / axum, memory per **idle** connection | n/a | **No credible measurement found (unverified)** | n/a |

### 3.2 Is "JS takes a lot of CPU" true here? (arithmetic)

- **Architecture A server load:** about 1 msg/s per 8-player room. 100 players ≈ 12.5 msg/s in total.
  - The slowest JS figure above is Node + ws at 27,291 echo msg/s on one ARM core (wpixel).
  - 12.5 ÷ 27,291 ≈ **0.05% of one core**. Language is irrelevant.
- **Architecture B at 100 players:** 2,000 msg/s in, plus 2,000 msg/s out batched or 14,000 out unbatched.
  - 2,000 ÷ 27,291 ≈ 7% of a core for the batched echo-equivalent.
  - Unbatched fan-out is heavier, but still a fraction of one core.
  - Bandwidth and quotas run out long before CPU (section 2.4).
- **Memory:** 100 connections × 5-60 KB ≈ 0.5-6 MB. That is small next to any runtime's baseline footprint. Per-connection memory matters at 10^4-10^6 connections, not at 100.
- **On Cloudflare, CPU is not even the meter.** DO bills requests, plus wall-clock duration at a fixed 128 MB "regardless of actual usage" (DO pricing). A faster language trims a few milliseconds of handler time and nothing else.
- **Verdict:** the belief holds only partly, and only at a scale KinDrive will not reach on a free tier.
  - Node + `ws` does use more memory per connection and handles fewer messages per core than Go, Rust or uWebSockets in some benchmarks.
  - Node + `ws` still reached 45,000 round trips/s against a C relay's 54,000 on one core (Lemire 2026).

### 3.3 What each no-card host can run

| Host | Languages |
|---|---|
| Cloudflare Workers + DO | JavaScript/TypeScript (native); Python ([Python Workers](https://developers.cloudflare.com/workers/languages/python/), DO bindings listed; WebSocket hibernation not documented there, unverified); Rust via [workers-rs](https://developers.cloudflare.com/workers/languages/rust/), compiled to wasm |
| Railway, Render | Any language or Docker image |
| Deno Deploy (shutting down) | JS/TS |

**workers-rs and DO hibernation (sourced):**

- The crate's `worker/src/durable.rs` on GitHub `main` (fetched 2026-12-11) defines:
  - `State::accept_web_socket`, `accept_websocket_with_tags`, `get_websockets`, `set_websocket_auto_response`;
  - `websocket_message` / `websocket_close` / `websocket_error` handlers on the `DurableObject` trait.
- crates.io lists `worker` 0.9.0, updated 2026-11-11.
- So Rust can use hibernating WebSockets, but it adds wasm build steps and bundle-size concerns (the Rust docs page warns that unoptimised binaries "may exceed Worker bundle size limits"). It also gains nothing at about 1 msg/s per room.

### 3.4 Recommendation

**TypeScript, on Cloudflare Workers + Durable Objects.**

- **Free hosting fit:** it is the native runtime of the only no-card host with a real server primitive that lasts.
- **Cost:** the bill is counted in requests and duration, and language doesn't change either.
- **Beginner and solo:** one language across the client and server.
  - The binary `CarState` and control-message encoders and decoders, the room-code alphabet and the protocol constants are shared code.
  - One toolchain (Wrangler).
  - It is the language with the most Durable Object examples.
- **If you later rent a VPS** (Architecture B, or tens of thousands of connections):
  - (a) Keep TypeScript and move to **uWebSockets.js on Node** or **Bun.serve**. Both are built on uWebSockets. AnyCable measured 5.4 KB per idle connection for uWebSockets.js, and Lemire measured Node + uWebSockets.js fastest of the JS options.
  - (b) Port the small control server to **Go** (`coder/websocket` or `gorilla/websocket`) for one static binary and predictable memory.
  - Rust (axum / tokio-tungstenite) is the fastest in some tests but the steepest learning curve. C#/.NET and Elixir/Phoenix are capable (about 16 KB and about 29 KB per connection in the sources above), but they are a second language to learn and add no benefit here.

---

## 4. Overload handling ("server is busy")

### 4.1 Constraints that shape the design (sourced)

- **WebSocket handshake failures are opaque to scripts.** "User agents must not convey any failure information to scripts" that would let them distinguish failure cases. A failed connection surfaces as an `error` event with close code **1006** ([WHATWG WebSockets](https://websockets.spec.whatwg.org/), §4 "Feedback from the protocol"). So a typed "busy" reason cannot ride on a rejected upgrade. Use an **HTTP preflight**, or **accept and then close** with an application code.
- **Application close codes:** "Status codes in the range 4000-4999 are reserved for private use" ([RFC 6455 §7.4.2](https://www.rfc-editor.org/rfc/rfc6455#section-7.4.2)).
- **`Retry-After`:** "When sent with a 503 (Service Unavailable) response, Retry-After indicates how long the service is expected to be unavailable to the client" ([RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3)).
- **Workers quota exhausted:** "Cloudflare returns Error 1027". In fail-closed mode it "Returns a Cloudflare `1027` error page". In fail-open mode it "Bypasses the Worker". Limits reset "at midnight UTC" ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).
  - Your code does not run, so no typed error is possible.
  - The HTTP status of the 1027 page is **not documented (unverified)**.
  - Routes matched by `run_worker_first` get **429** once free limits are exceeded ([static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)). Plain static asset requests are "free and unlimited".
- **DO quota exhausted:** "If you exceed any one of the free tier limits, further operations of that type will fail with an error." "Daily free limits reset at 00:00 UTC" ([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)).
  - The exact exception text is **not documented**, so don't match on it.
  - Overload exceptions carry `.overloaded` ("should not be retried"), and transient ones carry `.retryable` ([DO error handling](https://developers.cloudflare.com/durable-objects/best-practices/error-handling/)).
  - [Troubleshooting](https://developers.cloudflare.com/durable-objects/observability/troubleshooting/) lists "Durable Object is overloaded. Too many requests queued." and "Your account is generating too much load on Durable Objects. Please back off and try again later."
- **What happens to already-open WebSockets when the DO request quota runs out** is **undocumented (unverified)**. With Architecture A, car state keeps flowing peer-to-peer even if the control plane stops, so a running session degrades instead of dying.
- **Analytics count raw messages:** "The 20:1 ratio does not affect Durable Object metrics and analytics, which reflect actual usage" (DO pricing). Any budget estimate built from analytics must divide WebSocket message counts by 20 itself.
- **Analytics datasets (sourced):**
  - DO: `durableObjectsInvocationsAdaptiveGroups`, which with hibernation includes incoming WebSocket messages ([DO metrics](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/), 2026-10-08).
  - TURN: `callsTurnUsageAdaptiveGroups` with `egressBytes`. It shows "in 30 seconds", and usage "may be sampled" ([TURN analytics](https://developers.cloudflare.com/realtime/turn/analytics/), per search summary).
- **Cron Triggers:** 5 per account on Free ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).
- **Backoff:** AWS's Marc Brooker (2015-03-04) found "Equal Jitter" "the loser". Full and Decorrelated Jitter "present a substantial decrease in client work and server load" ([AWS Architecture Blog](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)). Full Jitter sleeps a random time between 0 and min(cap, base·2^attempt). The post shows the formula as an image, so I state the algorithm from the post's description.

### 4.2 Components (design)

```
Browser ──GET /api/status──────────▶ Worker ──(cached 30-60 s)──▶ Gatekeeper DO (idFromName("global"))
Browser ──POST /api/rooms[/:code/join]▶ Worker ──admit() RPC──────▶ Gatekeeper DO
                                         └─ returns {ticket, wsUrl, iceServers} or a typed error
Browser ──WS /ws/:code?ticket=…─────▶ Worker ──────────────────────▶ Room DO (idFromName(code), hibernation API)
Room DO ──report(code, players) RPC──▶ Gatekeeper DO   (on open, on close, and lease refresh at most every 5 min)
Cron (every 15 min) ──GraphQL Analytics──▶ Gatekeeper.setBudget({doBilledToday, workerReqToday, turnGBMonth})
Static files (Workers static assets) are served without invoking the Worker: free, unlimited and uncounted.
```

**1. Per-lobby cap (room DO).**

- The room DO enforces a maximum of 8 players, 4 seats per car, and a `buildVersion` match.
- The preflight `POST /api/rooms/:code/join` answers from the gatekeeper's room map, which it reaches through the same `admit()` RPC (no extra room-DO call). It returns HTTP 409 with `{"code":"ROOM_FULL"}`, 404 with `ROOM_NOT_FOUND`, or 426 with `VERSION_MISMATCH`.
  - The room DO stays the final authority.
  - If the preflight did call the room DO as well, add one DO request per session: about 34.75 per player-hour, about 6% less capacity (about 2,500 player-hours/day).
- If the room fills between the preflight and the WebSocket upgrade, the DO accepts the socket and immediately closes it with **4001 ROOM_FULL**. Other codes: 4002 VERSION_MISMATCH, 4003 SERVER_BUSY, 4004 KICKED.

**2. Global cap (gatekeeper DO, singleton).**

- **State:** `rooms: Map<code, {players, lastSeen}>` held in memory.
  - Upsert one SQLite row per `report()`, so counts survive eviction of the gatekeeper DO. That is about 12 rows per room-hour, roughly 3,700 rows/day at 13 rooms, against 100,000 rows written/day.
  - Otherwise counts rebuild within one 5-minute lease after an eviction. Also held: `caps: {maxPlayers: 100, maxRooms: 13}` and `budget` (from the cron).
- **`admit(code, isNew)`:**
  1. Drop rooms whose `lastSeen` is older than 10 minutes. This is a lease, so a crashed room cannot leak capacity forever.
  2. Compute `live = Σ players + pendingAdmits` (pending entries expire after 60 s).
  3. If `live ≥ maxPlayers`, or a new room would exceed `maxRooms`, return `{ok:false, code:"SERVER_BUSY", retryAfterSec: 120}`.
  4. If the daily budget gate is closed, return `{ok:false, code:"DAILY_QUOTA", retryAt: nextUtcMidnight}`.
  5. Otherwise record a pending admit and return `{ok:true}`.
- **Budget gate:**
  - `doBilledToday ≥ 85,000` closes the gate to **new rooms**. Joins to existing rooms stay allowed, so groups can finish.
  - `≥ 95,000` closes it to everything.
  - A concurrency cap alone does not protect a daily quota.
- **`report(code, players)`:** the room DO calls it when the first player joins, when the last player leaves (`players = 0` deletes the entry), and as a lease refresh. The room sends the refresh **from inside an existing message handler** when at least 5 minutes have passed since its last report.
  - Do not use alarms or timers. An alarm is a billed request and a row write, and timers block hibernation.
  - Every RPC is one billed DO request; this is already counted in 2.2.
- **Admission tickets:** the Worker signs a short-lived HMAC ticket (60 s) after a successful admit. The room DO verifies it on upgrade without another gatekeeper call. This also blocks clients that skip the preflight.

**3. HTTP contract (design).**

| Situation | HTTP | Body | Headers |
|---|---|---|---|
| OK | 200 | `{ok:true, ticket, wsUrl, iceServers, turn:"ok"\|"none"}` | |
| Lobby full | 409 | `{code:"ROOM_FULL"}` | |
| Global cap reached | 503 | `{code:"SERVER_BUSY", players, maxPlayers, retryAfterSec}` | `Retry-After: 120` |
| Daily budget gate closed, or a DO stub call threw | 503 | `{code:"DAILY_QUOTA", resetAt:"…T00:00:00Z"}` | `Retry-After: <seconds to 00:00 UTC>` |
| Gatekeeper `.overloaded` | 503 | `{code:"SERVER_BUSY", retryAfterSec: 30}` | `Retry-After: 30` (do not retry immediately, per the DO docs) |

- The Worker wraps every DO stub call in `try/catch`. An unknown error means `SERVER_BUSY` with `Retry-After: 60`. It means `DAILY_QUOTA` if the cron's last reading was above 95% of the daily quota.

**4. Client behaviour (design).**

- **On menu load,** call `GET /api/status` with a 5 s timeout.
- **If the response is 200 JSON:** render the state.
  - `ok`: enable Create and Join.
  - `busy`: "Servers are busy (100/100 players). Trying again in about 2 min…", with automatic retry.
  - `quota`: "Today's free capacity is used up. Back at {local time of 00:00 UTC}", with a countdown.
  - `turn:"none"`: a small warning, "Some networks may not be able to connect right now."
- **If it fails** (non-JSON body, 429, 5xx, network or CORS error), fetch a static probe `/version.json` from the front-end host. That host is separate by default (section 5), so the probe does not depend on the Cloudflare Worker quota.
  - Probe OK but API failing: the Worker quota is exhausted (1027) or the API is down. Show "Servers are busy until {00:00 UTC in local time}", plus a countdown and periodic retry.
  - Probe also failing: show "You appear to be offline".
- **Retry policy:** Full Jitter. `delay = random(0, min(300 s, 5 s × 2^attempt))`, never below the server's `Retry-After`.
  - Always show the countdown.
  - Stop auto-retrying after about 10 attempts and show a "Try again" button.
  - The jitter keeps a crowd of waiting players from retrying at the same instant ([AWS](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)).
- **Unexpected close of a live socket** (1006, or a 4000-range code): show "Reconnecting…", re-run the status check, then reconnect with backoff. The seat is held for 60 s (netcode file, section 7).

### 4.3 When the TURN allowance runs out

- **Symptom (design, reasoning):** players who need a relay fail ICE. `RTCPeerConnection.connectionState` goes to `failed`, or never reaches `connected`. Players with direct connectivity are unaffected.
- **Cloudflare's behaviour at 1,000 GB on an account without a card is undocumented (unverified),** so don't rely on it. Self-cap instead (design):
  - The 15-minute cron reads month-to-date `egressBytes`.
  - At **900 GB** the gatekeeper sets `turn:"none"`, and `/api/turn` returns STUN-only `iceServers` (`stun:stun.cloudflare.com`, free and unlimited per the netcode file).
  - Optionally switch to a secondary provider: Metered free (500 MB) or Open Relay (20 GB claimed, unverified).
- **Client message:** if a peer pair fails within about 10 s while `turn:"none"`, show: "Your network needs a relay server to reach your friends, and this month's free relay budget is used up. Try another network (for example a phone hotspot), or play again next month." Other players see that player as "can't connect".
- **Measure the real relay share in production** with `getStats()` (the selected candidate pair of type `relay`; netcode file). Re-tune the 900 GB self-cap and the player cap from it.

### 4.4 Health and status endpoint (design)

`GET /api/status` returns JSON and is safe to call from the menu:

```json
{
  "state": "ok",               // "ok" | "busy" | "quota"
  "players": 37, "maxPlayers": 100,
  "rooms": 6, "maxRooms": 13,
  "turn": "ok",                // "ok" | "low" (>800 GB) | "none"
  "retryAfterSec": 0,
  "resetAt": "2026-12-12T00:00:00Z",
  "build": "1.4.0"             // client compares with its own build for VERSION_MISMATCH
}
```

- The Worker serves it from a per-location **Cache API** entry with a TTL of 30-60 s. "The contents of the cache do not replicate outside of the originating data center" ([Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/), 2026-12-04). So menu loads cost one Worker request each, but only one DO request per location per TTL.
- Each status call still uses one of the 100,000 daily Worker requests (counted in 2.2).
- Show `players/maxPlayers` on the menu, so a busy server reads as popularity rather than breakage.

### 4.5 Budget for the overload machinery itself (arithmetic)

| Item | Cost |
|---|---|
| Status cache misses | ≤ 2,880 DO requests/day per Cloudflare location at a 30 s TTL; ≤ 1,440 at 60 s. Use 60 s if players come from many regions. |
| Cron | 96 runs/day. Whether a cron run counts as a Worker request is unverified; either way it is trivial. Plus 96 gatekeeper RPCs. |
| Admit, report and lease RPCs | Already in the 32.75 per player-hour figure (2.2) |

---

## E. Multiple free servers

The user's question: "If one free server handles about 100 players, what if I run 3-4 free servers for the same game, and send each new visitor to one that isn't full?"

### E.1 Short answer

- **Different providers:** allowed. I found no clause in any of the terms below that stops one person from using several *different* providers; each provider's terms govern only its own service.
- **Several free accounts on the *same* provider to multiply its free quota:** forbidden or risky everywhere I checked (E.2).
- **It would not raise the ceiling much for Architecture A:**
  - The control-plane server is not the bottleneck. **TURN bandwidth is** (section 2.2).
  - Railway and Render provide no TURN, so every server would still share the same TURN pool (Cloudflare's 1,000 GB/month, or Metered's 500 MB).
  - The steady-use ceiling stays at roughly 47-94 concurrent players 24/7, or about 280-565 in a 4-hour evening.
  - What extra servers do buy is redundancy (one provider down or out of quota), plus extra Durable Object request headroom on bursty days.
- **For Architecture B,** each extra no-card host adds little: Railway about 1.2 h/day of 100 players, Render about 2.3 h per month (section 2.4).

### E.2 Terms of service: multiple accounts (checked 2026-12-11)

| Provider | What the terms say (quoted) | Reading | Source (date) |
|---|---|---|---|
| **Cloudflare** | Self-Serve Subscription Agreement prohibits use "in a manner that violates or is intended to circumvent Service-specific usage limits, quotas, or other restrictions set forth in the Agreement". It also forbids introducing "software or automated agents or scripts into the Services so as to produce multiple accounts". Cloudflare does let users create extra free accounts with a "New Account" button, to "segment your open source projects, or segment the work of multiple teams". | Extra accounts for **separate projects** are explicitly supported. Extra accounts to **multiply the per-account free quota for one game** fit "intended to circumvent … usage limits, quotas" (my reading; Cloudflare has published no ruling on this case). | [cloudflare.com/terms](https://www.cloudflare.com/terms/) (Last Updated September 12, 2025); [Cloudflare blog](https://blog.cloudflare.com/enterprise-for-all-update/) (2026-10-02) |
| **Railway** | "Users are only allowed one account per person. This is enforced through email, GitHub, and payment method verification." The trust and safety page bans "Creating additional accounts to reuse the Trial plan, or to keep using Railway after an account or workspace was banned." | **Explicitly one account per person** | [docs.railway.com/access/accounts](https://docs.railway.com/access/accounts); [trust and safety](https://docs.railway.com/platform/trust-and-safety) |
| **Render** | Acceptable Use Policy: "Attempt to bypass, circumvent, or defeat any access or usage restrictions, authentication, or security measures". No clause names multiple accounts. | Multiplying free accounts to dodge free limits plausibly breaches this (my reading) | [render.com/acceptable-use](https://render.com/acceptable-use) |
| **Vercel** | Acceptable Use Policy: "Circumvent Vercel's Fair Use Guidelines, rate limits, or security measures, including by using automation to interact with Vercel's website, create multiple accounts …". Fair use: "Circumventing or otherwise misusing Vercel's limits or usage guidelines is a violation of our fair use guidelines." | **General circumvention ban.** Multiple accounts are named only in the automation example, the same structure as Cloudflare's clause (e). Hand-made extra accounts to dodge Hobby limits would still be "circumventing … limits" (my reading). | [vercel.com/legal/acceptable-use-policy](https://vercel.com/legal/acceptable-use-policy); [fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines) (last updated 2026-11-12) |
| **Supabase** | "You are granted two free projects. The project limit applies across all organizations where you are an Owner or Administrator." | The free limit is **per person by design**, so extra organizations do not add free projects | [billing on Supabase](https://supabase.com/docs/guides/platform/billing-on-supabase) |
| **Koyeb** | The MSA (dated June 28, 2024) has no explicit multiple-account clause. A Koyeb staff reply on the community forum says "you have multiple free accounts on our platform, which is forbidden by our Master Services Agreement" (**snippet-only**: the forum needs login). | **Forbidden in practice.** Koyeb also requires a card. | [Koyeb MSA](https://www.koyeb.com/docs/legal/msa); [forum thread](https://community.koyeb.com/t/multiple-hobby-account-on-the-platform/2245) (search summary) |
| **Deno Deploy** | "You will not circumvent, remove, alter, deactivate, degrade, or thwart any of the protections in the Services". "Each Account Credential can be used by only one Authorized User." No explicit multi-account clause. | Ambiguous, and moot: Deploy shuts down around April 2027 | [Deno Deploy T&C](https://docs.deno.com/deploy/terms_and_conditions/) (last updated 2026-11-12) |
| **Hugging Face** | No clause on multiple accounts or quota circumvention found in the Terms (effective 2022-09-15) | Unverified, and moot: Docker Spaces need a paid plan | [HF terms](https://huggingface.co/terms-of-service) |
| **Oracle / Azure** (card required anyway) | Oracle: one free account per person (search summary of the OCI FAQ). Azure: "one account with free services and USD200 credit per new customer" (search summary of the Microsoft FAQ). | Explicitly one per person | [OCI Free Tier FAQ](https://www.oracle.com/cloud/free/faq/) (403); [Azure FAQ](https://azure.microsoft.com/free/free-account-faq) |
| **Fly.io** (community, not official) | A forum reply says that spreading work across organisations to reuse the free tier violates the ToS | Unofficial | [community.fly.io](https://community.fly.io/t/free-usage-quotas-and-violating-terms-of-service/8580) (search summary) |

**Rule of thumb (design):**

- **Same provider:** one account, one free tier.
- **Different providers:** each in its own free tier, each used as that provider intends.
- **Respect each free tier's own restrictions.** For example, Vercel Hobby is non-commercial only (E.3).

### E.3 Vercel Hobby (free) plan

| Question | Answer | Source |
|---|---|---|
| Free? Card? | The Hobby plan "is **free**", and "As the Hobby plan is a free tier there are no billing cycles". The docs ask for card details only when upgrading to Pro. I found no explicit "no card" statement, so a card is **not required by implication (unverified)**. | [Vercel Hobby docs](https://vercel.com/docs/plans/hobby) (last updated 2026-11-12) |
| Commercial use? | **Restricted.** "You shall only use the Services under a Hobby plan for your personal or non-commercial use." Vercel "may shut down and terminate projects or deployments using the Hobby plan without notice for any reason or no reason." A search summary attributes to Vercel's fair-use guidelines a definition of commercial use as any deployment "used for the purpose of financial gain". I could not find that wording on the current guidelines page, so it is **unverified**. Ads, paid items or sponsorships would likely count as commercial (my reading). | [Vercel ToS §4](https://vercel.com/legal/terms) (Last Updated October 19, 2026) |
| Persistent WebSocket server? | **Partly, and not suitable for game rooms.** "Vercel Functions can serve WebSocket connections", but "WebSocket connections close when a Vercel Function reaches its maximum duration", which is **300 s on Hobby**. "New WebSocket connections are not guaranteed to reach the same Vercel Function instance". Vercel says to "Store durable state, presence, counters, rooms, and pub/sub coordination in an external data store". Connections are billed as Function usage while open. So every client would reconnect every 5 minutes, and room state would need an external store. | [Vercel WebSockets docs](https://vercel.com/docs/functions/websockets) (last updated 2026-08-10); [Hobby docs](https://vercel.com/docs/plans/hobby) |
| Static front-end plus a small `/status` aggregator? | **Yes, if non-commercial.** Hobby includes 100 GB Fast Data Transfer, 1,000,000 CDN requests, 1,000,000 Function invocations, 4 Active CPU-hours and 360 GB-hrs of provisioned memory per month. Going over can pause the team for about 30 days, and "a paused Hobby team doesn't resume on its own". | [Hobby docs](https://vercel.com/docs/plans/hobby); [fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines) |

- **Vercel or Cloudflare for the front-end?** Cloudflare Workers static assets do the same job with "free and unlimited" requests. They also sit on the same origin as the main API, so no CORS is needed.
- I found no non-commercial clause in the Cloudflare Self-Serve Subscription Agreement (I searched it for "non-commercial" and "personal use"), but I did not review it exhaustively.
- **Vercel is a fine front-end** while the game stays non-commercial. It just adds a fourth provider to manage.

### E.4 Sending a new player to the least-loaded server

**Standard practice (sourced):**

- **Hosted matchmakers rank servers from the client's side.**
  - AWS GameLift advises to "Hardcode the endpoints in your game client" (or cache them in the backend) and measure latency with UDP ping beacons ([AWS GameLift ping beacons](https://docs.aws.amazon.com/gamelift/latest/developerguide/reference-udp-ping-beacons.html)).
  - Microsoft PlayFab has the client send "a ranked list of Azure regions", and says to "use player latency data to inform the ranking" ([PlayFab QoS beacons](https://learn.microsoft.com/en-us/gaming/playfab/multiplayer/servers/using-qos-beacons-to-measure-player-latency-to-azure)).
- **Colyseus picks the process for a new room with a hook.** "The processId to create the room is selected via selectProcessIdToCreateRoom method." `matchMaker.stats.fetchAll()` returns `roomCount` and `ccu` per process, which a least-loaded rule can use ([Colyseus matchmaker docs](https://docs.colyseus.io/matchmaker)). That the default is "fewest rooms" comes from a search summary only (unverified).
- **Routing a room ID to the right process normally needs shared state.** Colyseus: "The Presence API is responsible for inter-process communication (IPC) when scaling Colyseus across multiple processes or machines". The default `LocalPresence` "only works within a single process" ([Colyseus Presence](https://docs.colyseus.io/server/presence)). Its [scalability page](https://docs.colyseus.io/scalability/) also has each process configure `driver`, `presence` and `publicAddress`.
- **A WebSocket handshake cannot be redirected.** The browser opens it with "redirect mode is 'error'" ([WHATWG WebSockets §2.2](https://websockets.spec.whatwg.org/)). A front-end function can therefore only *tell* the client where to go (JSON). It cannot 302 the socket.

**Recommended mechanism (design): client-side selection, server ID in the room code.**

1. **Ship a static `servers.json`** with the front-end, for example:
   `[{"id":"A","api":"https://kindrive.<you>.workers.dev"},{"id":"B","api":"https://kindrive-b.up.railway.app"},{"id":"C","api":"https://kindrive-c.onrender.com"}]`
   Each server exposes the same `GET /api/status` (section 4.4).
2. **Create Lobby:**
   - The client fetches all `/api/status` endpoints in parallel with a 3 s timeout.
   - It keeps servers with `state:"ok"` and `players < maxPlayers` (and `turn != "none"` if TURN is per server).
   - It picks the one with the most free slots, using the measured status round-trip time as the tie-break.
   - It then calls `POST {api}/api/rooms` on that server.
   - If that returns `SERVER_BUSY`, it tries the next server. If all are busy, it shows the busy screen from 4.2 with backoff.
   - This follows the GameLift/PlayFab pattern (a hardcoded list, ranked on the client). There is no extra hop and no aggregator that can fail.
3. **The room code carries the server ID.** The first character is the server ID: `B7KQ2M` lives on server B.
   - The invite link `https://<domain>/r/B7KQ2M` resolves `B` through `servers.json`, and friends connect straight to server B.
   - No shared database, Redis or sticky session is needed. The prefix does the job of Colyseus's shared presence.
   - The server rejects any code whose prefix isn't its own.
   - Never reuse a retired server's letter. If a server is gone, its codes show "Lobby not found or ended".
4. **Optional aggregator** (a Vercel or Cloudflare function `GET /api/pick`):
   - It polls each server's status, caches the result for 30-60 s, and returns `{"server":"B","api":"…"}` as JSON (not a redirect).
   - Use it only if the menu's N parallel status calls cost too much: each call counts against that server's request quota, such as the Workers 100k/day.
   - It adds a single point of failure, so the client should fall back to direct status checks if it fails.

### E.5 Portability: one codebase on several providers

- **Durable Object code does not run on Render or Railway.** A DO is a `DurableObject` class using `ctx.acceptWebSocket()` and `webSocketMessage()` handlers ([DO WebSocket docs](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)).
- **A Node `ws` server does not run unchanged on Workers.** Workers can now bridge `node:http` `createServer()` ("the server is registered in an internal table within your Worker"; [Workers node:http](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/)), but I found no documentation that WebSocket upgrades through that bridge work (unverified). A Worker isolate also cannot hold a room's state, which is why DOs exist.
- **Most portable runtime: TypeScript on the Node.js `ws` API.**
  - It runs unchanged on Render, Railway, Koyeb, Fly.io, Oracle or any VPS.
  - It runs on Bun and Deno too: Lemire ran the same `ws` server on Node 26, Bun 1.4.2 and Deno 2.9.7 ([Lemire 2026](https://lemire.me/blog/2026/10/10/websocket-servers-in-javascript-node-js-bun-and-deno-in-2026/)).
  - It runs on Vercel Functions within the 300 s limit (Vercel's own example uses `ws`).
- **Go and Rust** run on every container host. Rust can also run as a DO through workers-rs, which is a different API from axum or tokio. I found no Go route to Durable Objects (unverified; Cloudflare's Workers language docs list JS/TS, Python and Rust).
- **Recommended structure (design):**
  - Put all room logic (lobby state machine, seat rules, signalling relay, claim arbitration, clock pong, caps) in one platform-free TypeScript module. Its interface is `onJoin(conn)`, `onMessage(conn, bytes)`, `onLeave(conn)`, with injected `send(conn, bytes)` and `now()`.
  - **Adapter 1:** a Cloudflare DO with the Hibernation API, about 100 lines. Keep per-socket data in `serializeAttachment` so it survives hibernation.
  - **Adapter 2:** a Node `ws` server holding `Map<roomCode, Room>`, about 100 lines. It runs on Railway, Render or any VPS.
  - The client and the binary protocol are identical for both.
  - **Alternative:** [crossws](https://crossws.h3.dev/adapters/cloudflare) offers one handler API with adapters for Node, Bun, Deno and "Cloudflare Workers and Durable Objects", including hibernation. Its own caveat: "A message relayed into a hibernated Durable Object may miss some sockets". Version and maturity were not checked.

### E.6 Capacity of a 3-server setup (arithmetic)

For Architecture A, all three servers share one TURN pool.

| Server | Control-plane limit | Player-hours/day |
|---|---|---|
| A: Cloudflare Workers + DO (one account) | 100k DO requests/day (2.2) | ≈ 2,650 |
| B: Railway Free, Node `ws` | $5/month. Control traffic is about 0.2 MB/player-hour of egress (assumption: about 0.35 outgoing msg/s × about 130 B with overhead, plus a share of signalling). $4 of egress at $0.05/GB = 80 GB/month. | ≈ 12,700 (80,000 MB ÷ 0.21 MB ÷ 30); CPU and RAM trivial. Single region; sleeps when idle. RAM assumed billed on measured use (unverified). |
| C: Render Free, Node `ws` | 5 GB/month egress at about 0.2 MB/player-hour | ≈ 790. Sleeps after 15 min (about 1 min to wake) and may restart at any time. |
| **Shared TURN** (Cloudflare, 1,000 GB/month, 22% relayed) | Monthly pool | **≈ 1,131-2,261**, which binds for steady play |

- **Conclusion:**
  - Three servers raise the control-plane ceiling from about 2,650 to about 16,000 player-hours/day.
  - The system ceiling for steady play stays at the TURN figure: about 1,100-2,300 player-hours/day, which is 47-94 concurrent players 24/7.
  - **More free servers make the game more resilient, not much bigger.**
  - Capacity only grows if TURN grows: more players with direct connections, or a paid TURN budget at $0.05/GB.
  - A second Cloudflare account just for more TURN would hit the circumvention clause in E.2.
- **Why Cloudflare stays primary, even though Railway's row shows more player-hours:**
  - The Railway figure rests on a guessed 0.2 MB per player-hour, and on the unverified assumption that RAM is billed on measured use.
  - Railway Free runs in a single region and sleeps when idle.
  - Railway allows only one account, and "When the $5 runs out, your services stop".
  - Cloudflare's limits are published per request, its rooms are placed near their creator, and each room DO isolates failures.
  - Measure Railway's real cost per player-hour in a playtest before relying on it for more than standby.

---

## 5. Recommendation

1. **Static game files:** host the front-end on a **separate provider by default**: GitHub Pages, or Vercel Hobby while the game stays non-commercial. The API lives on Cloudflare and must send CORS headers.
   - Then the menu and the static probe in 4.2 still load if the Cloudflare account's Worker quota runs out.
   - Workers static assets are "free and unlimited", but whether plain asset requests keep being served after the Workers daily limit trips is **not stated (unverified inference)**. The docs only say `run_worker_first` routes get 429, and a community reply says 1027 applies only where a Worker would run.
   - Cloudflare-hosted static files are fine as a second copy.
2. **Control plane:** Cloudflare Workers + Durable Objects on the **Free plan, no card**, written in **TypeScript**.
   - One room DO per lobby, using the WebSocket Hibernation API (`ctx.acceptWebSocket`).
   - **No `setTimeout`/`setInterval` in DOs.** Breaking hibernation cuts capacity from about 2,657 to about 226 player-hours/day.
   - Clock pings every 10 s. Persist to SQLite only the lobby structure.
3. **TURN:** first run the card-less TURN key test (1.3).
   - If it works: Cloudflare Realtime TURN with the 900 GB self-cap.
   - If not: STUN plus Metered free (about 4 relayed-player-hours/month) for testing. Accept that roughly 12-25% of players may fail on strict networks until there is a budget. Show them the TURN message from 4.3.
4. **Architecture A, not B,** for anything beyond a prototype. B is free for only about 3.5 eight-player room-hours/day on Cloudflare, or about 1 h/day of 100 players on Railway.
5. **Initial caps:** `maxPlayers = 100`, `maxRooms = 13`. Daily gate: no new rooms at 85,000 estimated billed DO requests, and no admissions at all at 95,000. TURN self-cap at 900 GB/month.
6. **Second and third hosts (optional, no card, different providers only):**
   - Railway Free and/or Render Free can run the Node `ws` adapter of the same TypeScript room module (E.5).
   - Clients pick a server from `servers.json`, and the room code's prefix routes friends to the right one (E.4).
   - This adds resilience, but no TURN, so the steady-play ceiling barely moves (E.6).
   - Don't open several accounts on one provider (E.2).

## 6. Open risks and unverified items

1. **Cloudflare TURN may need a card** (1.3). If it does, relay-dependent players cannot connect on the free setup. This is the biggest risk to "no card".
2. **The relay share and the TURN billing legs** decide whether 100 players fit 11 or 23 hours a day. Measure both early.
3. **What open WebSockets do when the DO request quota is exhausted** is undocumented. So is the HTTP status of the Workers 1027 page.
4. **Free-tier terms can change without notice.** Koyeb added a card requirement and Deno Deploy is shutting down, both in 2026. Re-check the Cloudflare pages before launch.
5. **Analytics lag and sampling:** the budget gate runs on 15-minute-old, possibly sampled data. That is why the 10% reserve exists.
6. **Per-player-hour assumptions** (10 s pings, 30-minute sessions, 340 signalling messages) are design estimates. Read the real numbers from `durableObjectsInvocationsAdaptiveGroups` (divide WebSocket messages by 20) after the first playtests.
7. **Snippet-only or unverified:**
   - the Cloudflare Community "No-CC TURN" thread;
   - Azure's card requirement (search summary of the FAQ);
   - Pusher's and Ably's per-subscriber counting (search summaries);
   - Open Relay's 20 GB;
   - Oracle's current Ampere allowance;
   - GitHub Pages' card wording;
   - Python Workers WebSocket hibernation;
   - Rust idle memory per connection.
8. **Terms readings in E.2 are my interpretation.** No provider has ruled on "one person, several providers, one game". The same-provider rows rest on general circumvention clauses, apart from Railway and Supabase, which are explicit. The Koyeb staff quote is snippet-only.
9. **Language benchmarks** are not comparable with each other. One is provisional (wpixel), one is from a vendor (AnyCable), and some are old (Go 2017, Phoenix 2015, .NET 6 2022).
