# noesis

The HomeSI face: one Rust website over Caduceus. Noesis has no host-management hand. It neither reads appliance files nor starts processes nor writes configuration. Caduceus owns every appliance observation and change.

One collector replaces one typed current document. Maud renders the opening frame from that document, including explicit unavailable values rather than invented zeroes. A bounded SSE lease sends short state-change pokes; the browser pulls the current document and one pane-blind projector fills Maud's molds. No browser pane has its own poller or renderer.

## Run

Build with `cargo build --release --locked`, then run `target/release/noesis`.

Configuration is supplied through the environment, not an appliance file:

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOESIS_BIND` | `0.0.0.0:3015` | Website listener |
| `NOESIS_CADUCEUS_URL` | `http://127.0.0.1:3014` | Caduceus HTTP origin, without credentials or a path |
| `NOESIS_POLL_SECONDS` | `3` | Positive Hermes-alive observation cadence |

`NOESIS_BUILD_SHA` is a compile-time identity supplied by the pipeline. `/health` reports that identity without probing the host.

## Page and Caduceus doors

| Surface | Caduceus HTTP door |
| --- | --- |
| Hermes alive | `GET /api/v1/hermes/alive` |
| Portal tiles | `GET /api/v1/portals` |
| Add / remove a tile | `PUT /api/v1/portals/:slug`, `DELETE /api/v1/portals/:slug` |
| Manual contents | `GET /api/v1/docs/llms.txt` |
| Manual Markdown page | `GET /api/v1/docs/*page` for `.md` pages only |
| Current memory card | `GET /api/v1/local-ai/card` |
| Current door inventory | `GET /api/v1/doors` |
| Public schema seats | `GET /api/v1/schema/:id` for `caduceus.doors.readback.v1`, `caduceus.hermes.alive.v1`, and `caduceus.portals.v1` |

The sorted declaration is `src/bands/ui/face-surface.json`. Its `routes` are Caduceus namespaces; `wire_paths` additionally records every source-named wire template, including the gate's inventory door.

The current HomeSI source still serves the card under its pre-siman name. It has no siman consumer or provider door. The SI section reports that absence from the actual door inventory; it does not invent future routes or fabricate empty provider lists. If the card itself refuses, its actual signal is shown. This first cut does not add a second SI actuator.

Hermes-alive is never fetched at startup or by a plain page/state request. The first open SSE stream enables its observation; the last dropped stream disables it and cancels outstanding collector work. Streams expire after 30 seconds, send independent two-second heartbeats, and reconnect only while the document is visible. A ten-second browser watchdog closes a stale stream. Portal reads are coalesced at 15 seconds and the staff-backed card/inventory at 30 seconds while viewed; one non-Hermes opening observation seeds the initial document. A successful portal change requests an immediate registry read even without a viewer.

The Manual stays at `/manual/`. Its contents index and `.md` pages arrive only through Caduceus, never through a documentation-service socket. Other file extensions are refused before a Caduceus request. Relative Markdown links remain inside the Manual. Raw HTML is escaped, unsafe links are suppressed, and Markdown images render as their alternative text without an image request.

Portal changes are explicit same-origin JSON actions. An optional household PIN is forwarded only with that action, then cleared. Caduceus alone decides authorization. Raw mutation bytes and additive fields are forwarded unchanged; the returned receipt belongs to that caller and is never retained in the living document. Noesis never probes a portal's URL or health metadata.

## Release pipeline and the pool-owned edge

`.woodpecker.yml` has the Arcadia shape: registry-pen, a locked house-image build, pool publication, and ci-outcome. The image is `git.home.arpa/homeserversltd/rust-house:house`; the pool checkout is pinned to `757050dcbf4b2ffc93e1a71c0df343198b156082`. Build evidence is staged as `source-sha`, `env-sha`, and `rustc-version` beside the `noesis` binary. The release flag must carry `source_sha`, `env_sha`, and `rustc_version`; only the pool's publisher may mint or publish it.

The pipeline calls the pool's existing `ci/pipeline-entry.sh noesis`. That pinned pool currently refuses Noesis, rather than accidentally publishing another member's binary. Before admission can yield a release, the pool owner must enroll Noesis in `stamp/members.py`, the allowlist and dispatch in `ci/pipeline-entry.sh`, add its own Noesis publisher/wrapper (following `ci/arcadia/`), and enroll the HomeSI face in `checks/face_routes.py`. A newer enrolled pool pin then needs a separately authorized Noesis update. No private publisher, copied flag minter, pool edit, or successful release is claimed here.

Birth installation and the Harmonia HomeSI member are sibling lanes. Running the scratch program proves this face, not a born HomeSI or the whole appliance triple.

## Runtime shape

Processes are stateless and share-nothing beyond one replaceable current projection and active SSE viewers. Backing services remain Caduceus's responsibility; Noesis has no persistent store or Transactional Outbox. Write amplification is zero for face reads. Logs are Canonical Log Lines for changes, never request/response bodies or access logs. Command–Query Separation keeps reads trace-free. Receipts go home. Bounded outbound slots, body limits, deadlines, and leases provide backpressure without a retained request queue.

The source pattern is Arcadia's living state and Maud molds (`src/bands/api_root.rs`, `src/bands/ui/mod.rs`), poke/pull SSE (`static/app.js`), and its thin pool pipeline. Noesis intentionally does not copy the adjacent host-management helpers or the unconditional Hermes startup poll.
