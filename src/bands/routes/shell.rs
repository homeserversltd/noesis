use crate::{caduceus, ui, living::Machine};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::sse::Event,
    response::{IntoResponse, Response},
    response::Sse,
    Json,
};
use std::{convert::Infallible, sync::Arc, time::Duration};
use serde_json::{json, Value};
use super::gate::{stage, stage_unavailable};

pub(super) fn page(markup: maud::Markup, status: StatusCode) -> Response {
    (status, [
        (header::CONTENT_TYPE, "text/html; charset=utf-8"),
        (header::CACHE_CONTROL, "no-store"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ], markup.into_string()).into_response()
}

pub(super) async fn index(State(machine): State<Arc<Machine>>) -> Response {
    match stage(&machine).await {
        Ok(true) => return page(ui::vault_document(), StatusCode::OK),
        Err(_) => return stage_unavailable(),
        Ok(false) => (),
    }
    machine.refresh_forge();
    machine.refresh_notifications();
    machine.refresh_woodpecker();
    let _ = tokio::join!(machine.refresh_internet(), machine.refresh_secrets());
    page(ui::document(&machine.snapshot(), false), StatusCode::OK)
}

pub(super) async fn asset(Path(path): Path<String>, headers: HeaderMap) -> Response {
    match ui::asset(&path) {
        Some((mime, bytes)) => embedded_asset(mime, bytes, &headers),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

pub(super) async fn portal_image(Path(filename): Path<String>, headers: HeaderMap) -> Response {
    let (mime, bytes) = ui::portal_image(&filename);
    embedded_asset(mime, bytes, &headers)
}

pub(super) fn embedded_asset(mime: &'static str, bytes: &'static [u8], headers: &HeaderMap) -> Response {
    use axum::http::HeaderValue;
    use std::{
        collections::HashMap,
        sync::{LazyLock, Mutex},
    };

    type ETags = Mutex<HashMap<(usize, usize), HeaderValue>>;
    static ETAGS: LazyLock<ETags> = LazyLock::new(Default::default);
    // Key by the selected immutable embedded slice, not by the requested name.
    // Misses share the default slice's entry; the cache cannot grow with URLs.
    let etag = ETAGS
        .lock()
        .expect("embedded ETag cache")
        .entry((bytes.as_ptr() as usize, bytes.len()))
        .or_insert_with(|| {
            // FNV-1a-128 (RFC 9923); compute only on the first use of these bytes.
            const OFFSET: u128 = 0x6c62_272e_07bb_0142_62b8_2175_6295_c58d;
            const PRIME: u128 = 0x0000_0000_0100_0000_0000_0000_0000_013b;
            let hash = bytes.iter().fold(OFFSET, |hash, &byte| {
                (hash ^ u128::from(byte)).wrapping_mul(PRIME)
            });
            HeaderValue::from_str(&format!("\"{hash:032x}\"")).expect("quoted hex ETag")
        })
        .clone();
    let not_modified = headers
        .get_all(header::IF_NONE_MATCH)
        .iter()
        .any(|value| {
            let field = value.as_bytes().trim_ascii();
            // A wildcard matches any selected representation; list separators are outside quotes.
            let mut quoted = false;
            field == b"*"
                || field
                    .split(|&byte| {
                        if byte == b'"' {
                            quoted = !quoted;
                        }
                        byte == b',' && !quoted
                    })
                    .any(|entry| {
                        let tag = entry.trim_ascii();
                        // If-None-Match compares tags without their weakness marker.
                        tag.strip_prefix(b"W/").unwrap_or(tag) == etag.as_bytes()
                    })
        });
    let cache_headers = [
        (header::ETAG, etag),
        (header::CACHE_CONTROL, HeaderValue::from_static("no-cache")),
        (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")),
    ];
    if not_modified {
        (StatusCode::NOT_MODIFIED, cache_headers).into_response()
    } else {
        (cache_headers, [(header::CONTENT_TYPE, mime)], bytes).into_response()
    }
}

pub(super) async fn health() -> Json<serde_json::Value> {
    Json(json!({"ok":true,"service":"noesis","version":env!("CARGO_PKG_VERSION"),
        "source_sha":option_env!("NOESIS_BUILD_SHA")}))
}

pub(super) async fn state(State(machine): State<Arc<Machine>>, uri: axum::http::Uri) -> Response {
    if uri.query() == Some("backups=1") { machine.refresh_notifications(); }
    let snapshot = machine.snapshot();
    let mut value = serde_json::to_value(snapshot.as_ref()).expect("serializable state");
    if uri.query() == Some("backups=1") {
        // The notification projection intentionally falls back to an empty bell on
        // read failure. Do not turn that fallback into evidence of no pair ask.
        let observed = tokio::time::timeout(Duration::from_secs(1),
            machine.client.post_read(caduceus::NOTIFICATIONS, Some(json!({})))).await;
        let reliable = observed.ok().and_then(Result::ok).is_some_and(|raw| {
            if !caduceus::reply_schema_matches(&raw, caduceus::NOTIFICATIONS) { return false; }
            let Some(rows) = raw.get("notifications").and_then(Value::as_array) else { return false; };
            let mut raw_ids = Vec::new();
            for row in rows.iter().filter(|r| r.pointer("/act/verb").and_then(Value::as_str) == Some("pair-yes")) {
                let Some(id) = row.get("id").and_then(Value::as_str).filter(|id| !id.is_empty()) else { return false; };
                raw_ids.push(id.to_owned());
            }
            let mut projected_ids: Vec<String> = snapshot.notifications.rows.iter().chain(&snapshot.notifications.hidden_rows)
                .filter(|row| row.act_verb == "pair-yes" && row.has_act).map(|row| row.id.clone()).collect();
            raw_ids.sort(); projected_ids.sort(); raw_ids == projected_ids
        });
        value["notifications"]["pair_observed"] = json!(reliable);
    }
    ([(header::CACHE_CONTROL, "no-store")], Json(value)).into_response()
}

pub(super) async fn events(State(machine): State<Arc<Machine>>) -> Response {
    let headers = [("cache-control", "no-store"), ("x-accel-buffering", "no")];
    let Some(viewer) = machine.viewer() else {
        return (StatusCode::SERVICE_UNAVAILABLE, headers, Json(json!({"ok":false,"signal":"noesis-viewers-busy"}))).into_response();
    };
    let mut changes = machine.current.subscribe();
    let stream = async_stream::stream! {
        let _viewer = viewer;
        const LEASE: Duration = Duration::from_secs(300);
        const HEARTBEAT: Duration = Duration::from_secs(15);
        let now = tokio::time::Instant::now();
        let deadline = tokio::time::sleep_until(now + LEASE);
        tokio::pin!(deadline);
        let mut beat = tokio::time::interval_at(now + HEARTBEAT, HEARTBEAT);
        beat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        yield Ok::<_, Infallible>(Event::default().event("lease").json_data(json!({"expires_in": LEASE.as_secs()})).expect("serializable lease"));
        yield Ok(Event::default().event("state.changed").data("{}"));
        loop {
            tokio::select! {
                _ = &mut deadline => { yield Ok(Event::default().event("expired").data("{}")); break; }
                changed = changes.changed() => {
                    if changed.is_err() { break; }
                    yield Ok(Event::default().event("state.changed").data("{}"));
                }
                _ = beat.tick() => { yield Ok(Event::default().event("heartbeat").data("{}")); }
            }
        }
    };
    (headers, Sse::new(stream)).into_response()
}
