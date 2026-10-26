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

Portals is the landing tab beside Manual and SI. Its card grid, tab strip and top bar use Coronatio's own library, portal and chrome CSS, copied byte-for-byte from `9bc78c39853f3fae37554269b7e44f11aabd9ca4`. Its catalog supplies the default dark theme. Portal images and Font Awesome assets are embedded in the release; no runtime image directory is read. xenia-kit `3294ebd9` (0.2.0) supplies the library cards and buttons on Axum 0.8/Maud 0.27. The Crown's specialized PortalCard and tab strip retain their own markup instead of substituting the kit's generic Card or Tabs.

| Surface | Caduceus HTTP door |
| --- | --- |
| Hermes alive | `GET /api/v1/hermes/alive` |
| Available indicator chips | `GET /api/v1/appliance/stats` |
| Portal registry | `GET /api/v1/portals`, `caduceus.portals.v2` |
| Add / remove | `PUT|DELETE /api/v1/portals/{slug}` |
| Manual | `GET /api/v1/docs/llms.txt`, `GET /api/v1/docs/*page` |
| Memory card | `GET /api/v1/local-ai/card` |
| Namespace inventory | `GET /api/v1/doors` |
| Forgejo | `GET /api/v1/thyrsus/forge`, `POST /api/v1/thyrsus/forge-token` |
| Public schema seats | `GET /api/v1/schema/:id` |

Each portal is one PortalEntry: `name`, `description`, `services`, `type`, `port`, `localURL`, `remoteURL`. Caduceus derives its path slug from the lowercased name with non-alphanumeric runs folded to `-`. Optional fields stay optional: a remote-only or unlinked entry is still shown. Noesis does not probe a portal destination or fabricate its health. Crown's host-local uptime has no matching Caduceus door, so it is omitted, not replaced by process age. Every called door/schema is declared in `src/bands/ui/face-surface.json`.

Enter Admin Mode exposes Add Portal, Remove and the optional one-action household PIN. This is page-local presentation, not an authority grant. A refresh returns to regular mode; Caduceus alone authorizes changes. Raw mutation bytes and additive fields pass through unchanged. Receipts are not retained in the living document. Noesis never installs or operates a service.

SI keeps the memory card, who burns what, providers and the password field “Your HomeServer's Forgejo token”. Missing doors show an appliance-language empty state rather than raw signals. Save sends one transient token, clears on every submit and rereads posture only on page load and Save. Tokens never enter the document, HTML, SSE or logs.

Hermes alive is fetched only while an SSE stream is open, never at startup or by a plain page/state request. The last dropped stream disables it and cancels outstanding polling work. Streams have independent two-second heartbeats and a 30-second lifetime; the visible browser renews and a watchdog retires a stale connection. Portal/chrome reads are coalesced at 15 seconds, the card/inventory at 30 seconds while viewed. One non-Hermes opening observation seeds frame zero; a successful portal change requests an immediate registry read.

HTTP surfaces are `/`, `/?tab=si`, `/?tab=manual`, `/manual` (redirect), `/manual/`, `/manual/<path>.md`, `/health`, `/state`, `/events`, `/static/<asset>` and `/api/portals/images/<name>.png`. Changes at `/portals/<slug>` and `/thyrsus/forge-token` require same-origin JSON intent. The Manual arrives only through Caduceus; non-Markdown paths refuse before upstream, relative document links stay inside the Manual, raw HTML is suppressed and Markdown images make no image request.

## Release pipeline and the pool-owned edge

`.woodpecker.yml` has the Arcadia shape: registry-pen, a locked house-image build, pool publication, and ci-outcome. The image is `git.home.arpa/homeserversltd/rust-house:house`; the pool checkout is pinned to `757050dcbf4b2ffc93e1a71c0df343198b156082`. Build evidence is staged as `source-sha`, `env-sha`, and `rustc-version` beside the `noesis` binary. The release flag must carry `source_sha`, `env_sha`, and `rustc_version`; only the pool's publisher may mint or publish it.

The pipeline calls the pool's existing `ci/pipeline-entry.sh noesis`. That pinned pool currently refuses Noesis, rather than accidentally publishing another member's binary. Before admission can yield a release, the pool owner must enroll Noesis in `stamp/members.py`, the allowlist and dispatch in `ci/pipeline-entry.sh`, add its own Noesis publisher/wrapper (following `ci/arcadia/`), and enroll the HomeSI face in `checks/face_routes.py`. A newer enrolled pool pin then needs a separately authorized Noesis update. No private publisher, copied flag minter, pool edit, or successful release is claimed here.

Birth installation and the Harmonia HomeSI member are sibling lanes. Running the scratch program proves this face, not a born HomeSI or the whole appliance triple.

## Runtime shape

Processes are stateless and share-nothing beyond one replaceable current projection and active SSE viewers. Backing services remain Caduceus's responsibility; Noesis has no persistent store or Transactional Outbox. Write amplification is zero for face reads. Logs are Canonical Log Lines for changes, never request/response bodies or access logs. Command–Query Separation keeps reads trace-free. Receipts go home. Bounded outbound slots, body limits, deadlines, and leases provide backpressure without a retained request queue.

The source pattern is Arcadia's living state and Maud molds (`src/bands/api_root.rs`, `src/bands/ui/mod.rs`), poke/pull SSE (`static/app.js`), and its thin pool pipeline. Noesis intentionally does not copy the adjacent host-management helpers or the unconditional Hermes startup poll.
