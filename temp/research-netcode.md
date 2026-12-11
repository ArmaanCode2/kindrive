# KinDrive: multiplayer architecture, lobby and transport research

All sources were checked on 2026-12-11. Each claim cites its source URL. "Page date" means the date the page itself shows, or its `dateModified` metadata where the visible text has none. Labels used throughout:

- **Sourced:** the cited page says it.
- **Arithmetic:** my own calculation from sourced inputs or stated assumptions. The working is shown.
- **Design:** my proposal. No source makes this claim.
- **Unverified:** I could not confirm it from an official or primary source.
- **Snippet-only:** the page returned HTTP 403 to my fetch, so the claim rests on the search-engine snippet of that page.

---

## 0. Recommendation in one paragraph

Use **owner-authoritative cars over a WebRTC full mesh of unreliable data channels, with one Cloudflare Durable Object (DO) per room** acting as lobby, signalling server, low-rate reliable control channel, event sequencer (it settles "who claimed this traffic car first") and canonical session clock. Use **Cloudflare Realtime TURN** as the NAT fallback.

- Each driver simulates only their own car and sends about 33 bytes of state to each peer at 20 Hz.
- AI traffic is a closed-form function of (seed, session time), so it costs no bandwidth. A traffic car becomes a networked physics object only after a player hits it and claims it through the DO.
- Drivers extrapolate remote cars to the present time. Passengers render the whole world on a delayed, interpolated timeline.
- Crash ejection is one timestamped event plus an RNG seed. Every client simulates the ragdolls locally.
- Voice is left to Discord at first. If built in later, it goes through Cloudflare's SFU rather than a mesh.
- Everything above fits free tiers at hobby scale.
- **Runner-up:** relay all gameplay through the same DO over WebSocket. It is simpler (no WebRTC), but TCP head-of-line blocking applies, and it outgrows the free tier after about 3.5 eight-player room-hours per day (section 3.4).

---

## 1. Source register

### 1.1 Transports and browser support

| Claim | Source | Page date |
|---|---|---|
| Safari 26.4 adds WebTransport support ("Safari 26.4 adds support for WebTransport, a modern API for low-latency…"). | https://webkit.org/blog/17862/webkit-features-for-safari-26-4/ | 2026-03-24 |
| caniuse first-supported versions for WebTransport: Chrome 97, Edge 98, Firefox 114, Safari 26.4, iOS Safari 26.4, Samsung Internet 18.0; global usage 92.14%. caniuse is a community source, not official. | https://caniuse.com/webtransport | checked 2026-12-11 |
| MDN marks WebTransport as Baseline 2026, available across browsers since March 2026 (search snippet of MDN). | https://developer.mozilla.org/docs/Web/API/WebTransport_API | checked 2026-12-11 |
| Node.js has no built-in WebTransport server. `node:quic` is experimental (stability 1.0), was added in v23.8.0 and needs a flag (search summary of nodejs.org docs). | https://nodejs.org/api/quic.md | checked 2026-12-11 |
| Cloudflare Workers WebTransport: I found no official doc or changelog showing support, only a third-party mirror of a workerd feature-request issue. Treat it as not available (**unverified**). | https://vat.pages.dev/cloudflare/workerd/issues/6451 (mirror) | checked 2026-12-11 |
| An unreliable data channel is created with `maxRetransmits`, which can only be set at `createDataChannel()`. The default is `null` (no limit, reliable). | https://developer.mozilla.org/en-US/docs/Web/API/RTCDataChannel/maxRetransmits | checked 2026-12-11 |
| `createDataChannel` options: `ordered` "Default: `true`"; `false` allows out-of-order arrival. `maxRetransmits` and `maxPacketLifeTime` both default to `null`, and setting both throws `SyntaxError`. | https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/createDataChannel | checked 2026-12-11 |
| `performance.now()` is relative to `timeOrigin`, "a monotonic clock: its current time never decreases and isn't subject to adjustments". It is coarsened to 100 µs when not cross-origin isolated, 5 µs when isolated. | https://developer.mozilla.org/en-US/docs/Web/API/Performance/now | checked 2026-12-11 |
| TCP head-of-line blocking: "that new data gets put in a queue, and you cannot access it until that lost packet has been retransmitted". At 125 ms ping the stall is about 1/5 s at best. (Gaffer on Games) | https://gafferongames.com/post/udp_vs_tcp/ | 2008-10-01 |

### 1.2 Libraries (npm registry, queried 2026-12-11)

Versions come from `https://registry.npmjs.org/<pkg>` (`dist-tags.latest` and `time[latest]`).

| Package | Latest | Released | Note |
|---|---|---|---|
| peerjs | 1.5.5 | 2025-06-07 | Site: "Use our free cloud server or host your own PeerServer" (https://peerjs.com/). No SLA or limits stated. |
| trystero | 0.27.0 | 2026-11-11 | Serverless signalling over Nostr, MQTT, BitTorrent, Supabase or Firebase, or a self-hosted `ws-relay`. "Trystero skips the backend entirely" (https://github.com/dmotz/trystero). |
| simple-peer | 9.11.1 | 2022-02-17 | No release in almost 5 years. Avoid for a new project. |
| @geckos.io/server | 3.1.0 | 2026-03-27 | Server-side WebRTC on node-datachannel. Needs TCP 9208 for signalling plus a UDP port range (https://github.com/geckosio/geckos.io). |
| node-datachannel | 0.33.7 | 2026-11-29 | |
| colyseus / @colyseus/sdk | 0.18.12 / 0.18.10 | 2026-11-07 / 2026-11-10 | |
| partyserver / partysocket | 0.5.10 / 1.3.0 | 2026-08-03 / (package modified 2026-06-23) | PartyServer is Durable-Object-based, "inspired by PartyKit", and marked work-in-progress (https://github.com/cloudflare/partykit). |
| ws | 8.23.2 | 2026-12-09 | |
| @dimforge/rapier3d-compat | 0.21.0 | 2026-09-25 | |
| jolt-physics | 1.1.2 | 2026-11-21 | |
| @heroiclabs/nakama-js | 2.8.0 | 2024-06-21 | |

- **Colyseus 0.18** was published on 2026-08-20 (https://colyseus.io/blog/colyseus-018-is-here/). It adds built-in client prediction with a reconciler, lag-compensation rewind, `setFixedTimestep()` (the example uses 30 Hz), a WebRTCPlugin for peer-to-peer signalling, and Schema 5.0 with an encoder about 2.4x faster. The blog post mentions no WebTransport.
- **Cloudflare acquired PartyKit** on 2024-04-05 (https://blog.cloudflare.com/cloudflare-acquires-partykit).

### 1.3 Hosting and pricing

| Claim | Source | Page date |
|---|---|---|
| Cloudflare Realtime SFU and TURN: "$0.05 per GB of egress"; "The first 1,000 GB each month is free"; SFU and TURN share that allowance. Publishing into the SFU is free. | https://developers.cloudflare.com/realtime/pricing/ | dateModified 2026-09-22 |
| TURN: STUN at stun.cloudflare.com is "free and unlimited". Billing counts data from the Cloudflare edge to the TURN client, not client to Cloudflare. Credentials can expire up to 48 h ahead. | https://developers.cloudflare.com/realtime/turn/faq/ | checked 2026-12-11 |
| TURN ports: UDP 3478 (alternate 443/udp), TCP 3478 (alternate 80/tcp), TLS 5349 (alternate 443/tcp). | https://developers.cloudflare.com/realtime/turn/ | dateModified 2026-09-25 |
| Durable Objects Free plan: 100,000 requests/day, 13,000 GB-s/day, SQLite-backed DOs only. Paid: 1M requests/month then $0.15/M; 400,000 GB-s/month then $12.50/M GB-s. "A 20:1 ratio is applied to incoming WebSocket messages"; outgoing messages and incoming pings are not charged. Each DO is billed at 128 MB "regardless of actual usage". Idle objects that can hibernate are not billed for duration. A WebSocket accepted without hibernation incurs duration "for the entire time the WebSocket is connected". The worked example (100 rooms x 100 clients, 1 msg/min each) totals $20.65/month. | https://developers.cloudflare.com/durable-objects/platform/pricing/ | dateModified 2026-11-13 |
| DO WebSocket hibernation: events, `setTimeout` and `setInterval` prevent hibernation. Ping/pong is answered automatically and "does not interrupt hibernation". | https://developers.cloudflare.com/durable-objects/best-practices/websockets/ | dateModified 2026-11-18 |
| A DO is created near the origin of the first `get()` call. `locationHint` is best-effort and only honoured on the first call. (From the search-engine summary of this page; I did not fetch the page itself.) | https://developers.cloudflare.com/durable-objects/reference/data-location/ | checked 2026-12-11 |
| `idFromName` "creates a unique DurableObjectId which refers to an individual instance of the Durable Object class" from a string. That the same name always maps to the same object is implied by the API's purpose and examples, not stated outright. | https://developers.cloudflare.com/durable-objects/api/namespace/ | dateModified 2026-11-05 |
| Workers Free: 100,000 requests/day, 10 ms CPU per invocation. Paid: minimum $5/month, 10M requests and 30M CPU-ms included. | https://developers.cloudflare.com/workers/platform/pricing/ | dateModified 2026-12-08 |
| In Workers, "Date.now() returns the time of the last I/O. It does not advance during code execution." (Spectre mitigation) | https://developers.cloudflare.com/workers/reference/security-model/ | dateModified 2026-10-18 |
| "Requests to static assets are free and unlimited." (Workers static assets) | https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ | dateModified 2026-11-12 |
| Fly.io: new accounts start on a Free plan with $1 credit and no card, then $5 of monthly usage once a card is added; up to 3 Machines. shared-cpu-1x 256 MB costs $2.19/month (iad/ewr). Outbound transfer in North America/Europe costs $0.02/GB. | https://docs.fly.io/about/pricing | no date on page |
| Railway: Free plan $0 with $5 usage credits/month. Hobby $5/month including $5 of usage. Service egress $0.05/GB. | https://railway.com/pricing | no date on page |
| Metered TURN: free plan gives 500 MB/month (ingress plus egress). Growth $99/month for 150 GB, overage $0.40/GB. Business $199/month for 500 GB, overage $0.20/GB. | https://metered.ca/pricing | no date on page (footer © 2026) |
| Colyseus Cloud: "from $15/mo" per location, no free tier ("Not at the moment"), unlimited bandwidth. | https://colyseus.io/pricing | no date on page |
| Heroic Cloud (Nakama): no public Nakama price; the page directs to sales. The only listed price is Satori "from $600/month". | https://heroiclabs.com/pricing | no date on page |

### 1.4 NAT traversal: how often is TURN needed?

| Claim | Source | Date |
|---|---|---|
| callstats.io: "22% of the conferences need some kind of TURN relay server" (data Jan 2015 to Feb 2016). | https://webrtchacks.com/usage-stats/ | 2016-04-08 |
| appear.in rtcstats (Philipp Hancke): about 12.1% of calls on TURN/UDP, 5% TURN/TCP, under 0.5% TURN/TLS. The post references Firefox 54, so roughly 2017. **Snippet-only** (403 on fetch). | https://medium.com/@fippo/what-kind-of-turn-server-is-being-used-d67dbfc2ff5d | ~2017 |
| BlogGeek glossary: "You can expect anything between 0 and 50 percent sessions to go via relay". | https://bloggeek.me/webrtcglossary/turn/ | updated Oct 2026 |
| Metered blog says Chrome UMA telemetry shows 20-25% of sessions via TURN. Vendor claim with no linked data (**unverified**). | https://www.metered.ca/blog/what-is-a-turn-server/ | undated |

**Planning assumption (design):** about 20-25% of players will need TURN, and some school or office networks will need TURN over TLS on 443. Measure in production with `getStats()`: check whether the selected candidate pair is of type `relay`.

### 1.5 Netcode references

**Rocket League, primary source.** GDC 2018 slides by Jared Cone: https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf (text extracted with pdftotext; the PDF was created 2018-03-27). Slide text, quoted:

- "Bullet Physics Engine", "Fixed tick rate (120hz, 8.33ms)"
- "Input delay is not an option", "100% server authoritative"
- "Client predicts his vehicle / Server authoritative ball / Client interpolates ball / Client's vehicle and the ball exist in two different timelines"
- "Server buffers player inputs", "Client predicts everything"
- Prediction and correction: "Revert all physics actors to that frame in history", "Run multiple physics frames to catch up"
- "Predict Everything … Works well with ball (predictable) / Not as well with cars (unpredictable) … Expensive corrections / 200ms ping, 120hz = 24 correction frames"

The talk video is https://www.youtube.com/watch?v=ueEmiDM94IE (linked from https://gamedeveloper.com/design/video-the-rocket-science-behind-i-rocket-league-s-i-physics, 2018-04-24). Rocket League's network send rate is **unverified**: the slides confirm only the 120 Hz physics tick.

**Gaffer on Games (Glenn Fiedler):**

- **"Networked Physics in Virtual Reality"** (2018-02-22): https://gafferongames.com/post/networked_physics_in_virtual_reality/
  - Distributed authority: a player takes authority over cubes they interact with, and a thrown cube takes authority over cubes it hits.
  - Per-object authority and ownership sequence numbers; "an increase in ownership sequence wins over an increase in authority sequence number".
  - The host is the arbiter: guest packets go through the host, which accepts or corrects them.
  - State sync was chosen over lockstep because PhysX is not deterministic.
  - Quantisation is applied on both sides, priority accumulators choose what goes in each packet, and avatars get a 100 ms jitter buffer.
- **"Snapshot Interpolation"** (2014-11-30): https://gafferongames.com/post/snapshot_interpolation/
  - Rule: buffer enough delay to "lose two packets in a row". That means about 350 ms at 10 pps, 150 ms at 30 pps and about 85 ms at 60 pps.
  - Extrapolation is weak for rigid bodies because "their motion is non-linear and unpredictable".
  - Hermite interpolation using velocities removes linear-interpolation jitter.
- **"State Synchronization"** (2015-01-05): https://gafferongames.com/post/state_synchronization/
  - "we send both input and state", including linear and angular velocity. The receiver keeps "extrapolating forward with the last input received".
  - Priority accumulator; a jitter buffer of "4-5 frames @ 60HZ".
  - "snap the physics state hard", and smooth only the visual layer with a decaying error offset.
- **"Snapshot Compression"**: https://www.gafferongames.com/post/snapshot_compression/
  - Smallest-three quaternion: a 2-bit index plus the three smallest components in [-0.707, +0.707].
  - Position packed into 50 bits instead of 96; about 10 bytes per cube.

**Gabriel Gambetta, "Entity Interpolation":** https://www.gabrielgambetta.com/entity-interpolation.html

- "Suppose you're making a car racing game." "A car that goes really fast is pretty predictable." "a racing car can't do a 180º turn instantly."
- "if the player crashes against something, the predicted position will be extremely wrong."
- Interpolation means showing other players "in the past", about 100 ms behind.

**Valve, Source Multiplayer Networking:** https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking returned 403, so its interpolation figures are not cited.

**Unity Netcode for GameObjects:**

- **1.9.1 physics page:** with client-authoritative movement, "collisions only result in realistic dynamic collisions" if the object collides with "other NetworkObjects (owned by the same client)". https://mp-docs.dl.it.unity3d.com/netcode/1.9.1/advanced-topics/physics
- **2.6 distributed-authority page:** "there's typically no single physics simulation governing the interaction of all objects". A session owner is auto-promoted if they leave. The topology "is typically not suitable for high-performance competitive games". https://docs.unity3d.com/Packages/com.unity.netcode.gameobjects@2.6/manual/terms-concepts/distributed-authority.html

**Photon Fusion, Advanced Forecast Vehicle Physics sample (Shared mode):** "the player who is hitting the object has authority both over their car and the object". This applies to the ball and cubes, not car-on-car. It "gives the best player experience as they are not susceptible to corrections from any other authority", and "there can be slight differences in behaviour between the authority and other players". https://doc.photonengine.com/fusion/v2/technical-samples/advanced-forecast-vehicle-physics

**Roblox network ownership:**

- The engine assigns ownership of unanchored parts to clients based on proximity and hardware.
- In the vehicle example, the driver should own the vehicle, because otherwise "The driver will have to wait several network cycles".
- "Roblox cannot verify physics calculations when a client has ownership."

https://create.roblox.com/docs/physics/network-ownership

**Valve ragdolls (snippet-only, 403):**

- Client-side ragdolls "are handled completely on a per-client basis and are much cheaper and simpler than their server-side counterparts".
- Client-side death ragdolls can look different for each player.

Pages: https://developer.valvesoftware.com/wiki/Client_ragdoll and https://developer.valvesoftware.com/wiki/Prop_ragdoll

**Rapier determinism:** "The WASM/Typescript/JavaScript version of Rapier is fully cross-platform deterministic", given the same version, the same insertion order and deterministic inputs. Transcendental functions such as `Math.sin` may differ across platforms. https://rapier.rs/docs/user_guides/javascript/determinism/

**NTP (RFC 5905, June 2010):** "theta = T(B) - T(A) = 1/2 * [(T2-T1) + (T3-T4)]"; "delta = (T4-T1) - (T3-T2)". https://www.rfc-editor.org/rfc/rfc5905.html

**Other games: internals not confirmed from primary sources (unverified)**

- **BeamMP:** the server README says only "The server is the point through which all clients communicate" (https://github.com/BeamMP/BeamMP-Server). Forum posts describe client-to-client replication and desync (https://forum.beammp.com/t/beammp-replication-feedback/1214390). That each client simulates its own car is an inference, so **unverified**.
- **Forza Horizon:** I found no official netcode description. A TechRaptor article (403) reports that desync may cause rams. **Unverified.**
- **Trackmania:** cars pass through each other in online play (https://en.wikipedia.org/wiki/TrackMania_Nations). No official Nadeo rationale found.
- **GTA Online:** peer-to-peer with object ownership migration according to the FiveM community (https://forum.cfx.re/t/onesync-severe-vehicle-entity-desync-with-repeated-ownership-migration-and-invalid-uniqifier-reproducible-on-clean-server/5422910). No Rockstar source. **Unverified.**

### 1.6 Voice

| Claim | Source | Date |
|---|---|---|
| In mesh, each outgoing video stream has its own encoder ("10 encoders is brutal"). For audio-only, a reply in the comments: "I'd assume 10 or so users should be possible", and "Haven't seen any mesh solution that works well in production for voice or video calls." | https://bloggeek.me/webrtc-p2p-mesh/ | 2020-11-02 |
| Twilio Voice SDK default Opus is about 40 kbps per direction. This is Twilio's SDK, not Chrome. | https://support.twilio.com/hc/en-us/articles/13527980995355-Twilio-Voice-SDKs-Supported-Audio-Codecs | checked 2026-12-11 |
| Chrome's default Opus bitrate (said to be 32 kbps mono, 64 kbps stereo in a 2021 W3C log) is **unverified** for current Chrome. | https://lists.w3.org/Archives/Public/public-webrtc-logs/2021Feb/0129.html | 2021-02 |
| Discord Activities "run in an iframe in Discord on desktop, mobile, and web" through the Embedded App SDK. | https://docs.discord.com/developers/activities/overview | checked 2026-12-11 |
| CPU cost of an 8-way WebRTC audio mesh on a low-end laptop: **no measurement found. Measure before committing.** | none | |

---

## 2. Topology options compared

| Option | Server cost at hobby scale | Latency, car to car | Packet loss behaviour | NAT problems | Host leaves | Weak host laptop | Build effort |
|---|---|---|---|---|---|---|---|
| **A. WebRTC mesh plus DO room (recommended)** | ~$0. The DO only handles signalling and control; TURN for about 20-25% of players fits in 1,000 GB free. | One direct hop | UDP-like (unreliable, unordered channel) | 28 pairs for 8 players; TURN fallback | Nothing to migrate. Room state lives in the DO. | No relay load on any player | Medium to high (WebRTC plus DO) |
| B. WebRTC star, one player is host | ~$0 | Two hops (A to host to B) | UDP-like | 7 links; host's NAT matters | Needs host migration and re-signalling | Host uploads about 46 KB/s and fans out 7 streams | Medium |
| C. All traffic through DO WebSocket relay (runner-up) | Free for about 3.5 eight-player room-hours/day, then $5/month plus about $0.01/room-hour if billed fractionally (more if billed in whole millions; see 3.4) | Two legs via one DO location | TCP head-of-line stalls | None | Nothing to migrate | None | Low |
| D. Colyseus or plain `ws` on Fly.io or Railway | $2-5/month VM; Colyseus Cloud from $15/month | Two legs via one region | TCP head-of-line stalls (WebSocket) | None | Server keeps state | None | Low to medium. Colyseus 0.18 adds prediction tools KinDrive does not need. |
| E. geckos.io (server WebRTC) on VPS | VPS cost; needs an open UDP range | Two legs | UDP-like | Server must expose UDP ports | Server keeps state | None | Medium; ops work |
| F. WebTransport server | VPS cost (no Workers support found) | Two legs | Datagrams, UDP-like | None | Server keeps state | None | High: no built-in Node server; Safari only since 26.4 (2026-03-24) |
| G. Nakama | Self-host VM, or Heroic Cloud (sales quote) | Two legs | WebSocket | None | Server keeps state | None | High; far more than needed |

**Why A over B:** the passenger and collision designs need low latency between the two drivers involved, and in a mesh no player carries relay load. Host migration disappears because the DO is the room's durable home. A only costs more connections (28 versus 7), and at about 33-byte payloads those are cheap in bandwidth. Their CPU cost on a weak laptop is **unmeasured**; see risks.

**Why A over C:** C is the easiest thing to build, but every gameplay message is billed through the DO and runs over TCP. A keeps the DO as a low-rate control plane that can hibernate.

C is the right **first prototype transport**, though. The DO room has to exist anyway for the lobby, and the same binary message format can later move onto data channels. Keep C as a last-resort fallback path.

---

## 3. Quantitative analysis

### 3.1 How far apart two players' views drift (arithmetic)

Rocket League's slides name the problem: the "Client's vehicle and the ball exist in two different timelines". For two cars:

- If driver A renders remote car B delayed by d seconds, B appears vB·d behind its true position. B, rendering A, sees A vA·d behind.
- So the two players disagree about their relative longitudinal position by about **(vA + vB)·d**.
- At 40 m/s each, with d = 0.100 s (interpolation buffer only): (40 + 40) x 0.1 = **8 m**.
- With a realistic d = 0.15 s (100 ms buffer plus about 50 ms one-way latency, an assumption): 80 x 0.15 = **12 m**, about 2.5 car lengths (assuming about 4.5 m per car).
- Against traffic that is evaluated at the present time, an interpolated remote car is drawn 40 x 0.15 = **6 m behind** where it really is. A clean near-miss on the owner's screen looks like a clip on everyone else's.

### 3.2 Extrapolation error at highway speed (arithmetic)

If the remote car is extrapolated to the present with its last known velocity, position error comes only from acceleration the receiver didn't know about during the horizon T: error ≈ ½·a·T².

- Lane change, a ≈ 4 m/s² (assumed), T = 0.15 s: 0.5 x 4 x 0.0225 = **0.045 m**.
- Hard braking, a ≈ 9 m/s² (assumed): **0.10 m**.
- A crash breaks this. A car stopping against a wall can be overshot by up to v·T = 40 x 0.15 = 6 m before the correction arrives. Gambetta warns of exactly this: "if the player crashes against something, the predicted position will be extremely wrong".

At highway speed, extrapolation error is centimetres while interpolation offset is metres, except during crashes. That fits Gambetta's "a car that goes really fast is pretty predictable" and Gaffer's state-sync approach (extrapolate with the last input, snap physics, smooth the visual error).

### 3.3 State packet design and bandwidth

**CarState record**, owner to peers (design):

| Field | Encoding | Bytes |
|---|---|---|
| carId plus flags (crashed, lights, horn, handbrake, reverse, braking) | u8 + u8 | 2 |
| tick / sequence | u16 (wraps) | 2 |
| position x, z | i32, 1 cm resolution (±21,474 km, enough for an endless road without rebasing) | 8 |
| position y | i16, 1 cm (±327 m; assumes the road's elevation stays within ±327 m of the origin, otherwise rebase or use i32) | 2 |
| orientation | smallest-three: 2-bit index + 3 x 10 bits (Gaffer technique) | 4 |
| linear velocity | 3 x i16, 1 cm/s (±327 m/s) | 6 |
| angular velocity | 3 x i16, 0.001 rad/s (±32.7 rad/s) | 6 |
| controls: steer i8, throttle u8, brake u8 (drive engine audio, brake lights and extrapolation) | | 3 |
| **Total per car** | | **33** |

- **Packet header:** message type u8 plus sender session time u32 in ms = 5 bytes. One-car packet payload = **38 B**.
- **Derived locally, never sent:** wheel spin (from velocity), suspension (from local raycasts), skid marks and particles.
- **Transport overhead per data-channel packet (estimate, unverified):** IPv4 20 + UDP 8 + DTLS record header 13 + AES-GCM nonce and tag 24 + SCTP common header 12 + DATA chunk header 16 ≈ **93 B**. Use **95 B** below. IPv6 adds 20. TURN ChannelData adds 4.
- So the overhead is bigger than the payload. Wire size per one-car packet ≈ 38 + 95 = **133 B**.

**Recommended mesh at 20 Hz.** Each player sends its own car to 7 peers.

- Upstream per player = 7 x 20 x 133 = 18,620 B/s ≈ **18.6 KB/s ≈ 149 kbps**. Payload only: 7 x 20 x 38 = 5.3 KB/s.
- Downstream per player: the same, **≈ 18.6 KB/s ≈ 149 kbps**.
- At 30 Hz: 7 x 30 x 133 = 27.9 KB/s ≈ **223 kbps** each way.
- Whole room at 20 Hz: 8 x 18.6 ≈ 149 KB/s, spread over the players' own links. No server carries it.
- Traffic adds 0 B/s at baseline (deterministic). Claimed traffic cars add 33 B records at 10 Hz from their claimant while active.

**Star, for comparison, at 20 Hz.** Host bundles the other 7 cars into one packet: 5 + 7 x 33 = 236 B payload + 95 = 331 B.

- Client upstream 20 x 133 = 2.7 KB/s. Client downstream 20 x 331 = 6.6 KB/s.
- **Host upstream 7 x 6.6 = 46.3 KB/s (~370 kbps).** Host downstream 18.6 KB/s.

**DO WebSocket relay (runner-up) at 20 Hz.** TCP, TLS and WebSocket overhead assumed at about 70 B per message (estimate, unverified; excludes ACK packets).

- Client upstream 20 x (38 + 70) ≈ 2.2 KB/s.
- Downstream: about 15.1 KB/s if the DO forwards each message (140/s x 108 B), or about 6.1 KB/s if it batches per tick (20 x (236 + 70)).

**Tick rate choice (design):**

- Send at 20 Hz by default and at 30 Hz as an option for strong connections.
- Lower the rate to 10 Hz for peers more than about 300 m away, using a Gaffer-style priority accumulator.
- Physics stays at a fixed local rate (for example 60 Hz) and is independent of the send rate. Rocket League's slides argue for a fixed tick ("Fixed tick rate for consistency").

### 3.4 Durable Object free-tier arithmetic

Inputs from the DO pricing page: incoming WebSocket messages billed at 20:1, 100,000 requests/day free, 13,000 GB-s/day free, 128 MB per DO.

**Gameplay relayed through the DO (option C), 8 players at 20 Hz:**

- 8 x 20 = 160 incoming messages/s, divided by 20 = **8 billed requests/s = 28,800/hour**.
- **Requests bind first:** 100,000 / 28,800 = **3.47 room-hours per day**.
- Duration: 0.128 GB x 3,600 s = 460.8 GB-s/hour, so 13,000 / 460.8 = 28.2 room-hours per day.
- A room at 20 Hz never hibernates, so it bills duration the whole time. Batching with `setInterval` also prevents hibernation.
- With 4 players: 14,400 requests/hour, so 6.9 room-hours per day.
- On the $5/month paid plan:
  - Included: 1M requests (34.7 room-hours) and 400k GB-s (868 room-hours).
  - Rates: requests cost 28,800 x $0.15/M = $0.0043/room-hour, and duration costs 460.8 x $12.50/M = $0.0058/room-hour. Marginal total ≈ $0.010/room-hour **if billed fractionally**.
  - **Rounding caveat:** the pricing page's own worked example rounds billable units **up to the next million**. It bills 20.61M requests as 21M, and 152,960 GB-s as 1M GB-s ($12.50). I show both ways below.
  - **300 room-hours/month:** requests 8.64M - 1M included = 7.64M. Duration 138,240 GB-s is under the included 400k, so duration adds $0.
    - Fractional: 7.64M x $0.15 = $1.15, total **$6.15/month**.
    - Rounded up: 8M x $0.15 = $1.20, total **$6.20/month**.
  - **1,000 room-hours/month:** requests 28.8M - 1M = 27.8M. Duration 460,800 - 400,000 = 60,800 GB-s over the allowance.
    - Fractional: $4.17 + $0.76, total **$9.93/month**.
    - Rounded up: 28M x $0.15 = $4.20, plus 1M GB-s x $12.50 = $12.50, total **$21.70/month**.
  - With rounding, the per-room-hour figure is lumpy. Each further 1M GB-s step costs $12.50 and covers about 2,170 room-hours.

**DO used only for signalling and control (option A):**

- **Setup:** mesh setup is about 28 pairs x (offer + answer + roughly 10 ICE candidates) ≈ 340 incoming messages per session, about 17 billed requests, plus 8 connection requests.
- **Steady-state control traffic depends on the clock-ping rate:**
  - **Pinging every 2 s per client:** 8 x 0.5 = 4 msg/s. That is 14,400/hour ÷ 20 = **720 billed requests per room-hour**, so 100,000 / 720 ≈ **139 room-hours/day free**.
  - **Recommended: ping every 10 s per client after the join burst** (section 6). That is 0.8 msg/s, plus about 0.2 msg/s of other control traffic (seat changes, eject events, traffic claims), so about 1 msg/s. That is 3,600 ÷ 20 = **180 billed requests per room-hour**, so 100,000 / 180 ≈ **555 room-hours/day free**.
- **Duration:** the pricing page says "Durable Objects that are idle and eligible for hibernation are not billed for duration". With the Hibernation API and no `setInterval`, only the milliseconds spent handling each message are billed, far under 13,000 GB-s/day.
- **Conclusion (arithmetic):** the control-plane DO stays free up to roughly **140-555 eight-player room-hours per day**, depending on the ping rate. That is far above hobby scale, and about 40-160x more room-time than relaying gameplay through the DO.

### 3.5 TURN and SFU arithmetic

- **TURN, mesh at 20 Hz:** a relayed player's downstream is about 18.6 KB/s ≈ 67 MB/hour. If the relay-to-peer leg is also billed (not clear from the FAQ, so I double it to be conservative), that is about 134 MB/hour.
  - The free 1,000 GB covers about 7,500-15,000 relayed-player-hours per month.
  - At about 22% of players relayed (callstats) in 8-player rooms (≈ 1.8 relayed players per room), that is about 0.12-0.24 GB per room-hour, so **about 4,000-8,000 room-hours/month free**.
- **Voice through the Cloudflare SFU (optional later):** each client publishes once (ingress is free) and receives 7 streams.
  - At 32 kbps (assumed): 8 x 7 x 32 kbps = 1,792 kbps = 224 KB/s ≈ **0.81 GB per 8-player room-hour**, so the free 1,000 GB covers about 1,240 room-hours.
  - At 40 kbps: about 1.0 GB/room-hour.
  - Overage is about $0.04-0.05 per room-hour. RTP overhead is excluded, and the voice allowance is shared with TURN.

---

## 4. The five hard cases

### Hard case 1: passenger in someone else's car

**What the sources say:**

- Gambetta: showing remote entities about 100 ms in the past is the standard trade-off, with interpolation used so you are "always showing the user actual movement data".
- Gaffer: Hermite interpolation with velocities removes jitter, and the buffer should survive two lost packets.
- Rocket League: a mix of timelines (predicted car, interpolated ball) causes disagreement.

**Is 100 ms acceptable?** Yes, as long as the entire scene the passenger sees is on the same delayed timeline. A passenger has no driving input, so a constant delay can't be felt. The one thing that would expose it is mixing timelines: traffic drawn at present time beside the passenger's car drawn 150 ms late gives a 6 m inconsistency (section 3.1), and a near-miss the driver made would look like a crash.

**Design: passenger timeline.**

1. The passenger client sets `T_render = T_session - D`. D is adaptive: start at 2 send intervals plus p95 jitter, so at 20 Hz that is 100 ms + jitter ≈ 120-150 ms, in line with Gaffer's two-lost-packets rule. Clamp D to 80-250 ms.
2. **Everything is evaluated at `T_render`:**
   - the host car, interpolated;
   - all other remote cars, interpolated (not extrapolated);
   - deterministic traffic, evaluated at `T_render`. This costs nothing because it is a pure function of time;
   - claimed traffic cars, interpolated;
   - timestamped events (crash, eject, horn), scheduled to fire when `T_render` reaches their timestamp.
3. **Interpolation:** Hermite on position using the packet velocities (Gaffer), slerp on orientation, and linear on controls (steering-wheel animation, engine RPM sound).
4. **Jitter buffer:** keep about 3-4 snapshots per remote car. Adjust the render clock by ±2% to keep buffer depth near target (time-stretching instead of jumps), similar in spirit to Rocket League's input-buffer throttling.
5. **Starvation:** if the next snapshot is late, extrapolate for at most 250 ms with the last velocity, then hold, then blend back over about 200 ms when data resumes.
6. **Comfort:**
   - The camera is rigidly attached to the interpolated car transform, so there is no extra smoothing lag on the car itself.
   - Head free-look is local input and responds instantly.
   - Optional cosmetic head sway is driven by acceleration computed from the interpolated motion and low-pass filtered.
7. **Bandwidth:** the passenger already receives the driver's stream in the mesh, so it costs nothing extra.
8. **If the driver disconnects:** the DO promotes the first passenger to driver. That client creates the physics body from the last received state (position and velocity, so there is no pop) and starts sending CarState. Otherwise passengers get the respawn screen.

### Hard case 2: collision between two player-owned cars

**What the sources say:**

- **Unity NGO:** with client authority, collisions are only realistic between objects of the same owner.
- **Unity distributed authority:** there is "no single physics simulation governing the interaction of all objects".
- **Photon Fusion:** the player who is hitting takes authority over the object it hits. This is applied to the ball and cubes, not to another player's car, and it leaves "slight differences in behaviour".
- **Gaffer VR:** authority sequence numbers with host arbitration.
- **Rocket League:** it avoids the problem with 100% server authority and "predict everything" rollback, but that is "Not as well with cars (unpredictable)" and has "Expensive corrections / 200ms ping, 120hz = 24 correction frames". That means re-simulating every physics actor 24 times in one frame, which is a poor fit for weak laptop CPUs running wasm vehicle physics. It also needs a server physics process (money).
- **BeamMP and Forza:** **unverified**.

**Design: symmetric owner-side response with impulse reconciliation.**

1. **Never transfer authority over a driven car.** Taking it would freeze the other player's controls.
2. **Remote cars are present-time proxies:**
   - On each driver's machine, a remote car is a **dynamic body with its real mass**, extrapolated to `T_session` (section 5).
   - A stiff PD controller pulls its position, velocity, orientation and angular velocity toward the dead-reckoned network target.
   - Because the two cars are compared in the same (present) timeline, contact geometry on both machines agrees to within the extrapolation error (centimetres, section 3.2), not the 8-12 m that interpolation would give.
3. **Each owner's physics resolves the contact for both bodies.** Only the owner's own car result is authoritative and gets broadcast. The proxy is knocked aside locally, then pulled back to the incoming network state, which by then already contains the other owner's own response.
   - Use a dynamic proxy, not a kinematic one. A kinematic proxy has infinite mass, so each driver would bounce as if hitting a wall: double-strength, asymmetric hits.
   - **Relax the controller on contact.** Otherwise, for the 100-150 ms until the other owner's post-impact state arrives, the stiff PD controller would drag the proxy back toward its pre-impact extrapolated target. It would then act like the kinematic proxy rejected above. The rule:
     - When the local sim reports contact between my car and proxy P at `tContact`, drop P's PD gains to near zero, so P moves as a free rigid body.
     - Ignore P's network snapshots stamped before `tContact`, because they are pre-impact.
     - When the first snapshot stamped after `tContact` arrives, retarget to it and blend the gains back to full over about 100 ms.
     - If no such snapshot arrives within 300 ms (loss), re-engage the controller toward the latest extrapolated target anyway.
4. **Impulse reconciliation message (reliable, peer-to-peer):** `{carA, carB, tContact, impulse J (3 x i16), contact point}`.
   - The receiver checks whether its own simulation registered a contact with that car within ±150 ms.
   - If yes, it ignores the message, because both sides already simulated it.
   - If no (a grazing hit that only one side saw because of extrapolation error), it applies J, clamped to a maximum delta-v, to its own car, smoothed over 2-3 physics steps.
5. **Crash and ejection decisions are made only by each car's owner,** from its own car's delta-v. The owner is the single source of truth for "did my car crash hard".
6. **Visual smoothing:** proxy corrections use Gaffer's decaying visual error offset. Physics snaps, the render blends.
7. **This needs prototyping** with an artificial 50-150 ms delay and 1-3% loss. It is a design, not a cited practice. The fallback if it feels bad: soften car-car collisions (lower restitution, cap delta-v), which friends-only co-op tolerates.

### Hard case 3: who owns AI traffic

**What the sources say:**

- Rapier JS/wasm is cross-platform deterministic given the same version, insertion order and inputs, but transcendental functions can differ.
- Photon: the hitter takes authority over the object it hits.
- Gaffer: authority passes to whoever interacts, with sequence numbers and an arbiter.

**Design: closed-form traffic plus claim-on-contact.**

1. **Traffic is not physics until hit.** Each traffic car is a pure function `pose = f(seed, carIndex, t)`:
   - Its lane, spawn time, a speed profile that is piecewise constant or linear, and lane-change times all come from a seeded PRNG.
   - Lane changes follow precomputed smooth curves.
   - Conflicts between traffic cars are avoided when the schedule is generated (spacing rules), not by run-time reaction.
2. **Constraint: traffic must not react to players.** If it brakes for a player's car, it depends on remote inputs and stops being deterministic. Cosmetic reactions (horn, hazard lights) are fine. A gameplay reaction (swerving) must go through a claim (step 4).
3. **Because f is closed form, errors don't accumulate.** Nothing is integrated over time, so tiny floating-point differences (for example in `Math.sin`, per the Rapier note) stay tiny. Prefer basic arithmetic and polynomial splines over trig where convenient. Enforce an identical traffic code version in the join handshake.
4. **Each client instantiates only traffic near cars it cares about** (its own car, or the car it rides in, plus nearby cars). Far traffic costs no CPU, which keeps the 40-100 car load cheap.
5. **Claim on contact:**
   - When a driver's car hits a traffic car, or a contact is predicted within the next physics step, that driver's client turns it into a dynamic body at once, using its current analytic pose and velocity (optimistic). It then sends `claim{carIndex, tContact, state}` to the DO over the control WebSocket.
   - The **DO accepts the first claim it receives** for that car index (sequencer) and broadcasts `detached{carIndex, owner, tContact, initialState}`.
   - All clients remove the car from the deterministic schedule and treat it like a remote car. The owner streams CarState at 10 Hz until the car rests, sends a final rest pose, and the car despawns once it is behind every player.
6. **Ties:** a losing claimant receives `detached` naming someone else. It turns its local copy into a proxy that follows the winner's stream, with visual error smoothing (Gaffer). Its own car keeps whatever response it already simulated, as in hard case 2.
7. **A second hit on a detached car:** follow the Gaffer pattern. The new hitter sends `claim` with `authoritySeq + 1`, and the DO accepts the higher sequence number.
8. **Claims extend to any body a client owns, not just its car.** Closed-form traffic can't react to a wreck either. A claimed car lying in a lane, or a player's crashed car, would otherwise be driven into by following traffic while no player's car is touching anything.
   - **Rule:** when any body a client owns (its car, or a traffic car it has claimed) contacts, or is about to contact, an unclaimed traffic car, that client claims it. This matches Gaffer's "thrown cube takes authority over objects it hits".
   - **Chain cap for weak laptops:** at most about 4 actively simulated claimed bodies per client (tunable after measurement). Bodies at rest are frozen and cost nearly nothing.
   - **Beyond the cap, or to stop pile-ups growing:** when a claimed body comes to rest blocking a lane, its owner sends `laneBlock{lane, sFrom, sTo}` through the DO.
     - The DO stamps it with an effective time of `now + 250 ms`, so every client has it before it applies, and appends it to the room's ordered event log.
     - The traffic function becomes `f(seed, carIndex, t, eventLog)`. Cars scheduled to reach the block change lane early, or brake to a stop behind it.
     - This stays deterministic, because every client applies the same ordered log at the same session time.
     - Any traffic car that would still intersect the block (no free lane) fades out as a ghost instead of being claimed.
   - This adds complexity and appears as a risk in section 10.

### Hard case 4: crash ejection sync

**What the sources say:**

- Valve's client-side ragdolls are simulated per client and can look different for each player (snippet-only).
- Gaffer and Gambetta note that physics extrapolation diverges.

Streaming bones is the expensive alternative. With about 15 bones x about 10 B x 20 Hz x 4 occupants ≈ **12 KB/s per receiver per crashed car** (arithmetic, assumed bone count and encoding, payload only).

- In a mesh, the sender uploads that 7 times: **about 84 KB/s**.
- That is roughly 4.5x the normal 18.6 KB/s upstream, and all for something cosmetic.

**Design: one event, local simulation.**

1. The driver's client (car owner) detects the hard crash and sends a reliable `eject` event to all peers and the DO:
   ```
   { carId, tEject, carState@tEject,
     seed (u32),
     occupants: [{ playerId, seat }] }
   ```
2. Each client derives each occupant's launch velocity from `carVelocity + randomDir(seed, seat) x speed(seed, seat)`, using a shared PRNG such as a seeded xorshift so all clients get the same initial conditions. The ragdolls are then simulated **locally**.
3. Divergence after a few hundred milliseconds is accepted. This is the standard, Valve-style approach for cosmetic ragdolls.
4. Passengers apply the event when their delayed `T_render` reaches `tEject`, so they see the crash and the ejection in sync with the car they are watching.
5. **If ragdoll location matters to gameplay** (for example, a friend can drive over to "pick you up"):
   - The ejected player's own client is authoritative over its ragdoll **pelvis/root** only. It streams position and velocity at 10 Hz.
   - Other clients' local ragdolls get a soft spring that pulls the pelvis toward that stream. Limbs stay local.
   - That costs about 20 B x 10 Hz = 200 B/s per ejected player instead of bone streaming.
6. Respawn (owner-decided) resets any divergence.

### Hard case 5: voice chat

**What the sources say:**

- In mesh, each peer connection needs its own encoder for video. For audio-only, BlogGeek guesses "10 or so users should be possible" but has "Haven't seen any mesh solution that works well in production for voice or video calls".
- Opus bitrates: Twilio's default is about 40 kbps. Chrome's default is unverified.
- The Cloudflare SFU costs $0.05/GB egress after 1,000 GB free, with free ingress.
- Discord Activities run inside Discord on desktop, mobile and web.

**Mesh numbers (arithmetic, 32-40 kbps assumed):**

- Each client sends 7 streams: 224-280 kbps upstream plus RTP overhead. It also decodes 7 streams.
- Whether libwebrtc runs one Opus encoder per peer connection for the same track is **unverified**.
- **CPU cost on a low-end laptop is unmeasured**, and the browser tab already runs wasm physics and WebGL. Measure with `chrome://webrtc-internals` and the Performance panel before committing.

**Design:**

1. **v1: leave voice to Discord.** It costs $0 and no engineering, friends already use it, and it costs the game tab no CPU.
2. **v2 (optional): push-to-talk or open-mic in-game voice through the Cloudflare Realtime SFU, not a mesh.**
   - Each client encodes and uploads one stream (ingress free) and receives 7.
   - That uses about 0.81 GB per 8-player room-hour, so about 1,240 free room-hours per month, shared with TURN (section 3.5).
   - Proximity or per-car audio can be done client-side with WebAudio gain per stream.
3. **v3 (optional): Discord Activity.** Package KinDrive as a Discord Activity so groups launch it from a voice channel and get Discord voice for free. Iframe and network restrictions are **unverified**; check the Activities docs.

---

## 5. Interpolation or extrapolation for vehicles at 30-50 m/s

| Role | What to render | Technique | Why |
|---|---|---|---|
| Your own car | Present | Local physics, no network delay | Input delay is not an option (Rocket League slide). |
| Remote player cars, seen by a driver | Present (`T_session`) | Extrapolate from the latest snapshot using velocity and last controls (Gaffer state sync). Physics proxy with a PD controller toward the target; decaying visual error offset. | The same timeline as your car and the traffic is needed for collisions and weaving. Extrapolation error is centimetres (section 3.2); interpolation offset is 6-12 m (section 3.1). Gambetta: fast cars are predictable. |
| Remote cars that are crashed or tumbling (crashed flag set) | Delayed by D | Switch to interpolation until the flag clears | Crashes break extrapolation (Gambetta). Gaffer: rigid-body motion is non-linear. |
| Everything, seen by a passenger | Delayed by D | Interpolation (Hermite) for all cars; traffic evaluated at `T_render` | No local control, so the delay is invisible. A single timeline keeps the view consistent. |
| Traffic, not claimed | Driver: present. Passenger: `T_render`. | Closed-form evaluation | Zero cost at any time offset. |
| Ragdolls | Local | Local simulation | Cosmetic (Valve pattern). |

Extrapolation is capped at 250 ms. Beyond that, the car freezes and fades to a "connection lost" ghost (design).

---

## 6. Clock sync

1. Every client keeps a **session clock** `T_session = performance.now() + offset`, built on the monotonic `performance.now()` clock.
2. **The DO is the reference clock**, because it survives any player leaving. Workers' `Date.now()` is fixed at the time of the last I/O, which is the moment the ping arrived. That is the value we want, at millisecond resolution.
3. **NTP-style sampling (RFC 5905):**
   - The client sends `ping{T1}`. The DO replies `pong{T1, T2=T3=Date.now()}`. The client records T4.
   - offset θ = ((T2 - T1) + (T3 - T4)) / 2, and RTT δ = (T4 - T1) - (T3 - T2).
4. **Filtering (design):**
   - Take 8 samples at join, 100 ms apart, then 1 every 10 s per client. Every 2 s would quadruple DO requests; see 3.4.
   - Keep a 16-sample window and use θ from the **lowest-RTT sample**, which has the least queuing.
   - The WebSocket runs over TCP, so a retransmitted ping shows up as a high-RTT outlier and the filter drops it.
5. **Slew, don't step (design):** apply corrections smaller than 50 ms by speeding or slowing the session clock by up to 1%. Step only on the first sync or for errors over 250 ms.
6. **Target accuracy:** under 20 ms (design). At 40 m/s, 20 ms of clock error moves traffic 0.8 m between clients. That only matters at claim handoff, which is smoothed.
7. The session epoch (`t0`) and the traffic seed are chosen by the DO at game start and stored in DO SQLite storage.

---

## 7. Lobby flow and host migration (design)

1. **Create room.**
   - The player opens the site. The static client is served free and unlimited from Workers static assets.
   - They click Create. The Worker generates a 6-character code from a 32-symbol alphabet without 0, O, 1 or I (32^6 ≈ 1.07 billion combinations), with per-IP rate limiting.
   - The room DO is found with `idFromName(code)`.
   - The share link is `https://<domain>/r/CODE`.
2. **Join.**
   - The client opens a WebSocket to the room DO (`partysocket` handles automatic reconnection) and sends `{nickname, clientId, buildVersion}`.
   - `clientId` is a random UUID kept in `sessionStorage`, so a reload reclaims the seat.
   - The DO rejects a player if the room is full (8) or if `buildVersion` doesn't match, because deterministic traffic requires the same code on every client.
   - The DO broadcasts the roster.
3. **Mesh warm-up in the lobby.**
   - Connections start as soon as a player joins, so NAT failures show up before the race.
   - The client fetches short-lived TURN credentials (≤48 h, per the Cloudflare FAQ) from a Worker endpoint, so the API key never reaches the browser.
   - The DO relays offers, answers and ICE candidates. Each pair opens two data channels: `state` (`ordered:false, maxRetransmits:0`) and `events` (reliable, ordered).
   - The lobby UI shows a green, yellow or red link indicator per player, where yellow means relayed via TURN.
4. **Pick car or seat.**
   - Each player chooses "My own car" (picking a model and colour) or "Seat N in X's car".
   - The DO validates the choice: at most 4 seats per car, a seat only exists if its car exists, and if a car's driver switches to being a passenger, that car's passengers are freed.
5. **Ready, then start.**
   - The room leader (the creator, or the next player by join order if the creator leaves) starts once everyone is ready.
   - The DO picks the `seed` and `t0 = now + 3 s`, stores them, and broadcasts `start`.
   - Clients spawn on `T_session = t0`.
6. **Join in progress.** The DO sends a snapshot: roster, seats, seed, `t0`, the list of claimed traffic cars and their owners. The newcomer then connects to every peer.
7. **Host migration.**
   - There is no gameplay host to migrate. The DO holds the room, and "room leader" is just a lobby permission.
   - If the DO is evicted or restarted, its state is in SQLite storage and clients reconnect automatically.
   - **Driver leaves:** the DO promotes the first passenger to driver (hard case 1), or frees the seats.
   - **Claimed traffic car owner leaves:** the DO reassigns the car to the nearest remaining driver, or despawns it.
   - **Reconnect grace:** a seat is held for 60 s.

---

## 8. What runs free, and what costs money first

| Piece | Free tier | First cost |
|---|---|---|
| Static game client | Workers static assets: "free and unlimited" | None at hobby scale |
| Room DO (lobby, signalling, control, clock) with hibernation | DO free plan: 100k requests/day, 13,000 GB-s/day | About 555 eight-player room-hours/day free with 10 s clock pings (about 139 with 2 s pings), then $5/month Workers Paid (section 3.4) |
| STUN | Cloudflare: free and unlimited | None |
| TURN | Cloudflare: 1,000 GB/month free, shared with SFU | $0.05/GB after that. Only after roughly 4,000-8,000 eight-player room-hours/month (section 3.5) |
| Gameplay state | Peer-to-peer, no server | None |
| Voice v1 (Discord) | Free | None |
| Voice v2 (Cloudflare SFU) | Same shared 1,000 GB | Comes first if built: about 0.81 GB per room-hour, so the shared allowance runs out after about 1,240 voice room-hours/month, then about $0.04/room-hour |
| Runner-up (gameplay through DO) | About 3.5 eight-player room-hours/day | $5/month Workers Paid. About $6.20/month at 300 room-hours, and $9.93 (fractional) to $21.70 (rounded up to whole millions, as the pricing example does) at 1,000 room-hours |
| Alternatives | Fly.io: $5/month usage credit with a card, smallest VM $2.19/month. Railway: $5/month credit. | Colyseus Cloud from $15/month; Metered TURN Growth $99/month |

**Order in which costs appear as players grow** (recommended design):

1. Built-in SFU voice, if added.
2. TURN egress, beyond 1,000 GB.
3. DO or Workers requests, only at very large session counts.

With the runner-up design, DO requests come first, after about 3.5 room-hours/day.

---

## 9. Recommendation

**Topology:** a WebRTC full mesh of data channels for car state, with each player owning their car. A Cloudflare Durable Object per room serves as lobby, signalling, reliable control channel, event sequencer and clock. Cloudflare TURN is the fallback.

**Transport:**

- Car state: `RTCDataChannel{ordered:false, maxRetransmits:0}`, binary `ArrayBuffer`/`DataView` packets, 20 Hz.
- Events: a reliable data channel, mirrored to the DO where arbitration is needed (claims).
- Control: a hibernating DO WebSocket.
- **Library:** the native `RTCPeerConnection` API behind a thin wrapper, with signalling through our own DO. Alternatives:
  - Trystero 0.27.0: active, mesh rooms, can use a self-hosted relay. Its public relays are third-party with no SLA.
  - PeerJS 1.5.5: its free cloud server has no stated limits.
  - Not simple-peer: last release 2022.

**Why:**

1. $0 server cost at hobby scale.
2. UDP-like delivery, so no head-of-line stalls.
3. One-hop latency between the two drivers in a collision.
4. No player is a relay bottleneck, which matters on weak laptops.
5. No host migration, because room state lives in the DO.
6. Traffic costs no bandwidth.

**Implementation order (design):**

1. Build the DO room: lobby, seats, clock, and relay of CarState over WebSocket (the runner-up path) to get gameplay working quickly.
2. Add deterministic traffic, the passenger timeline, and the eject event.
3. Move CarState onto mesh data channels and keep the DO relay as a last-resort fallback.
4. Prototype car-car collisions under simulated latency and loss.
5. Optional voice through the SFU.

**Runner-up:** gameplay relayed through the same DO over WebSocket.

- It is simpler: no ICE, TURN or mesh failure modes.
- It costs $5/month once usage passes about 3.5 eight-player room-hours/day.
- Players far from the DO's location pay a two-leg latency.
- A packet loss causes a TCP stall of at least one RTT. Gaffer estimates about 1/5 s at 125 ms ping.
- Choose it if WebRTC connection problems prove painful in testing.

---

## 10. Open risks and unverified items

1. **WebRTC CPU on low-end laptops (top risk, on the hard constraint):** the cost of 7 peer connections (DTLS/SCTP encryption, ICE keepalives, 140 packets in and 140 out per second) alongside wasm physics and WebGL is **unmeasured**.
   - Measure it in week one on the weakest target machine.
   - **Fallback:** route CarState through the DO WebSocket relay (the runner-up). It is one socket per client, at the cost of the DO billing and TCP stalls in section 3.4.
   - The binary message format is the same either way, so switching is a transport flag.
2. **Mesh connection reliability:** 28 ICE negotiations, plus networks that block UDP. TURN over TLS on 443/tcp is supported by Cloudflare but adds latency. The real relay share is unknown; published figures are 2016-2017 (22%, about 17%), and BlogGeek says 0-50%.
3. **Car-car collision feel:** the hard case 2 design is untested. It needs a latency and loss harness.
4. **Clock sync over TCP:** jitter could exceed the 20 ms target on bad Wi-Fi. A fallback is to sync to a peer over data channels.
5. **Deterministic traffic** requires identical builds (enforced in the handshake), and traffic cannot react to players or wrecks without claims.
   - Chain claims behind a wreck can pile CPU onto one weak laptop. The design caps active claimed bodies at about 4 per client.
   - Past the cap, it relies on DO-sequenced `laneBlock` events in the traffic function, plus ghost fade-outs.
   - This is untested and adds complexity to the traffic generator.
6. **Single DO location:** the DO sits near whoever created the room. That only affects control and claim latency, not car state.
7. **Pricing and free tiers can change.** The figures here are as of the page dates listed. Fly.io, Railway, Metered and Colyseus pages show no dates.
8. **Unverified items:**
   - BeamMP, Forza, Trackmania and GTA Online netcode internals;
   - Rocket League's network send rate;
   - Chrome's Opus default bitrate;
   - audio-mesh CPU;
   - Metered's Chrome-UMA claim;
   - Workers WebTransport (not found);
   - per-packet DTLS/SCTP and TCP/TLS/WebSocket overhead figures (estimates from header sizes);
   - whether Cloudflare bills the TURN relay-to-peer leg;
   - Discord Activity network restrictions.
9. **Snippet-only (403):** Hancke's TURN split, the Valve ragdoll pages, and the TechRaptor Forza article.
10. **WebTransport:** Baseline since March 2026, but iOS/macOS needs 26.4+, and there is no Workers or built-in Node server. Not needed for this design. Revisit if moving to a dedicated server.
