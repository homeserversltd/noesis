![Noesis — The Quiet Rust Face for Your Home Superintelligence](assets/hero.png)

# Noesis

**The quiet Rust front end for your Home Superintelligence.**

Noesis is the web face for [HOMESERVER LLC](https://arpaservers.com) **HomeSI**. It opens straight on your local portals and live hardware/model meters, keeps your secrets, updates, and Wi-Fi one PIN away, and never touches appliance files or starts processes directly — every system action flows cleanly through [Caduceus](https://github.com/homeserversltd/caduceus).

---

## Live interface

![Noesis Live Interface on HomeSI](assets/ui-screenshot.png)

---

## How it works

![How Noesis Drives HomeSI — Project, Serve, Attend, Delegate](assets/how-it-works.png)

- **Project:** One collector maintains a single typed live document from Caduceus — explicit unavailable states, never invented zeroes.
- **Serve:** Axum + Maud server-render the opening frame cleanly; a bounded SSE lease sends short pokes so the browser pulls fresh state with zero per-pane polling.
- **Attend:** Enter Admin Mode with a single PIN to manage portals, secrets, updates, memory, Wi-Fi, and listed service restarts.
- **Delegate:** Noesis holds no persistent database and writes no config files. Every change goes to Caduceus with same-origin JSON intent.

---

## Run locally

Build with `cargo build --release --locked`, then run `target/release/noesis`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOESIS_BIND` | `0.0.0.0:3015` | Website listener |
| `NOESIS_CADUCEUS_URL` | `http://127.0.0.1:3014` | Caduceus HTTP origin |
| `NOESIS_POLL_SECONDS` | `3` | Positive Hermes-alive cadence |
| `NOESIS_BUILD_SHA` | *(optional)* | Reported by `/health` as `source_sha` |

---

## Part of the Sovereign 3

Noesis is one piece of the [HOMESERVER LLC](https://arpaservers.com) Sovereign 3 appliance stack:

- **[Harmonia](https://github.com/homeserversltd/harmonia)** — Self-healing transactional Rust update engine
- **[Coronatio](https://github.com/homeserversltd/coronatio)** — Rust web crown for HomeServer
- **[Caduceus](https://github.com/homeserversltd/caduceus)** — Single-door Rust control plane and CLI/HTTP API
- **[Rebis](https://github.com/homeserversltd/rebis)** — Zero-dependency Rust fail-closed network posture engine
- **[Keyman](https://github.com/homeserversltd/keyman)** — Zeroizing encrypted credential vault and offline Ed25519 signing

## License

Licensed under the **Business Source License 1.1**, automatically converting to **GNU Affero General Public License v3.0 (AGPL v3.0)** three years after each version's release. See [license](license). For commercial licensing or upfitter inquiries, contact `owner@arpaservers.com`.
