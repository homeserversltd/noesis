# noesis

The HomeSI face: one Rust website over Caduceus. Noesis neither reads appliance files, starts processes, operates services itself, nor writes configuration. Caduceus owns every appliance observation and change, including restarting a service it lists.

One collector replaces one typed current document. Maud renders the opening frame from that document, including explicit unavailable values rather than invented zeroes. A bounded SSE lease sends short state-change pokes; the browser pulls the current document and one pane-blind projector fills Maud's molds. No browser pane has its own poller or renderer.

## Run

Build with `cargo build --release --locked`, then run `target/release/noesis`.

Configuration is supplied through the environment, not an appliance file:

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOESIS_BIND` | `0.0.0.0:3015` | Website listener |
| `NOESIS_CADUCEUS_URL` | `http://127.0.0.1:3014` | Caduceus HTTP origin, without credentials or a path |
| `NOESIS_POLL_SECONDS` | `3` | Positive Hermes-alive observation cadence |

`NOESIS_BUILD_SHA` is an optional build-time setting. `/health` reports it as `source_sha` (or `null` if unset) without probing the host.

## Page and Caduceus doors

Noesis opens on Portals. Its two tabs are Portals and Admin; the strip is swallowed for a guest and appears in Admin Mode. Shared library, portal and chrome sheets and the theme catalog and switcher come from xenia-kit `style/` (0.17.3); Noesis renders theme CSS from that catalog and defaults to dark. `static/app.css` is Noesis’s own composition sheet. Portal images and Font Awesome assets are embedded in the release; no runtime image directory is read. The kit supplies the library cards, buttons and Admin composites on Axum 0.8/Maud 0.27.

| Surface | Caduceus HTTP door |
| --- | --- |
| Hermes alive | `GET /api/v1/hermes/alive` |
| Available indicator chips | `POST /api/v1/appliance/appliance-stats-sampler/read-the-latest-appliance-stats-sample-with-model-lanes-and-last-update-check`, `POST /api/v1/appliance/appliance-stats-sampler/list-the-appliance-stats-history-samples-by-tier-and-time-window` |
| Admin restart | `GET /api/v1/appliance/restartable`, `POST /api/v1/appliance/restartable-services/restart-one-listed-face-or-guest-service-by-its-restartable-name` |
| Portal registry | `GET /api/v1/portals`, `caduceus.portals.v2` |
| Add / remove | `PUT|DELETE /api/v1/portals/{slug}` |
| Forgejo | `GET /api/v1/thyrsus/forge`, `POST /api/v1/thyrsus/forge-token` |
| Hermes dashboard login | `GET|POST /api/v1/hermes/dashboard-login`, `caduceus.hermes.dashboard-login.v1` |
| Woodpecker agent | `GET /api/v1/woodpecker/agent`, `POST /api/v1/woodpecker/agent-token`, `caduceus.woodpecker.agent.v1`, `caduceus.woodpecker.agent-token.v1` |
| Secrets register / owner-named keys | `POST /api/v1/appliance/household-config/read-one-public-household-config-value-by-its-path`, `POST /api/v1/keyman/secret` |
| Wi-Fi radio | `POST /api/v1/network/networkmanager-wifi/read-the-wifi-radio-posture-present-and-enabled`, `POST /api/v1/network/networkmanager-wifi/set-the-wifi-radio-on`, `POST /api/v1/network/networkmanager-wifi/set-the-wifi-radio-off` |
| Namespace inventory | `POST /api/v1/appliance/caduceus-doors/read-the-door-route-list-of-the-active-profile` |
| Public schema seats | `POST /api/v1/appliance/caduceus-schema-registry/read-one-schema-seat-by-its-id` |

Each portal is one PortalEntry: `name`, `description`, `services`, `type`, `port`, `localURL`, `remoteURL`. Caduceus derives its path slug from the lowercased name with non-alphanumeric runs folded to `-`. Optional fields stay optional: a remote-only or unlinked entry is still shown. Noesis does not probe a portal destination or fabricate its health. Every called door/schema is declared in `src/bands/ui/face-surface.json`.

Enter Admin Mode reads the PIN switch: off enters immediately, on asks once and opens an attendance. Admin Mode exposes Add Portal and Remove, and the Admin tab. This is page-local presentation, not an authority grant. Exit, inactivity or refresh returns to regular mode; Caduceus alone authorizes changes. Pass-through routes preserve raw mutation bytes and additive fields. Receipts are not retained in the living document. Admin → System → Restart asks Caduceus to restart a listed service; Noesis starts nothing itself. After scheduling its own restart, the page waits for Noesis and reloads.

The Manual is this box's own self-hosted mkdocs, reached as one portal card like any other; noesis renders no manual page.

The Admin tab opens on System, with in-place Secrets, Updates, Memory and Wi-Fi sections. System shows tiles for CPU, RAM, root disk, temperature, box uptime when available, and GPU usage when present. Updates shows the interactable files and their Yes, Silence and Unsilence actions.

Secrets draws kit tiles from the `secrets` register in `/etc/appliance/config.json`, read through Caduceus. To add a built-in tile, add an entry for an existing door declared in both `secret_doors` and `wire_paths` in `src/bands/ui/face-surface.json`. All built-in forms send their write-only input to `POST /secret/{name}`; Noesis checks the registered door against the compiled face surface and forwards the value under the registered field. Forgejo and Woodpecker show their observed posture; the dashboard password has no posture. The old three endpoints remain for other callers.

The last tile puts any available name, an optional description and a value into the vault through `POST /keyman/secret`. Owner-named tiles refresh without reloading when this face writes or the page opens. If a register read fails, Noesis keeps the last good tiles and retries on the live observation cadence until it succeeds. A Put or Replace of the same owner name overwrites in place. Built-in names and keys held by the box cannot be overwritten this way. If there is no register, only the any-key tile appears. Fields clear on submission and Admin Mode exit. Only names, labels and descriptions are projected from register entries; values never enter the document, HTML, SSE or logs.

Updates draws each interactable file as a kit update card. Memory shows GPU slots and total use as kit usage bars above the model shelf. It reads Caduceus local-ai card, library and memory plus the local_ai config; only an owner's explicit press sends a slot or edition PUT. A box without a GPU still shows its shelf but cannot slot or eject models. Memory Max is offered only on supported cards.

Wi-Fi appears last in the Admin sections only when Caduceus reports a radio present. Its section offers only the radio switch; opening or leaving it never changes the radio. An explicit toggle sends the requested state and reads it again.

Hermes alive is fetched only while an SSE stream is open, never at startup or by a plain page/state request. The last dropped stream disables it and cancels outstanding polling work. Streams have independent two-second heartbeats and a 30-second lifetime; the visible browser renews and a watchdog retires a stale connection. Portal/chrome reads are coalesced at 15 seconds while viewed. One non-Hermes opening observation seeds frame zero; a successful portal change requests an immediate registry read.

HTTP surfaces are `/`, `/stage`, `/health`, `/admin/entry`, `/state`, `/events`, `/static/<asset>` and `/api/portals/images/<name>.png`. Changes at `/portals/<slug>`, `/secret/{name}`, `/keyman/secret`, `/thyrsus/forge-token`, `/hermes/dashboard-login`, `/woodpecker/agent-token`, `/interactables/<id>/<action>`, `/notifications/<id>/accept|dismiss|hide|unhide`, `/api/v1/attendance/open` and `/api/v1/storage/vault/unlock` require same-origin JSON intent. `/interactables` reads the updates list.

## Runtime shape

Processes are stateless and share-nothing beyond one replaceable current projection and active SSE viewers. Backing services remain Caduceus's responsibility; Noesis has no persistent store or Transactional Outbox. Write amplification is zero for face reads. Logs are Canonical Log Lines for changes, never request/response bodies or access logs. Command–Query Separation keeps reads trace-free. Receipts go home. Bounded outbound slots, body limits, deadlines, and leases provide backpressure without a retained request queue.

Maud renders the opening frame from the current projection (`src/bands/routes.rs`, `src/bands/ui/mod.rs`). The browser fetches fresh state when notified over SSE (`static/app.js`).
