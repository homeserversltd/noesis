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

Noesis opens on Portals. Its two tabs are Portals and Admin; the strip is swallowed for a guest and appears in Admin Mode. The face uses Coronatio's own library, portal and chrome CSS, copied byte-for-byte from `9bc78c39853f3fae37554269b7e44f11aabd9ca4`, with the four Test tab composite sheets copied from Coronatio `f177cec18d7649ea58eb2c2645e1f786b0e9dd87`, `_setting-row.css` from `74f0b90a6c5786a1c125d77b56140150a2d83e5b`, `_update-card.css` from `db52978efedd3184903979b3cdb2819451d4bcdb`, `_usage-bar.css` from `81b29335ed333b7da9f057c5461d21546bc721a2`, and `_button.css` from `21f5986d320ced34961f5d9a2f6c7faa3a5dba5e`. Its catalog supplies the default dark theme. Portal images and Font Awesome assets are embedded in the release; no runtime image directory is read. xenia-kit `93d32e092ed479662d3185384b9a94a595fc1dea` (0.6.0) supplies the library cards, buttons and Admin composites on Axum 0.8/Maud 0.27. The Crown's specialized PortalCard retains its own markup instead of substituting the kit's generic Card.

| Surface | Caduceus HTTP door |
| --- | --- |
| Hermes alive | `GET /api/v1/hermes/alive` |
| Available indicator chips | `GET /api/v1/appliance/stats` |
| Portal registry | `GET /api/v1/portals`, `caduceus.portals.v2` |
| Add / remove | `PUT|DELETE /api/v1/portals/{slug}` |
| Forgejo | `GET /api/v1/thyrsus/forge`, `POST /api/v1/thyrsus/forge-token` |
| Hermes dashboard login | `GET|POST /api/v1/hermes/dashboard-login`, `caduceus.hermes.dashboard-login.v1` |
| Woodpecker agent | `GET /api/v1/woodpecker/agent`, `POST /api/v1/woodpecker/agent-token`, `caduceus.woodpecker.agent.v1`, `caduceus.woodpecker.agent-token.v1` |
| Wi-Fi radio | `GET|POST /api/v1/network/device/wifi/radio` |
| Namespace inventory | `GET /api/v1/doors` |
| Public schema seats | `GET /api/v1/schema/:id` |

Each portal is one PortalEntry: `name`, `description`, `services`, `type`, `port`, `localURL`, `remoteURL`. Caduceus derives its path slug from the lowercased name with non-alphanumeric runs folded to `-`. Optional fields stay optional: a remote-only or unlinked entry is still shown. Noesis does not probe a portal destination or fabricate its health. Crown's host-local uptime has no matching Caduceus door, so it is omitted, not replaced by process age. Every called door/schema is declared in `src/bands/ui/face-surface.json`.

Enter Admin Mode reads the PIN switch: off enters immediately, on asks once and opens an attendance. Admin Mode exposes Add Portal and Remove, and the Admin tab. This is page-local presentation, not an authority grant. Exit, inactivity or refresh returns to regular mode; Caduceus alone authorizes changes. Raw mutation bytes and additive fields pass through unchanged. Receipts are not retained in the living document. Noesis never installs or operates a service.

The Manual is this box's own self-hosted mkdocs, reached as one portal card like any other; noesis renders no manual page. The SI tools are not on the face.

The Admin tab opens on System, with in-place Secrets, Updates, Memory and Wi-Fi sections. System shows tiles for CPU, RAM, root disk, temperature, box uptime when available, and GPU usage when present. Secrets uses a list of setting rows and shows forge posture and a write-only token field; Set sends one transient token, clears on submit and rereads posture. The Woodpecker agent row accepts the per-agent token minted in the household Woodpecker; it clears on submission and Admin Mode exit and shows only agent posture. The Hermes dashboard password field is write-only and clears on submission and Admin Mode exit; its door reports presence only, not password posture. A successful Set restarts the dashboard and ends its sessions. Secrets never enter the document, HTML, SSE or logs. Updates shows the interactable files and their Yes, Silence and Unsilence actions.

Updates draws each interactable file as a kit update card. Memory shows GPU slots and total use as kit usage bars above the model shelf. It reads Caduceus local-ai card, library and memory plus the local_ai config; only an owner's explicit press sends a slot or edition PUT. A box without a GPU still shows its shelf but cannot slot or eject models. Memory Max is offered only on supported cards.

Wi-Fi appears last in the Admin sections only when Caduceus reports a radio present. Its section offers only the radio switch; opening or leaving it never changes the radio. An explicit toggle sends the requested state and reads it again.

Hermes alive is fetched only while an SSE stream is open, never at startup or by a plain page/state request. The last dropped stream disables it and cancels outstanding polling work. Streams have independent two-second heartbeats and a 30-second lifetime; the visible browser renews and a watchdog retires a stale connection. Portal/chrome reads are coalesced at 15 seconds while viewed. One non-Hermes opening observation seeds frame zero; a successful portal change requests an immediate registry read.

HTTP surfaces are `/`, `/stage`, `/health`, `/admin/entry`, `/state`, `/events`, `/static/<asset>` and `/api/portals/images/<name>.png`. Changes at `/portals/<slug>`, `/thyrsus/forge-token`, `/hermes/dashboard-login`, `/woodpecker/agent-token`, `/interactables/<id>/<action>`, `/notifications/<id>/accept|dismiss`, `/api/v1/attendance/open` and `/api/v1/storage/vault/unlock` require same-origin JSON intent. `/interactables` reads the updates list.

## Release pipeline and the pool-owned edge

`.woodpecker.yml` has the Arcadia shape: registry-pen, a locked house-image build, pool publication, and ci-outcome. The image is `git.home.arpa/homeserversltd/rust-house:house`; the pool checkout is pinned to `757050dcbf4b2ffc93e1a71c0df343198b156082`. Build evidence is staged as `source-sha`, `env-sha`, and `rustc-version` beside the `noesis` binary. The release flag must carry `source_sha`, `env_sha`, and `rustc_version`; only the pool's publisher may mint or publish it.

The pipeline calls the pool's existing `ci/pipeline-entry.sh noesis`. That pinned pool currently refuses Noesis, rather than accidentally publishing another member's binary. Before admission can yield a release, the pool owner must enroll Noesis in `stamp/members.py`, the allowlist and dispatch in `ci/pipeline-entry.sh`, add its own Noesis publisher/wrapper (following `ci/arcadia/`), and enroll the HomeSI face in `checks/face_routes.py`. A newer enrolled pool pin then needs a separately authorized Noesis update. No private publisher, copied flag minter, pool edit, or successful release is claimed here.

Birth installation and the Harmonia HomeSI member are sibling lanes. Running the scratch program proves this face, not a born HomeSI or the whole appliance triple.

## Runtime shape

Processes are stateless and share-nothing beyond one replaceable current projection and active SSE viewers. Backing services remain Caduceus's responsibility; Noesis has no persistent store or Transactional Outbox. Write amplification is zero for face reads. Logs are Canonical Log Lines for changes, never request/response bodies or access logs. Command–Query Separation keeps reads trace-free. Receipts go home. Bounded outbound slots, body limits, deadlines, and leases provide backpressure without a retained request queue.

The source pattern is Arcadia's living state and Maud molds (`src/bands/api_root.rs`, `src/bands/ui/mod.rs`), poke/pull SSE (`static/app.js`), and its thin pool pipeline. Noesis intentionally does not copy the adjacent host-management helpers or the unconditional Hermes startup poll.
