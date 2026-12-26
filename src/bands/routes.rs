use crate::{caduceus, living::Machine, ui};
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, MatchedPath, Path, Query, State, Request},
    http::{header, HeaderMap, Method, StatusCode},
    response::{sse::Event, IntoResponse, Response, Sse},
    routing::{get, post, put}, middleware::{self, Next}, Json, Router,
};
use serde_json::{json, Value};
use std::{collections::BTreeMap, convert::Infallible, sync::Arc, time::Duration};
use xenia_kit::Render;

pub fn router(machine: Arc<Machine>) -> Router {
    Router::new().route("/", get(index)).route("/health", get(health))
        .route("/stage", get(index))
        .route("/api/themes", get(|| async { ([(header::CONTENT_TYPE, "application/json")], xenia_kit::style::THEME_CATALOG) }))
        .route("/favicon.ico", get(|| async {
            ([(header::CONTENT_TYPE, "image/x-icon"), (header::CACHE_CONTROL, "no-cache")], xenia_kit::style::NOESIS_FAVICON_ICO)
        }))
        .route("/api/backups/drive-card", get(backup_drive_card))
        .route("/api/backups/drive-verify", get(backup_drive_verify))
        .route("/backups/drive/unlock", post(backup_drive_unlock))
        .route("/backups/drive/eject", post(backup_drive_eject))
        .route("/api/v1/storage/disk/census", get(drive_census))
        .route("/api/v1/storage/drive/add", post(drive_add))
        .route("/api/v1/storage/drive/remove", post(drive_remove))
        .route("/api/v1/storage/disk/health", post(drive_health))
        .route("/api/v1/storage/disk/wipe", post(drive_wipe))
        .route("/api/v1/storage/backup/drive/format", post(drive_format))
        .route("/api/v1/storage/backup/drive/sync", post(drive_sync))
        .route("/api/v1/storage/vault/skeleton/verify", post(drive_skeleton_verify))
        .route("/api/v1/storage/backup/drive/unlock", post(drive_unlock))
        .route("/api/v1/storage/backup/drive/eject", post(drive_eject))
        .route("/api/backups/local-folders", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BACKUP_LOCAL_FOLDERS, &headers, body).await
        }))
        .route("/api/backups/box-sync/folders", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BOX_SYNC_FOLDERS, &headers, body).await
        }))
        .route("/api/backups/box-sync/push", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BOX_SYNC_PUSH, &headers, body).await
        }))
        .route("/api/backups/box-sync/link", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BACKUP_BOX_SYNC_LINK, &headers, body).await
        }))
        .route("/api/backups/box-sync/last-copy", get(backup_last_copy))
        .route("/static/backups.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], include_str!("ui/backups.js"))
        }))
        .route("/static/drives.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], ui::DRIVES_JS)
        }))
        .route("/api/v1/storage/vault/unlock", post(vault_unlock))
        .route("/static/vault.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], include_str!("ui/vault.js"))
        }))
        .route("/state", get(state)).route("/events", get(events))
        .route("/indicator-panels", get(indicator_panels))
        .route("/power/history", get(power_history))
        .route("/indicator-panels/speed-test", post(speed_test))
        .route("/power/calibration", post(power_calibration))
        .route("/power/calibration/reset", post(power_calibration_reset))
        .route("/admin/entry", get(admin_entry))
        .route("/restart", get(restartable))
        .route("/restart/{name}", post(restart_listed))
        .route("/power/reboot", post(power_reboot))
        .route("/power/shutdown", post(power_shutdown))
        .route("/portals", post(portal_add))
        .route("/explain/portal-kind", get(portal_kind_explain))
        .route("/explain/hermes-matrix", get(hermes_matrix_explain))
        .route("/explain/nap-guide", get(nap_guide))
        .route("/portals/{slug}", axum::routing::delete(portal_delete))
        .route("/interactables", get(interactables))
        .route("/update/status", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_STATUS).await
        }))
        .route("/api/update/mode-guide", get(update_mode_guide))
        .route("/update/history", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_HISTORY).await
        }))
        .route("/update/modules", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_MODULES).await
        }))
        .route("/update/modules/{id}", post(update_module_set))
        .route("/update/headline", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_HEADLINE).await
        }))
        .route("/attendance/limit", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::ATTENDANCE_LIMIT).await
        }))
        .route("/update/service", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_SERVICE_STATUS).await
        }))
        .route("/update/posture", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_POSTURE).await
        }))
        .route("/update/now", post(update_now))
        .route("/update/check", post(update_check))
        .route("/update/service/toggle", post(update_service_toggle))
        .route("/update/module-mode", post(update_module_mode))
        .route("/update/schedule", post(update_schedule))
        .route("/memory/{kind}", get(|State(machine): State<Arc<Machine>>, Path(kind): Path<String>| async move {
            memory_read(&machine, &kind).await
        }))
        // Literal paths take precedence over /memory/{kind}.
        .route("/memory/hermes-local-brain", get(memory_hermes_local_brain_read).post(memory_hermes_local_brain_set))
        .route("/memory/hermes-kanban-manager", get(memory_hermes_kanban_manager_read).post(memory_hermes_kanban_manager_set))
        .route("/memory/nap", post(memory_nap).get(|State(machine): State<Arc<Machine>>| async move {
            memory_read(&machine, "nap").await
        }).put(memory_nap_toggle))
        .route("/memory/slot/{slot}", put(memory_slot))
        .route("/memory/edition", put(memory_edition))
        .route("/wifi/radio", get(wifi_read).post(wifi_write))
        .route("/wifi/status", get(wifi_status))
        .route("/wifi/scan", post(wifi_scan))
        .route("/wifi/saved", get(wifi_saved))
        .route("/wifi/connect", post(wifi_connect))
        .route("/wifi/disconnect", post(wifi_disconnect))
        .route("/wifi/forget", post(wifi_forget))
        .route("/bluetooth/radio", get(bluetooth_read).post(bluetooth_write))
        .route("/git-identity", get(git_identity_read).post(git_identity_write))
        .route("/hermes-matrix", get(hermes_matrix_read).post(hermes_matrix_connect))
        .route("/admin-password", post(admin_password_write))
        .route("/pin/required", post(pin_required_write))
        .route("/api/v1/attendance/open", post(attendance_open))
        .route("/interactables/{id}/{action}", post(interactable_action))
        .route("/thyrsus/forge-token", post(forge_token))
        .route("/woodpecker/agent-token", post(woodpecker_agent_token))
        .route("/secret/{name}", post(builtin_secret))
        .route("/secrets/body", get(your_keys_body))
        .route("/secrets/vault-auto-unlock", post(vault_auto_unlock))
        .route("/keyman/secret", post(named_secret))
        .route("/keyman/secret/delete", post(delete_named_secret))
        .route("/notifications/{id}/accept", post(crate::notifications::accept))
        .route("/notifications/{id}/hide", post(crate::notifications::hide))
        .route("/notifications/{id}/unhide", post(crate::notifications::unhide))
        .route("/notifications/{id}/update-now", post(crate::notifications::update_now))
        .route("/notifications/{id}/pair-yes", post(crate::notifications::pair_yes))
        .route("/exousia/verify", post(crate::notifications::verify))
        .route("/api/portals/images/{*filename}", get(portal_image))
        .route("/static/{*asset}", get(asset))
        .route("/static/app.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], ui::APP_JS)
        }))
        .route("/static/app.css", get(|| async {
            ([(header::CONTENT_TYPE, "text/css; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], include_str!("../../static/app.css"))
        }))
        .route("/static/restart.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], include_str!("ui/restart.js"))
        }))
        .route("/static/git-identity.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], include_str!("ui/git-identity.js"))
        }))
        .route("/static/hermes-matrix.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], include_str!("ui/hermes-matrix.js"))
        }))
        .layer(middleware::from_fn_with_state(machine.clone(), stage_guard))
        .layer(DefaultBodyLimit::max(16 * 1024)).with_state(machine)
}

async fn stage(machine: &Machine) -> Result<bool, String> {
    if let Ok(gate) = machine.client.post_read(caduceus::GATE_STATUS, None).await {
        if gate.get("ok").and_then(Value::as_bool) == Some(true) {
            if let Some(value) = gate.pointer("/vault/unlock_required").and_then(Value::as_bool) {
                return Ok(value);
            }
        }
    }
    Err("caduceus-gate-unavailable".to_owned())
}

async fn admin_entry(State(machine): State<Arc<Machine>>) -> Response {
    let pin_required = machine.client.post_read(caduceus::GATE_STATUS, None).await.ok()
        .filter(|gate| gate.get("ok").and_then(Value::as_bool) == Some(true))
        .and_then(|gate| gate.get("pin").and_then(|pin| {
            if pin.get("readable").and_then(Value::as_bool) != Some(true) { return None; }
            pin.get("pin_required").and_then(Value::as_bool)
        }));
    match pin_required {
        Some(value) => ([(header::CACHE_CONTROL, "no-store")], Json(json!({"pin_required":value}))).into_response(),
        None => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false}))).into_response(),
    }
}

async fn stage_guard(State(machine): State<Arc<Machine>>, request: Request, next: Next) -> Response {
    let path = request.uri().path();
    if path.starts_with("/static/") || (request.method() == Method::GET
        && (matches!(path, "/" | "/stage" | "/health" | "/api/themes" | "/favicon.ico")
            || path.starts_with("/api/portals/images/") || path.starts_with("/explain/")))
        || (request.method() == Method::POST && path == caduceus::VAULT_UNLOCK) {
        return next.run(request).await;
    }
    // These handlers validate locally before any vault stage check.
    if request.method() == Method::POST && matches!(path, "/update/module-mode" | "/update/schedule" | "/keyman/secret/delete" | "/admin-password" | "/hermes-matrix") {
        return next.run(request).await;
    }
    let route = request.extensions().get::<MatchedPath>().map(MatchedPath::as_str);
    if request.method() == Method::POST && matches!(route, Some("/notifications/{id}/hide" | "/notifications/{id}/unhide")) {
        if let Some(response) = crate::notifications::visibility_refusal(request.headers()) { return response; }
    }
    let power_route = matches!(route, Some("/power/reboot" | "/power/shutdown"));
    // Refuse an unmarked restart or power action before reading the vault gate upstream.
    if (power_route || route == Some("/restart/{name}")) && request.method() == Method::POST && !mutation_allowed(request.headers()) {
        return action_receipt(StatusCode::FORBIDDEN, Some("noesis-same-origin-action-required"));
    }
    let restart_route = matches!(route, Some("/restart" | "/restart/{name}"));
    match stage(&machine).await {
        Ok(true) if restart_route || power_route => action_receipt(StatusCode::LOCKED, Some("face-stage-vault")),
        Ok(true) if route == Some("/hermes-matrix") => hermes_matrix_refusal(StatusCode::LOCKED, "face-stage-vault"),
        Ok(true) => vault_stage_locked(),
        Ok(false) => next.run(request).await,
        Err(_) => stage_unavailable(),
    }
}
fn vault_stage_locked() -> Response {
    (StatusCode::LOCKED, [(header::CACHE_CONTROL, "no-store")], Json(json!({"code":"face-stage-vault"}))).into_response()
}
fn stage_unavailable() -> Response {
    refusal(StatusCode::SERVICE_UNAVAILABLE, "face-stage-unavailable")
}
fn vault_stage_refusal(stage: Result<bool, String>) -> Option<Response> {
    match stage {
        Ok(false) => None,
        Ok(true) => Some(vault_stage_locked()),
        Err(_) => Some(stage_unavailable()),
    }
}

async fn vault_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    #[derive(serde::Deserialize)]
    struct Input { password: Option<caduceus::Secret> }
    let input = caduceus::Secret::from_json_object::<Input>(&body);
    drop(body);
    let Some(input) = input else {
        return refusal(StatusCode::BAD_REQUEST, "vault-request-invalid");
    };
    let Some(password) = input.password.as_ref().map(caduceus::Secret::as_str).filter(|s| !s.is_empty()) else {
        return refusal(StatusCode::BAD_REQUEST, "vault-password-required");
    };
    let payload = caduceus::Secret::json(&BTreeMap::from([("password", password)]), 6 * password.len() + 32);
    let started = std::time::Instant::now();
    let result = machine.client.post_secret(caduceus::VAULT_UNLOCK_NAMED, payload, &HeaderMap::new()).await;
    let (status, response) = match result {
        Ok(reply) => match serde_json::from_slice::<serde_json::Value>(&reply.bytes) {
            Ok(value) => {
                let success = reply.status.is_success() && value.get("success").and_then(|v| v.as_bool()) == Some(true);
                let safe = |key: &str| value.get(key).and_then(|v| v.as_str()).filter(|text| !text.contains(password)).unwrap_or("");
                (reply.status, json!({"success":success,"message":safe("message"),"firstMissingSignal":safe("firstMissingSignal"),"warning":safe("warning")}))
            }
            Err(_) => (StatusCode::BAD_GATEWAY, json!({"success":false,"message":"Vault response unavailable."})),
        },
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, json!({"success":false,"message":"Caduceus is unavailable."})),
    };
    let accepted = response.get("success").and_then(|v| v.as_bool()) == Some(true);
    eprintln!("noesis who=owner verb=POST target=vault/unlock outcome={} http_status={} duration_ms={} signal={}",
        if accepted { "accepted" } else { "refused" }, status.as_u16(), started.elapsed().as_millis(),
        if accepted { "none" } else { "vault-unlock-refused" });
    (status, [(header::CACHE_CONTROL, "no-store")], Json(response)).into_response()
}

fn page(markup: maud::Markup, status: StatusCode) -> Response {
    (status, [
        (header::CONTENT_TYPE, "text/html; charset=utf-8"),
        (header::CACHE_CONTROL, "no-store"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ], markup.into_string()).into_response()
}
async fn index(State(machine): State<Arc<Machine>>) -> Response {
    match stage(&machine).await {
        Ok(true) => return page(ui::vault_document(), StatusCode::OK),
        Err(_) => return stage_unavailable(),
        Ok(false) => (),
    }
    machine.refresh_forge();
    machine.refresh_notifications();
    machine.refresh_woodpecker();
    let _ = machine.refresh_internet().await;
    let _ = machine.refresh_secrets().await;
    page(ui::document(&machine.snapshot(), false), StatusCode::OK)
}
async fn asset(Path(path): Path<String>) -> Response {
    match ui::asset(&path) {
        Some((mime, bytes)) => ([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "no-cache"), (header::X_CONTENT_TYPE_OPTIONS, "nosniff")], bytes).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}
async fn portal_image(Path(filename): Path<String>, headers: HeaderMap) -> Response {
    use axum::http::HeaderValue;
    use std::{
        collections::HashMap,
        sync::{LazyLock, Mutex},
    };

    let (mime, bytes) = ui::portal_image(&filename);
    type ETags = Mutex<HashMap<(usize, usize), HeaderValue>>;
    static ETAGS: LazyLock<ETags> = LazyLock::new(Default::default);
    // Key by the selected immutable embedded slice, not by the requested name.
    // Misses share the default slice's entry; the cache cannot grow with URLs.
    let etag = ETAGS
        .lock()
        .expect("portal ETag cache")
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
            // A wildcard matches any selected image; list separators are outside quotes.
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
async fn health() -> Json<serde_json::Value> {
    Json(json!({"ok":true,"service":"noesis","version":env!("CARGO_PKG_VERSION"),
        "source_sha":option_env!("NOESIS_BUILD_SHA")}))
}

fn action_result(reply: Result<caduceus::Reply, String>, invalid: &str) -> Result<Value, (StatusCode, String)> {
    let reply = reply.map_err(|signal| (StatusCode::SERVICE_UNAVAILABLE, signal))?;
    let refusal_status = if reply.status.is_client_error() || reply.status.is_server_error() {
        reply.status
    } else {
        StatusCode::BAD_GATEWAY
    };
    let value = reply.json().map_err(|signal| (refusal_status, signal))?;
    if value.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err((refusal_status, caduceus::signal(&value, invalid)));
    }
    Ok(value)
}

fn action_receipt(status: StatusCode, signal: Option<&str>) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
        "ok": signal.is_none(), "firstMissingSignal": signal,
    }))).into_response()
}

async fn restartable(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    let reply = machine.client.request(Method::GET, caduceus::RESTARTABLE, None, &headers).await;
    match action_result(reply, "caduceus-restart-reply-invalid") {
        Ok(mut value) if value["restartable"].is_array() => (
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({"ok": true, "restartable": value["restartable"].take()})),
        ).into_response(),
        Ok(_) => action_receipt(StatusCode::BAD_GATEWAY, Some("caduceus-restartable-reply-invalid")),
        Err((status, signal)) => action_receipt(status, Some(&signal)),
    }
}

async fn restart_listed(State(machine): State<Arc<Machine>>, Path(name): Path<String>, headers: HeaderMap) -> Response {
    let started = std::time::Instant::now();
    // The name travels as JSON to the fixed door, never as a unit or command.
    let payload = json!({"name": name}).to_string().into_bytes();
    let reply = machine.client.request(Method::POST, caduceus::RESTART_ONE_LISTED, Some(payload), &headers).await;
    let (status, signal) = match action_result(reply, "caduceus-restart-reply-invalid") {
        Ok(_) => (StatusCode::OK, None),
        Err((status, signal)) => (status, Some(signal)),
    };
    eprintln!("noesis who=owner verb=POST target=appliance/restartable-services/restart-one-listed-face-or-guest-service-by-its-restartable-name outcome={} duration_ms={}",
        status.as_u16(), started.elapsed().as_millis());
    action_receipt(status, signal.as_deref())
}

async fn power_reboot(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    host_power(&machine, caduceus::POWER_REBOOT, &headers).await
}

async fn power_shutdown(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    host_power(&machine, caduceus::POWER_POWEROFF, &headers).await
}

async fn host_power(machine: &Machine, path: &'static str, headers: &HeaderMap) -> Response {
    if !mutation_allowed(headers) {
        return action_receipt(StatusCode::FORBIDDEN, Some("noesis-same-origin-action-required"));
    }
    let started = std::time::Instant::now();
    // Caduceus owns attendance and the deed. Noesis supplies only the fixed JSON ask.
    let reply = machine.client.request(Method::POST, path, Some(b"{}".to_vec()), headers).await;
    let (status, signal) = match action_result(reply, "caduceus-power-reply-invalid") {
        Ok(_) => (StatusCode::OK, None),
        Err((status, signal)) => (status, Some(signal)),
    };
    eprintln!("noesis who=owner verb=POST target={} outcome={} http_status={} duration_ms={}",
        path, if signal.is_none() { "accepted" } else { "refused" }, status.as_u16(), started.elapsed().as_millis());
    action_receipt(status, signal.as_deref())
}

async fn speed_test(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let reply = match machine.client.request(
        Method::POST, caduceus::BANDWIDTH_MEASURE, Some(b"{}".to_vec()), &headers,
    ).await {
        Ok(reply) => reply,
        Err(_) => return (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({"message":"Speed test could not run. Please try again."})),
        ).into_response(),
    };
    if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
        return refusal(reply.status, "noesis-admin-attendance-required");
    }
    let result = reply.json().ok().and_then(|value| {
        if value.get("ok").and_then(|v| v.as_bool()) != Some(true) { return None; }
        let number = |key: &str| value.get(key).and_then(|v| v.as_f64()).filter(|n| n.is_finite());
        Some(json!({
            "download": number("download")?,
            "upload": number("upload")?,
            "latency": number("latency")?,
        }))
    });
    match result {
        Some(value) => (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(value)).into_response(),
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({"message":"Speed test could not run. Please try again."})),
        ).into_response(),
    }
}

async fn indicator_panels(State(machine): State<Arc<Machine>>, Query(query): Query<BTreeMap<String, String>>) -> Response {
    if query.get("kind").is_some_and(|kind| kind == "internet") {
        return match machine.refresh_internet().await {
            Ok(internet) => (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(json!({"internet": internet}))).into_response(),
            Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Unavailable. Please try again."}))).into_response(),
        };
    }
    let result = async {
        let sample = machine.client.post_read(caduceus::STATS, None).await?;
        let internet = sample.get("internet").filter(|v| v.is_object()).ok_or("internet unavailable")?;
        let services = sample.get("services").filter(|v| v.is_object()).ok_or("services unavailable")?;
        let power = sample.get("power").filter(|v| v.is_object()).ok_or("power unavailable")?;
        let rows = services.get("rows").and_then(|v| v.as_array()).ok_or("services unavailable")?;
        let snapshot = machine.snapshot();
        let portal_description = |name: &str| {
            snapshot.portals.available.then(|| snapshot.portals.rows.iter()
                .find(|portal| portal.entry.name == name)
                .map(|portal| portal.entry.description.as_str())
                .filter(|description| !description.is_empty())).flatten()
        };
        let rows: Vec<_> = rows.iter().map(|row| {
            let name = row.get("name").and_then(|v| v.as_str()).ok_or("services unavailable")?;
            let status = row.get("status").and_then(|v| v.as_str()).ok_or("services unavailable")?;
            let mut projected = json!({"name": name, "status": status});
            if let Some(description) = portal_description(name) {
                projected["description"] = json!(description);
            }
            if let Some(port) = row.get("port").and_then(Value::as_u64)
                .and_then(|port| u16::try_from(port).ok()).filter(|&port| port != 0) {
                projected["port"] = json!(port);
            }
            for key in ["path", "slot", "model", "role"] {
                if let Some(text) = row.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    projected[key] = json!(text);
                }
            }
            if let Some(lan) = row.get("lan").and_then(Value::as_bool) {
                projected["lan"] = json!(lan);
            }
            Ok::<_, &str>(projected)
        }).collect::<Result<_, _>>()?;

        let word = |block: &serde_json::Value, key: &str| block.get(key).and_then(|v| v.as_str()).unwrap_or("Unavailable").to_owned();
        Ok::<_, String>(json!({
            "internet": {"status": word(internet, "status"), "signal": internet.get("firstMissingSignal").and_then(|v| v.as_str()).filter(|s| !s.is_empty() && *s != "none")},
            "services": {"rows": rows},
            "power": {"watts": power.get("calibratedWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "ts": power.get("ts").filter(|v| !v.is_null()).or_else(|| sample.get("ts")),
                "rawWatts": power.get("watts").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "cpuWatts": power.get("calibratedCpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "rawCpuWatts": power.get("cpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "gpuWatts": power.get("calibratedGpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "rawGpuWatts": power.get("gpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "gpuDevices": power.get("gpuDevices").filter(|v| v.is_array()).cloned().unwrap_or_else(|| json!([])),
                "gpuCalibration": power.get("gpuCalibration").filter(|v| v.is_object()).cloned(),
                "average5": power.pointer("/calibratedAverages/5s").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "average30": power.pointer("/calibratedAverages/30s").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "average60": power.pointer("/calibratedAverages/60s").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "factor": power.pointer("/calibration/factor").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "default": power.pointer("/calibration/default").and_then(Value::as_f64).filter(|v| v.is_finite()),
                "processor": power.pointer("/calibration/processor").and_then(Value::as_str),
                "known": power.pointer("/calibration/known").and_then(Value::as_bool),
                "overridden": power.pointer("/calibration/overridden").and_then(Value::as_bool),
                "minimum": power.pointer("/calibration/minimum"), "maximum": power.pointer("/calibration/maximum")},
            "tailscale": {"status": word(&sample["tailscale"], "status")},
            "openvpn": {"status": word(&sample["vpn"], "vpnStatus")}
        }))
    }.await;
    match result {
        Ok(value) => (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(value)).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Unavailable. Please try again."}))).into_response(),
    }
}

async fn power_history(State(machine): State<Arc<Machine>>) -> Response {
    let result = machine.client.post_read(caduceus::STATS_HISTORY, Some(json!({"tier":"raw", "limit":60}))).await;
    let samples = result.ok().and_then(|value| value.pointer("/tiers/raw").and_then(Value::as_array).cloned());
    let value = match samples {
        Some(samples) => json!({"ok":true, "samples":samples.iter().map(|sample| {
            let power = &sample["power"];
            json!({"ts":sample.get("ts"), "watts":power.get("watts"),
                "cpuWatts":power.get("cpuWatts"), "gpuWatts":power.get("gpuWatts")})
        }).collect::<Vec<_>>()}),
        None => json!({"ok":false, "samples":[]}),
    };
    ([(header::CACHE_CONTROL, "no-store")], Json(value)).into_response()
}

async fn state(State(machine): State<Arc<Machine>>, uri: axum::http::Uri) -> Response {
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
async fn events(State(machine): State<Arc<Machine>>) -> Response {
    let headers = [("cache-control", "no-store"), ("x-accel-buffering", "no")];
    let Some(viewer) = machine.viewer() else {
        return (StatusCode::SERVICE_UNAVAILABLE, headers, Json(json!({"ok":false,"signal":"noesis-viewers-busy"}))).into_response();
    };
    let mut changes = machine.current.subscribe();
    let stream = async_stream::stream! {
        let _viewer = viewer;
        let deadline = tokio::time::sleep(Duration::from_secs(30));
        tokio::pin!(deadline);
        let mut beat = tokio::time::interval(Duration::from_secs(2));
        yield Ok::<_, Infallible>(Event::default().event("lease").data("{\"expires_in\":30}"));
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

pub(crate) fn mutation_allowed(headers: &HeaderMap) -> bool {
    // The browser marks an intentional JSON action. Cross-site HTML forms cannot.
    headers.get("x-noesis-action").is_some_and(|value| value == "1")
        && headers.get("sec-fetch-site").is_none_or(|value| value == "same-origin")
        && headers.get(header::CONTENT_TYPE).is_some_and(|value| value.as_bytes().starts_with(b"application/json"))
}
fn refusal(status: StatusCode, signal: &str) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":signal}))).into_response()
}
async fn attendance_open(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let document = match headers.get("x-caduceus-document").and_then(|v| v.to_str().ok()).filter(|v| !v.is_empty() && v.len() <= 256) {
        Some(document) => document,
        None => return refusal(StatusCode::BAD_REQUEST, "noesis-document-required"),
    };
    #[derive(serde::Deserialize)]
    struct Input { pin: caduceus::Secret }
    let input = caduceus::Secret::from_json_object::<Input>(&body);
    drop(body);
    let Some(input) = input else {
        return refusal(StatusCode::BAD_REQUEST, "noesis-attendance-invalid");
    };
    let pin = input.pin.as_str();
    if pin.is_empty() || pin.len() > 512 { return refusal(StatusCode::BAD_REQUEST, "noesis-attendance-invalid"); }
    let payload = caduceus::Secret::json(&BTreeMap::from([
        ("pin", pin), ("documentId", document), ("documentIncarnation", document),
    ]), 6 * (pin.len() + 2 * document.len()) + 64);
    let started = std::time::Instant::now();
    let result = machine.client.post_secret(caduceus::EXOUSIA_OPEN, payload, &HeaderMap::new()).await;
    let (status, attendance) = match result {
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, None),
        Ok(reply) if reply.status == StatusCode::FORBIDDEN || reply.status == StatusCode::UNAUTHORIZED => (StatusCode::UNAUTHORIZED, None),
        Ok(reply) if !reply.status.is_success() => (StatusCode::BAD_GATEWAY, None),
        Ok(reply) => match serde_json::from_slice::<serde_json::Value>(&reply.bytes) {
            Ok(value) if value.get("ok").and_then(|v| v.as_bool()) == Some(false) => (StatusCode::UNAUTHORIZED, None),
            Ok(value) if value.get("ok").and_then(|v| v.as_bool()) == Some(true) => {
                let id = value.get("attendance").and_then(|v| v.as_str()).filter(|s| {
                    !s.is_empty() && *s != pin
                }).map(str::to_owned);
                (if id.is_some() { StatusCode::OK } else { StatusCode::BAD_GATEWAY }, id)
            }
            _ => (StatusCode::BAD_GATEWAY, None),
        },
    };
    eprintln!("noesis who=owner verb=POST target=attendance/open outcome={} duration_ms={}",
        if attendance.is_some() { "accepted" } else if status == StatusCode::UNAUTHORIZED { "refused" } else { "unavailable" }, started.elapsed().as_millis());
    match attendance {
        Some(id) => (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(json!({"attendance":id}))).into_response(),
        None if status == StatusCode::UNAUTHORIZED => refusal(status, "noesis-attendance-refused"),
        None => refusal(status, "noesis-attendance-unavailable"),
    }
}
async fn interactables(State(machine): State<Arc<Machine>>) -> Response {
    match machine.client.request(Method::POST, caduceus::INTERACTABLES_LIST, None, &HeaderMap::new()).await {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "updates-unavailable"),
    }
}
fn update_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":"updates-unavailable"}))).into_response(),
    }
}
async fn update_read(machine: &Machine, path: &str) -> Response {
    if path == caduceus::UPDATE_SERVICE_STATUS || path == caduceus::UPDATE_POSTURE {
        return update_reply(machine.client.request(Method::GET, path, None, &HeaderMap::new()).await);
    }
    let body = (path == caduceus::UPDATE_MODULES).then(|| json!({}));
    update_reply(machine.client.post_read_reply(path, body).await)
}
async fn update_post(machine: &Machine, path: &str, body: Option<Vec<u8>>, headers: &HeaderMap) -> Response {
    if !mutation_allowed(headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let started = std::time::Instant::now();
    let result = machine.client.request(Method::POST, path, body, headers).await;
    let outcome = result.as_ref().map(|reply| reply.status.as_str()).unwrap_or("unavailable");
    eprintln!("noesis who=owner verb=POST target={path} outcome={outcome} duration_ms={}", started.elapsed().as_millis());
    update_reply(result)
}
async fn update_now(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    update_post(&machine, caduceus::UPDATE_NOW, None, &headers).await
}
async fn update_check(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    update_post(&machine, caduceus::UPDATE_CHECK, None, &headers).await
}
async fn update_module_set(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let mut bytes = id.bytes();
    if id.len() > 64 || !bytes.next().is_some_and(|byte| byte.is_ascii_lowercase()) ||
        !bytes.all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'-')) {
        return refusal(StatusCode::BAD_REQUEST, "update-module-id-invalid");
    }
    let enabled = serde_json::from_slice::<serde_json::Map<String, Value>>(&body).ok()
        .filter(|input| input.len() == 1)
        .and_then(|input| input.get("enabled").and_then(Value::as_bool));
    let Some(enabled) = enabled else { return refusal(StatusCode::BAD_REQUEST, "update-module-enabled-invalid"); };
    let payload = json!({"id":id, "state":if enabled { "on" } else { "off" }});
    update_post(&machine, caduceus::UPDATE_MODULE_SET, Some(payload.to_string().into_bytes()), &headers).await
}
async fn update_service_toggle(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    update_post(&machine, caduceus::UPDATE_SERVICE_TOGGLE, Some(body.to_vec()), &headers).await
}
async fn update_module_mode(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let invalid = || refusal(StatusCode::BAD_REQUEST, "update-module-mode-invalid");
    let Ok(payload) = serde_json::from_slice::<serde_json::Map<String, Value>>(&body) else { return invalid(); };
    let read = payload.is_empty();
    if !read && !(payload.len() == 2
        && payload.get("module").and_then(Value::as_str).is_some_and(|module| !module.is_empty())
        && matches!(payload.get("mode").and_then(Value::as_str), Some("safe" | "developer"))) {
        return invalid();
    }
    if let Some(response) = vault_stage_refusal(stage(&machine).await) { return response; }
    if read {
        // This same door only observes the safe list when asked with {}.
        return update_reply(machine.client.request(Method::POST, caduceus::UPDATE_MODULE_MODE, Some(body.to_vec()), &headers).await);
    }
    update_post(&machine, caduceus::UPDATE_MODULE_MODE, Some(body.to_vec()), &headers).await
}
async fn update_schedule(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    #[derive(serde::Deserialize)]
    #[serde(untagged, deny_unknown_fields)]
    enum Input {
        Observe {},
        Set { calendar: String },
    }
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let invalid = || refusal(StatusCode::BAD_REQUEST, "update-schedule-invalid");
    // Struct variants may also deserialize from arrays; this door accepts objects only.
    if body.iter().find(|byte| !byte.is_ascii_whitespace()) != Some(&b'{') { return invalid(); }
    match serde_json::from_slice(&body) {
        Ok(Input::Observe {}) => return update_reply(machine.client.post_read_reply(caduceus::UPDATE_SCHEDULE, Some(json!({}))).await),
        Ok(Input::Set { calendar }) if !calendar.is_empty() => (),
        _ => return invalid(),
    }
    if let Some(response) = vault_stage_refusal(stage(&machine).await) { return response; }
    update_post(&machine, caduceus::UPDATE_SCHEDULE, Some(body.to_vec()), &headers).await
}
fn drive_action_allowed(headers: &HeaderMap) -> bool {
    mutation_allowed(headers)
        && headers.get("x-noesis-admin-mode").is_some_and(|value| value == "1")
}

async fn drive_census(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    drive_relay(&machine, caduceus::DISK_CENSUS, &headers, Some(b"{}".to_vec())).await
}

async fn drive_relay(machine: &Machine, path: &'static str, headers: &HeaderMap, body: Option<Vec<u8>>) -> Response {
    match machine.client.request(Method::POST, path, body, headers).await {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "drive-request-unavailable"),
    }
}

fn contains_passphrase(value: &Value) -> bool {
    match value {
        Value::Object(fields) => fields.iter().any(|(key, value)| key.to_ascii_lowercase().contains("passphrase") || contains_passphrase(value)),
        Value::Array(values) => values.iter().any(contains_passphrase),
        _ => false,
    }
}

async fn drive_plain_action(machine: &Machine, path: &'static str, headers: &HeaderMap, body: Bytes, wipe: bool) -> Response {
    if !drive_action_allowed(headers) { return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required"); }
    let mut input = if body.is_empty() { json!({}) } else {
        match serde_json::from_slice::<Value>(&body) {
            Ok(value) if value.is_object() => value,
            _ => return refusal(StatusCode::BAD_REQUEST, "drive-request-invalid"),
        }
    };
    if contains_passphrase(&input) { return refusal(StatusCode::BAD_REQUEST, "drive-request-invalid"); }
    if wipe { input.as_object_mut().expect("object checked").insert("dry-run".into(), Value::Bool(false)); }
    drive_relay(machine, path, headers, Some(input.to_string().into_bytes())).await
}

async fn drive_add(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DRIVE_ADD, &headers, body, false).await
}
async fn drive_remove(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DRIVE_REMOVE, &headers, body, false).await
}
async fn drive_health(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DISK_HEALTH, &headers, body, false).await
}
async fn drive_wipe(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DISK_WIPE, &headers, body, true).await
}
async fn drive_sync(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::BACKUP_DRIVE_SYNC, &headers, body, false).await
}
async fn drive_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    backup_drive_unlock(State(machine), headers, body).await
}
async fn drive_eject(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    backup_drive_eject(State(machine), headers, body).await
}

// Secret-bearing doors project only fixed words and boolean results, never upstream strings.
async fn drive_secret_action(machine: &Machine, path: &'static str, headers: &HeaderMap, body: Bytes) -> Response {
    if !drive_action_allowed(headers) { return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required"); }
    let payload = caduceus::Secret(body.to_vec());
    drop(body);
    let Ok(reply) = machine.client.post_secret(path, payload, headers).await else {
        return refusal(StatusCode::SERVICE_UNAVAILABLE, "drive-request-unavailable");
    };
    let bytes = caduceus::Secret(reply.bytes);
    let Ok(receipt) = serde_json::from_slice::<Value>(bytes.as_ref()) else {
        return refusal(StatusCode::BAD_GATEWAY, "drive-reply-invalid");
    };
    let ok = reply.status.is_success() && receipt.get("ok").and_then(Value::as_bool) == Some(true)
        && receipt.get("converged").and_then(Value::as_bool) != Some(false);
    let signal = match receipt.get("firstMissingSignal").and_then(Value::as_str) {
        Some("skeleton-key-mismatch") => "skeleton-key-mismatch",
        Some("exousia-pin-required") => "exousia-pin-required",
        Some("exousia-pin-wrong") => "exousia-pin-wrong",
        Some("caduceus-attendance-not-current") => "caduceus-attendance-not-current",
        _ if ok => "none",
        _ => "drive-request-refused",
    };
    let mut result = json!({"ok":ok, "firstMissingSignal":signal});
    for key in ["matched", "converged", "keyStored", "legit"] {
        if let Some(value) = receipt.get(key).and_then(Value::as_bool) { result[key] = Value::Bool(value); }
    }
    (reply.status, [(header::CACHE_CONTROL, "no-store")], Json(result)).into_response()
}
async fn drive_format(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_secret_action(&machine, caduceus::BACKUP_DRIVE_FORMAT, &headers, body).await
}
async fn drive_skeleton_verify(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_secret_action(&machine, caduceus::SKELETON_VERIFY, &headers, body).await
}

async fn backup_drive_card(State(machine): State<Arc<Machine>>) -> Response {
    backup_get(&machine, "/api/v1/storage/backup/drive/card", "backup-drive-unavailable").await
}
async fn backup_drive_verify(State(machine): State<Arc<Machine>>) -> Response {
    backup_get(&machine, caduceus::BACKUP_DRIVE_VERIFY, "backup-drive-unavailable").await
}
async fn backup_drive_eject(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    let respond = |status, ok, signal| (status, [(header::CACHE_CONTROL, "no-store")],
        Json(json!({"ok":ok, "firstMissingSignal":signal}))).into_response();
    if !mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return respond(StatusCode::FORBIDDEN, false, "noesis-admin-attendance-required");
    }
    let Ok(reply) = machine.client.request(Method::POST, caduceus::BACKUP_DRIVE_EJECT, Some(body.to_vec()), &headers).await else {
        return respond(StatusCode::SERVICE_UNAVAILABLE, false, "backup-drive-eject-unavailable");
    };
    let Ok(receipt) = serde_json::from_slice::<Value>(&reply.bytes) else {
        return respond(StatusCode::BAD_GATEWAY, false, "backup-drive-eject-unavailable");
    };
    let ok = reply.status.is_success() && receipt.get("ok").and_then(Value::as_bool) == Some(true)
        && receipt.get("converged").and_then(Value::as_bool) != Some(false);
    let signal = match receipt.get("firstMissingSignal").and_then(Value::as_str) {
        Some("none") if ok => "none",
        Some("backup-drive-absent") => "backup-drive-absent",
        Some("backup-drive-eject-busy") => "backup-drive-eject-busy",
        Some("backup-drive-mount-busy") => "backup-drive-mount-busy",
        Some("backup-drive-mapper-busy") => "backup-drive-mapper-busy",
        Some("backup-drive-eject-failed") => "backup-drive-eject-failed",
        Some("backup-drive-eject-unavailable") => "backup-drive-eject-unavailable",
        Some("backup-drive-request-invalid") => "backup-drive-request-invalid",
        Some("caduceus-administrative-pin-required") => "caduceus-administrative-pin-required",
        Some("caduceus-administrative-pin-invalid") => "caduceus-administrative-pin-invalid",
        Some("exousia-pin-required") => "exousia-pin-required",
        Some("caduceus-attendance-not-current") => "caduceus-attendance-not-current",
        _ if ok => "none",
        _ => "backup-drive-eject-unavailable",
    };
    respond(reply.status, ok, signal)
}
async fn backup_drive_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    let respond = |status, ok, signal| (status, [(header::CACHE_CONTROL, "no-store")],
        Json(json!({"ok":ok, "firstMissingSignal":signal}))).into_response();
    if !mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return respond(StatusCode::FORBIDDEN, false, "noesis-admin-attendance-required");
    }
    let payload = caduceus::Secret(body.to_vec());
    drop(body);
    let Ok(reply) = machine.client.post_secret(caduceus::BACKUP_DRIVE_UNLOCK, payload, &headers).await else {
        return respond(StatusCode::SERVICE_UNAVAILABLE, false, "backup-drive-unavailable");
    };
    #[derive(serde::Deserialize)]
    struct Receipt {
        ok: bool,
        converged: Option<bool>,
        #[serde(rename = "firstMissingSignal")]
        signal: Option<caduceus::Secret>,
    }
    // Never reflect untrusted upstream bytes: even a refusal could echo a secret.
    let bytes = caduceus::Secret(reply.bytes);
    let Ok(receipt) = serde_json::from_slice::<Receipt>(bytes.as_ref()) else {
        return respond(StatusCode::BAD_GATEWAY, false, "backup-drive-reply-invalid");
    };
    let ok = reply.status.is_success() && receipt.ok && receipt.converged != Some(false);
    let signal = match receipt.signal.as_ref().map(caduceus::Secret::as_ref) {
        Some(b"backup-drive-passphrase-required") => "backup-drive-passphrase-required",
        Some(b"backup-drive-passphrase-wrong") => "backup-drive-passphrase-wrong",
        Some(b"backup-drive-absent") => "backup-drive-absent",
        Some(b"backup-drive-choice-required") => "backup-drive-choice-required",
        Some(b"caduceus-administrative-pin-required") => "caduceus-administrative-pin-required",
        Some(b"caduceus-administrative-pin-invalid") => "caduceus-administrative-pin-invalid",
        Some(b"exousia-pin-required") => "exousia-pin-required",
        Some(b"caduceus-attendance-not-current") => "caduceus-attendance-not-current",
        _ if ok => "none",
        _ => "backup-drive-unlock-refused",
    };
    respond(reply.status, ok, signal)
}
async fn backup_last_copy(State(machine): State<Arc<Machine>>) -> Response {
    backup_get(&machine, caduceus::BOX_SYNC_LAST_COPY, "backup-last-copy-unavailable").await
}
async fn backup_get(machine: &Machine, path: &'static str, unavailable: &str) -> Response {
    match machine.client.request(Method::GET, path, None, &HeaderMap::new()).await {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, unavailable),
    }
}
async fn backup_post(machine: &Machine, path: &'static str, headers: &HeaderMap, body: Bytes) -> Response {
    // The shared folders door can also save. Caduceus alone judges attendance
    // and owns the selection, copy, link, and their deeds.
    if path != caduceus::BACKUP_LOCAL_FOLDERS && !mutation_allowed(headers) {
        return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    let body = (!body.is_empty()).then(|| body.to_vec());
    match machine.client.request(Method::POST, path, body, headers).await {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "backup-request-unavailable"),
    }
}
async fn memory_proxy(machine: &Machine, method: Method, path: &str, body: Option<Vec<u8>>, headers: &HeaderMap) -> Response {
    memory_reply(machine.client.request(method, path, body, headers).await)
}
fn memory_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":"memory-unavailable"}))).into_response(),
    }
}
async fn memory_hermes_kanban_manager_read(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    memory_proxy(&machine, Method::POST, caduceus::HERMES_KANBAN_MANAGER, Some(json!({}).to_string().into_bytes()), &headers).await
}
async fn memory_hermes_kanban_manager_set(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return ([(header::CACHE_CONTROL, "no-store")], refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required")).into_response();
    }
    let position = serde_json::from_slice::<Value>(&body).ok()
        .and_then(|value| value.get("position").and_then(Value::as_str).map(str::to_owned));
    let Some(position) = position.filter(|value| matches!(value.as_str(), "ours" | "theirs" | "none")) else {
        return ([(header::CACHE_CONTROL, "no-store")], refusal(StatusCode::BAD_REQUEST, "hermes-kanban-position-invalid")).into_response();
    };
    let body = json!({"position":position}).to_string().into_bytes();
    memory_proxy(&machine, Method::POST, caduceus::HERMES_KANBAN_MANAGER, Some(body), &headers).await
}
async fn memory_hermes_local_brain_read(State(machine): State<Arc<Machine>>) -> Response {
    memory_reply(machine.client.post_read_reply(caduceus::HERMES_LOCAL_BRAIN_READ, None).await)
}
async fn memory_hermes_local_brain_set(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return ([(header::CACHE_CONTROL, "no-store")], refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required")).into_response();
    }
    memory_proxy(&machine, Method::POST, caduceus::HERMES_LOCAL_BRAIN_SET, Some(body.to_vec()), &headers).await
}
async fn memory_read(machine: &Machine, kind: &str) -> Response {
    if kind == "config" {
        return memory_proxy(machine, Method::POST, caduceus::LOCAL_AI_CONFIG,
            Some(json!({"path":"local_ai"}).to_string().into_bytes()), &HeaderMap::new()).await;
    }
    let path = match kind {
        "card" => caduceus::LOCAL_AI_CARD,
        "library" => caduceus::LOCAL_AI_LIBRARY,
        "memory" => caduceus::LOCAL_AI_MEMORY,
        "nap" => caduceus::LOCAL_AI_NAP,
        "hermes-assistant" => caduceus::HERMES_ASSISTANT_STATUS,
        _ => return refusal(StatusCode::NOT_FOUND, "memory-read-unavailable"),
    };
    memory_proxy(machine, Method::GET, path, None, &HeaderMap::new()).await
}
async fn memory_slot(State(machine): State<Arc<Machine>>, Path(slot): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    if !matches!(slot.as_str(), "brain" | "embed" | "ear" | "rerank" | "eye" | "mouth") { return refusal(StatusCode::NOT_FOUND, "memory-slot-unavailable"); }
    memory_proxy(&machine, Method::PUT, &format!("{}/{slot}", caduceus::LOCAL_AI_SLOT), Some(body.to_vec()), &headers).await
}
async fn memory_edition(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    memory_proxy(&machine, Method::PUT, caduceus::LOCAL_AI_EDITION, Some(body.to_vec()), &headers).await
}
async fn memory_nap(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let body = if body.is_empty() { br#"{"payload":{}}"#.to_vec() } else { body.to_vec() };
    memory_proxy(&machine, Method::POST, caduceus::LOCAL_AI_NAP, Some(body), &headers).await
}
async fn memory_nap_toggle(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    memory_proxy(&machine, Method::PUT, caduceus::LOCAL_AI_NAP, Some(body.to_vec()), &headers).await
}
async fn pin_required_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let required = serde_json::from_slice::<Value>(&body).ok()
        .and_then(|value| value.as_object().and_then(|object| object.get("pin_required")).and_then(Value::as_bool));
    let Some(required) = required else { return refusal(StatusCode::BAD_REQUEST, "noesis-pin-required-invalid"); };
    let payload = json!({"pin_required":required}).to_string().into_bytes();
    match machine.client.request(Method::POST, caduceus::PIN_REQUIRED_SET, Some(payload), &headers).await {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":"pin-setting-unavailable"}))).into_response(),
    }
}
async fn wifi_read(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::WIFI_RADIO_READ, None, &headers).await
}
async fn wifi_status(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::WIFI_STATUS, None, &headers).await
}
async fn wifi_saved(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::WIFI_SAVED, None, &headers).await
}
async fn wifi_scan(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    wifi_proxy(&machine, caduceus::WIFI_SCAN, Some(b"{}".to_vec()), &headers).await
}
async fn wifi_payload(machine: &Machine, headers: &HeaderMap, body: Bytes, path: &str, key: &str) -> Response {
    if !mutation_allowed(headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let Ok(Value::Object(input)) = serde_json::from_slice::<Value>(&body) else { return refusal(StatusCode::BAD_REQUEST, "noesis-wifi-input-invalid"); };
    let Some(value) = input.get(key).and_then(Value::as_str).filter(|v| !v.trim().is_empty()) else { return refusal(StatusCode::BAD_REQUEST, "noesis-wifi-input-invalid"); };
    let payload = serde_json::to_vec(&BTreeMap::from([(key, value)])).expect("JSON Wi-Fi request");
    wifi_proxy(machine, path, Some(payload), headers).await
}
async fn wifi_connect(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    #[derive(serde::Deserialize)]
    struct Input {
        ssid: String,
        #[serde(default, deserialize_with = "caduceus::Secret::present_string")]
        password: Option<caduceus::Secret>,
    }
    let input = caduceus::Secret::from_json_object::<Input>(&body);
    drop(body);
    let Some(input) = input.filter(|input| !input.ssid.trim().is_empty()) else {
        return refusal(StatusCode::BAD_REQUEST, "noesis-wifi-input-invalid");
    };
    let mut fields = BTreeMap::from([("ssid", input.ssid.as_str())]);
    if let Some(password) = input.password.as_ref() { fields.insert("password", password.as_str()); }
    let payload = caduceus::Secret::json(&fields, 6 * fields.values().map(|value| value.len()).sum::<usize>() + 32);
    drop(input);
    wifi_reply(machine.client.post_secret(caduceus::WIFI_CONNECT, payload, &headers).await)
}
async fn wifi_disconnect(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    wifi_payload(&machine, &headers, body, caduceus::WIFI_DISCONNECT, "interface").await
}
async fn wifi_forget(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    wifi_payload(&machine, &headers, body, caduceus::WIFI_FORGET, "uuid").await
}
async fn bluetooth_read(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::BLUETOOTH_RADIO_READ, None, &headers).await
}
async fn bluetooth_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let Ok(Value::Object(input)) = serde_json::from_slice::<Value>(&body) else { return refusal(StatusCode::BAD_REQUEST, "noesis-bluetooth-input-invalid"); };
    let Some(enabled) = input.get("enabled").and_then(Value::as_bool) else { return refusal(StatusCode::BAD_REQUEST, "noesis-bluetooth-input-invalid"); };
    let mut payload = serde_json::Map::new();
    if let Some(device) = input.get("device") {
        if !device.is_string() { return refusal(StatusCode::BAD_REQUEST, "noesis-bluetooth-input-invalid"); }
        payload.insert("device".into(), device.clone());
    }
    let path = if enabled { caduceus::BLUETOOTH_RADIO_ON } else { caduceus::BLUETOOTH_RADIO_OFF };
    wifi_proxy(&machine, path, Some(Value::Object(payload).to_string().into_bytes()), &headers).await
}
async fn wifi_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let input: Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => return refusal(StatusCode::BAD_REQUEST, "noesis-wifi-enabled-required"),
    };
    let Some(object) = input.as_object() else { return refusal(StatusCode::BAD_REQUEST, "noesis-wifi-enabled-required"); };
    let Some(enabled) = object.get("enabled").and_then(Value::as_bool) else {
        return refusal(StatusCode::BAD_REQUEST, "noesis-wifi-enabled-required");
    };
    let mut payload = serde_json::Map::new();
    if let Some(device) = object.get("device") { payload.insert("device".into(), device.clone()); }
    let path = if enabled { caduceus::WIFI_RADIO_ON } else { caduceus::WIFI_RADIO_OFF };
    wifi_proxy(&machine, path, Some(Value::Object(payload).to_string().into_bytes()), &headers).await
}
async fn power_calibration(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let input: Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid"),
    };
    let Some(factor) = input.get("factor") else { return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid"); };
    let mut payload = json!({"factor":factor});
    if let Some(target) = input.get("target").filter(|value| !value.is_null()) {
        payload["target"] = target.clone();
    }
    if let Ok(reply) = machine.client.request(Method::POST, caduceus::POWER_CALIBRATION_SET, Some(payload.to_string().into_bytes()), &headers).await {
        if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
            return refusal(reply.status, "noesis-admin-attendance-required");
        }
        if reply.status == StatusCode::BAD_REQUEST {
            return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid");
        }
        if let Some(response) = power_calibration_success(&machine, reply) {
            return response;
        }
    }
    (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Calibration could not be saved. Please try again."}))).into_response()
}
async fn power_calibration_reset(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let input: Value = if body.is_empty() {
        Value::Null
    } else {
        match serde_json::from_slice(&body) {
            Ok(value) => value,
            Err(_) => return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid"),
        }
    };
    let payload = match input.get("target").filter(|value| !value.is_null()) {
        Some(target) => json!({"target":target}),
        None => json!({}),
    };
    if let Ok(reply) = machine.client.request(Method::POST, caduceus::POWER_CALIBRATION_RESET, Some(payload.to_string().into_bytes()), &headers).await {
        if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
            return refusal(reply.status, "noesis-admin-attendance-required");
        }
        if reply.status == StatusCode::BAD_REQUEST {
            return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid");
        }
        if let Some(response) = power_calibration_success(&machine, reply) {
            return response;
        }
    }
    (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Calibration could not be reset. Please try again."}))).into_response()
}
fn power_calibration_success(machine: &Machine, reply: caduceus::Reply) -> Option<Response> {
    let value = reply.json().ok()?;
    if value.get("ok").and_then(Value::as_bool) != Some(true) { return None; }
    let factor = value.get("factor").filter(|value| value.is_number())?;
    let mut result = json!({"factor":factor});
    for key in ["default", "processor", "known", "overridden", "target", "rev", "gpu"] {
        if let Some(field) = value.get(key) { result[key] = field.clone(); }
    }
    machine.refresh_indicators();
    Some((StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(result)).into_response())
}
async fn wifi_proxy(machine: &Machine, path: &str, body: Option<Vec<u8>>, headers: &HeaderMap) -> Response {
    wifi_reply(machine.client.request(Method::POST, path, body, headers).await)
}
fn wifi_reply(reply: Result<caduceus::Reply, String>) -> Response {
    match reply {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "wifi-unavailable"),
    }
}
async fn git_identity_read(State(machine): State<Arc<Machine>>) -> Response {
    git_identity_reply(machine.client.post_read_reply(caduceus::GIT_IDENTITY_READ, None).await)
}
async fn git_identity_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    git_identity_reply(machine.client.request(Method::POST, caduceus::GIT_IDENTITY_SET, Some(body.to_vec()), &headers).await)
}
fn git_identity_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":"git-identity-unavailable"}))).into_response(),
    }
}

async fn hermes_matrix_read(State(machine): State<Arc<Machine>>) -> Response {
    hermes_matrix_reply(machine.client.post_read_reply(caduceus::HERMES_MATRIX_READ, None).await)
}

async fn hermes_matrix_connect(
    State(machine): State<Arc<Machine>>,
    headers: HeaderMap,
    body: Result<Bytes, axum::extract::rejection::BytesRejection>,
) -> Response {
    if !mutation_allowed(&headers) {
        return hermes_matrix_refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    let body = match body {
        Ok(body) => body,
        Err(rejection) => return hermes_matrix_refusal(rejection.status(), "hermes-matrix-request-invalid"),
    };
    match stage(&machine).await {
        Ok(false) => (),
        Ok(true) => return hermes_matrix_refusal(StatusCode::LOCKED, "face-stage-vault"),
        Err(_) => return stage_unavailable(),
    }
    let secret = caduceus::Secret(body.to_vec());
    drop(body);
    hermes_matrix_reply(machine.client.post_secret(caduceus::HERMES_MATRIX_CONNECT, secret, &headers).await)
}

fn hermes_matrix_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => hermes_matrix_refusal(StatusCode::SERVICE_UNAVAILABLE, "hermes-matrix-unavailable"),
    }
}

fn hermes_matrix_refusal(status: StatusCode, signal: &str) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], refusal(status, signal)).into_response()
}

#[derive(serde::Deserialize)]
struct AdminPasswordInput {
    #[serde(alias = "oldPassword")]
    old_password: caduceus::Secret,
    #[serde(alias = "newPassword")]
    new_password: caduceus::Secret,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminPasswordReceipt {
    ok: bool,
    changed: Option<bool>,
    converged: Option<bool>,
    first_missing_signal: Option<caduceus::Secret>,
}

async fn admin_password_write(
    State(machine): State<Arc<Machine>>,
    headers: HeaderMap,
    body: Result<Bytes, axum::extract::rejection::BytesRejection>,
) -> Response {
    let respond = |status, value| (status, [(header::CACHE_CONTROL, "no-store")], Json(value)).into_response();
    let refuse = |status, signal| respond(status, json!({"ok":false,"signal":signal}));
    if !mutation_allowed(&headers) {
        return refuse(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    let body = match body {
        Ok(body) => body,
        Err(rejection) => return refuse(rejection.status(), "admin-password-request-invalid"),
    };
    let input = serde_json::from_slice::<AdminPasswordInput>(&body);
    drop(body);
    let Ok(input) = input else {
        return refuse(StatusCode::BAD_REQUEST, "admin-password-fields-required");
    };
    let old = std::str::from_utf8(input.old_password.as_ref()).expect("deserialized JSON string");
    let new = std::str::from_utf8(input.new_password.as_ref()).expect("deserialized JSON string");
    if old.trim().is_empty() || new.trim().is_empty() {
        return refuse(StatusCode::BAD_REQUEST, "admin-password-fields-required");
    }
    match stage(&machine).await {
        Ok(false) => (),
        Ok(true) => return refuse(StatusCode::LOCKED, "face-stage-vault"),
        Err(_) => return stage_unavailable(),
    }

    // Validate with trim, but cross with the original password bytes. Keep the
    // serialized copy in the same request-scoped, zero-on-drop buffer as secrets.
    let mut payload = caduceus::Secret(Vec::with_capacity(6 * (old.len() + new.len()) + 64));
    serde_json::to_writer(&mut payload.0, &BTreeMap::from([("old_password", old), ("new_password", new)]))
        .expect("JSON password strings");
    drop(input);
    let Ok(reply) = machine.client.post_secret(caduceus::ADMIN_PASSWORD, payload, &headers).await else {
        return refuse(StatusCode::SERVICE_UNAVAILABLE, "admin-password-unavailable");
    };
    let bytes = caduceus::Secret(reply.bytes);
    let receipt = serde_json::from_slice::<AdminPasswordReceipt>(bytes.as_ref()).ok();
    if let Some(value) = receipt.as_ref().filter(|value| reply.status.is_success() && value.ok && value.converged != Some(false)) {
        return respond(reply.status, json!({"ok":true,"changed":value.changed,"firstMissingSignal":null}));
    }

    // Project fixed words, not upstream diagnostics (which may echo input).
    let signal = receipt.as_ref().and_then(|value| value.first_missing_signal.as_ref()).map(caduceus::Secret::as_ref);
    if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
        || matches!(signal, Some(
            b"caduceus-administrative-pin-required"
            | b"caduceus-administrative-pin-invalid"
            | b"exousia-pin-required"
            | b"exousia-pin-wrong"
            | b"caduceus-attendance-not-current"
        )) {
        return refuse(reply.status, "noesis-admin-attendance-required");
    }
    if reply.status == StatusCode::LOCKED { return refuse(reply.status, "face-stage-vault"); }
    if reply.status.is_redirection() || (reply.status.is_success() && receipt.is_none()) {
        return refuse(StatusCode::BAD_GATEWAY, "admin-password-reply-invalid");
    }
    refuse(reply.status, "admin-password-refused")
}

async fn interactable_action(State(machine): State<Arc<Machine>>, Path((id, action)): Path<(String, String)>, headers: HeaderMap) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    if id.is_empty() || id.len() > 256 || matches!(id.as_str(), "." | "..") || !matches!(action.as_str(), "run" | "silence" | "unsilence") {
        return refusal(StatusCode::BAD_REQUEST, "updates-action-unavailable");
    }
    let path = match action.as_str() {
        "run" => caduceus::INTERACTABLES_RUN,
        "silence" => caduceus::INTERACTABLES_SILENCE,
        "unsilence" => caduceus::INTERACTABLES_UNSILENCE,
        _ => unreachable!(),
    };
    let body = json!({"id": id}).to_string().into_bytes();
    let started = std::time::Instant::now();
    match machine.client.request(Method::POST, path, Some(body), &headers).await {
        Ok(reply) => {
            eprintln!("noesis who=owner verb={} target={} outcome={} duration_ms={}", action, path, reply.status.as_u16(), started.elapsed().as_millis());
            (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
        }
        Err(_) => {
            eprintln!("noesis who=owner verb={} target={} outcome=unavailable duration_ms={}", action, path, started.elapsed().as_millis());
            refusal(StatusCode::SERVICE_UNAVAILABLE, "updates-unavailable")
        }
    }
}
async fn manual_page_url(machine: &Machine, key: &str) -> Option<String> {
    let reply = machine.client.post_read(caduceus::MANUAL_PAGES, None).await.ok()?;
    if reply.get("ok")?.as_bool() != Some(true) { return None; }
    reply.get("pages")?.as_array()?.iter().find_map(|row| {
        if row.get("page")?.as_str()? != key { return None; }
        row.get("url")?.as_str().filter(|url| !url.is_empty()).map(str::to_owned)
    })
}

async fn portal_kind_explain(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "admin/portals.md").await;
    page(ui::portal_kind_dot(Some(url.as_deref())).render(), StatusCode::OK)
}

async fn hermes_matrix_explain(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "homesi/matrix.md").await;
    page(ui::hermes_matrix_explain_fragment(Some(url.as_deref())), StatusCode::OK)
}

async fn nap_guide(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "homesi/nap-and-dream.md").await;
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({"url": url}))).into_response()
}

async fn update_mode_guide(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "how/update-modes.md").await;
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({"url": url}))).into_response()
}

async fn portal_add(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    portal_mutation(machine, headers, Method::POST, caduceus::PORTAL_ADD, body.to_vec()).await
}
async fn portal_delete(State(machine): State<Arc<Machine>>, Path(slug): Path<String>, headers: HeaderMap) -> Response {
    portal_mutation(machine, headers, Method::DELETE, caduceus::PORTAL_REMOVE, json!({"slug": slug}).to_string().into_bytes()).await
}
async fn portal_mutation(machine: Arc<Machine>, headers: HeaderMap, method: Method, path: &str, payload: Vec<u8>) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let started = std::time::Instant::now();
    let reply = machine.client.request(Method::POST, path, Some(payload), &headers).await;
    match reply {
        Ok(reply) => {
            let accepted = reply.json().is_ok();
            let signal = reply.json().err().unwrap_or_else(|| "none".into());
            eprintln!("noesis who=owner verb={} target=portals outcome={} duration_ms={} signal={}", method, reply.status.as_u16(), started.elapsed().as_millis(), signal.replace(['\n','\r',' '], "-"));
            if accepted { machine.refresh_portals(); }
            // Opaque caller-owned receipt: never saved in the living document or a log.
            (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
        }
        Err(signal) => {
            eprintln!("noesis who=owner verb={} target=portals outcome=unavailable duration_ms={} signal={}", method, started.elapsed().as_millis(), signal);
            refusal(StatusCode::SERVICE_UNAVAILABLE, &signal)
        }
    }
}

#[derive(serde::Deserialize)]
struct SecretInput {
    name: Option<String>,
    about: Option<String>,
    value: Option<caduceus::Secret>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SecretOutcome {
    ok: Option<bool>,
    converged: Option<bool>,
    restarted: Option<bool>,
    first_missing_signal: Option<caduceus::Secret>,
}

#[derive(serde::Deserialize)]
struct SecretDeleteInput {
    name: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SecretDeleteOutcome {
    ok: Option<bool>,
    converged: Option<bool>,
    deleted: Option<bool>,
    first_missing_signal: Option<caduceus::Secret>,
}

fn secret_response(status: StatusCode, ok: bool, signal: &str, restarted: bool, maybe_saved: bool) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
        "ok": ok, "firstMissingSignal": signal, "restarted": restarted, "maybeSaved": maybe_saved,
    }))).into_response()
}

fn secret_refusal(status: StatusCode, signal: &str) -> Response {
    secret_response(status, false, signal, false, false)
}

async fn your_keys_body(State(machine): State<Arc<Machine>>) -> Response {
    keys_body_response(&machine, StatusCode::OK, None, false).await
}

async fn keys_body_response(machine: &Machine, status: StatusCode, message: Option<&str>, error: bool) -> Response {
    if machine.refresh_secrets().await.is_err() {
        return (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], "Keys are unavailable.").into_response();
    }
    use xenia_kit::keys_modal::VaultAutoUnlockState;
    let gate = machine.client.post_read(caduceus::GATE_STATUS, None).await.ok()
        .filter(|gate| gate.get("ok").and_then(Value::as_bool) == Some(true));
    let vault_state = match gate.as_ref().and_then(|gate| gate.pointer("/vault/mounted")).and_then(Value::as_bool) {
        Some(false) => VaultAutoUnlockState::Unmounted,
        Some(true) => match gate.as_ref().and_then(|gate| gate.pointer("/vault/auto_decrypt_enabled")).and_then(Value::as_bool) {
            Some(true) => VaultAutoUnlockState::Enabled,
            Some(false) => VaultAutoUnlockState::Disabled,
            None => VaultAutoUnlockState::Unavailable,
        },
        None => VaultAutoUnlockState::Unavailable,
    };
    let document = machine.snapshot();
    (status, [(header::CACHE_CONTROL, "no-store")], ui::render_your_keys_body(&document, vault_state, message, error)).into_response()
}

#[derive(serde::Deserialize)]
struct VaultAutoUnlockInput {
    enabled: bool,
    passphrase: Option<caduceus::Secret>,
}

#[derive(serde::Deserialize)]
struct VaultAutoUnlockOutcome {
    ok: Option<bool>,
    success: Option<bool>,
    converged: Option<bool>,
    #[serde(rename = "firstMissingSignal", alias = "first_missing_signal")]
    first_missing_signal: Option<caduceus::Secret>,
}

async fn vault_auto_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return keys_body_response(&machine, StatusCode::FORBIDDEN, Some("Enter Admin Mode and try again."), true).await;
    }
    let input = serde_json::from_slice::<VaultAutoUnlockInput>(&body);
    drop(body);
    let Ok(input) = input else {
        return keys_body_response(&machine, StatusCode::BAD_REQUEST, Some("The auto-unlock request was invalid."), true).await;
    };
    // The secret buffer is owned and zeroed when the HTTP request completes.
    let enabled = input.enabled;
    let mut payload = caduceus::Secret(Vec::with_capacity(input.passphrase.as_ref().map_or(64, |value| value.0.len().saturating_mul(6).saturating_add(64))));
    let passphrase = input.passphrase.as_ref().map(|value| std::str::from_utf8(value.as_ref()).expect("JSON string"));
    let serialized = if input.enabled {
        serde_json::to_writer(&mut payload.0, &json!({"enabled": true}))
    } else {
        #[derive(serde::Serialize)]
        struct Disable<'a> { enabled: bool, #[serde(skip_serializing_if = "Option::is_none")] passphrase: Option<&'a str> }
        serde_json::to_writer(&mut payload.0, &Disable { enabled: false, passphrase })
    };
    if serialized.is_err() {
        return keys_body_response(&machine, StatusCode::BAD_REQUEST, Some("The auto-unlock request was invalid."), true).await;
    }
    let reply = machine.client.post_secret(caduceus::VAULT_AUTO_UNLOCK, payload, &headers).await;
    drop(input);
    let (status, message, error) = match reply {
        Ok(reply) => {
            let bytes = caduceus::Secret(reply.bytes);
            let receipt = serde_json::from_slice::<VaultAutoUnlockOutcome>(bytes.as_ref()).ok();
            let ok = reply.status.is_success() && receipt.as_ref().is_some_and(|value| {
                value.ok == Some(true) && value.success == Some(true) && value.converged != Some(false)
            });
            if ok {
                let confirmed = machine.client.post_read(caduceus::GATE_STATUS, None).await.ok().is_some_and(|gate| {
                    gate.get("ok").and_then(Value::as_bool) == Some(true)
                        && gate.pointer("/vault/mounted").and_then(Value::as_bool) == Some(true)
                        && gate.pointer("/vault/auto_decrypt_enabled").and_then(Value::as_bool) == Some(enabled)
                });
                if confirmed {
                    (StatusCode::OK, if enabled { "Vault auto-unlock enabled." } else { "Vault auto-unlock disabled." }, false)
                } else {
                    (StatusCode::SERVICE_UNAVAILABLE, "The auto-unlock change could not be confirmed.", true)
                }
            } else {
                let signal = receipt.as_ref().and_then(|value| value.first_missing_signal.as_ref()).map(caduceus::Secret::as_ref);
                let message = match signal {
                    Some(b"vault-auto-decrypt-passphrase-required") => "Enter the current vault password to disable auto-unlock.",
                    Some(b"vault-auto-decrypt-passphrase-invalid") => "The current vault password was not accepted.",
                    Some(b"vault-must-be-mounted") => "Mount the vault before changing auto-unlock.",
                    _ if reply.status == StatusCode::UNAUTHORIZED || reply.status == StatusCode::FORBIDDEN => "Enter Admin Mode and try again.",
                    _ => "The auto-unlock change could not be confirmed.",
                };
                let status = if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY };
                (status, message, true)
            }
        }
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, "The box could not confirm the auto-unlock change.", true),
    };
    keys_body_response(&machine, status, Some(message), error).await
}

async fn builtin_secret(State(machine): State<Arc<Machine>>, Path(name): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return secret_refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    if machine.refresh_secrets().await.is_err() {
        return secret_refusal(StatusCode::SERVICE_UNAVAILABLE, "noesis-secret-register-unavailable");
    }
    let document = machine.snapshot();
    let Some(entry) = document.secrets.builtin.iter().find(|entry| {
        entry.display.name.as_deref().is_some_and(|key| key.eq_ignore_ascii_case(&name))
    }) else {
        return secret_refusal(StatusCode::NOT_FOUND, "noesis-secret-unknown");
    };
    let Some(door) = entry.declared_door() else {
        return secret_refusal(StatusCode::FORBIDDEN, "noesis-secret-door-undeclared");
    };
    let Some(field) = entry.write_field(door) else {
        return secret_refusal(StatusCode::BAD_REQUEST, "noesis-secret-field-missing");
    };
    let input = serde_json::from_slice::<SecretInput>(&body);
    drop(body);
    let Ok(SecretInput { value: Some(value), .. }) = input else {
        return secret_refusal(StatusCode::BAD_REQUEST, "noesis-secret-request-invalid");
    };
    if value.0.is_empty() {
        return secret_refusal(StatusCode::BAD_REQUEST, "noesis-secret-request-invalid");
    }
    let mut fields = BTreeMap::new();
    if door == caduceus::FORGE_TOKEN {
        // This door accepts an omitted schema tag, not a foreign one. Keep
        // the legacy caller's canonical tag and check the loaded seat's keys.
        fields.insert("schema", Some(caduceus::FORGE_TOKEN_SCHEMA));
        let seat = match machine.forge_token_seat().await {
            Ok(seat) => seat,
            Err(_) => return secret_refusal(StatusCode::SERVICE_UNAVAILABLE, "noesis-secret-forge-seat-unavailable"),
        };
        if seat.accepts_keys(|key| key == field || fields.contains_key(key)).is_err() {
            return secret_refusal(StatusCode::SERVICE_UNAVAILABLE, "noesis-secret-forge-seat-unavailable");
        }
    }
    forward_secret(&machine, &headers, door, value, field, fields).await
}

async fn named_secret(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return secret_refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    let input = serde_json::from_slice::<SecretInput>(&body);
    drop(body);
    let Ok(SecretInput { name, about, value }) = input else {
        return secret_refusal(StatusCode::BAD_REQUEST, "keyman-secret-request-invalid");
    };
    let value = value.unwrap_or_else(|| caduceus::Secret(Vec::new()));
    let fields = BTreeMap::from([("name", name.as_deref()), ("about", about.as_deref())]);
    forward_secret(&machine, &headers, caduceus::KEYMAN_SECRET, value, "value", fields).await
}

async fn delete_named_secret(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    fn outcome(status: StatusCode, ok: bool, signal: &'static str) -> Response {
        (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":ok,"signal":signal}))).into_response()
    }

    if !mutation_allowed(&headers) {
        return outcome(StatusCode::FORBIDDEN, false, "noesis-same-origin-action-required");
    }
    let input = serde_json::from_slice::<SecretDeleteInput>(&body);
    drop(body);
    let Ok(SecretDeleteInput { name }) = input else {
        return outcome(StatusCode::BAD_REQUEST, false, "keyman-secret-request-invalid");
    };
    if !crate::living::secret_name_valid(&name) {
        return outcome(StatusCode::BAD_REQUEST, false, "keyman-secret-name-invalid");
    }
    match stage(&machine).await {
        Ok(false) => (),
        Ok(true) => return outcome(StatusCode::LOCKED, false, "face-stage-vault"),
        Err(_) => return stage_unavailable(),
    }

    let payload = json!({"name": name}).to_string().into_bytes();
    let Ok(reply) = machine.client.request(Method::POST, caduceus::KEYMAN_SECRET_DELETE, Some(payload), &headers).await else {
        // A lost reply does not say whether the deletion reached the vault.
        let _ = machine.refresh_secrets().await;
        return outcome(StatusCode::SERVICE_UNAVAILABLE, false, "caduceus-unreachable");
    };
    let status = reply.status;
    let (ok, signal) = {
        let bytes = caduceus::Secret(reply.bytes);
        let receipt = serde_json::from_slice::<SecretDeleteOutcome>(bytes.as_ref()).ok();
        let ok = status.is_success() && receipt.as_ref().is_some_and(|value| {
            value.ok == Some(true) && value.converged != Some(false) && value.deleted != Some(false)
        });
        // Pass only fixed refusal words, never diagnostics or other receipt fields.
        let signal = match status {
            _ if ok => "none",
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => "noesis-admin-attendance-required",
            StatusCode::LOCKED => "face-stage-vault",
            _ => match receipt {
                Some(value) => match value.first_missing_signal.as_ref().map(caduceus::Secret::as_ref) {
                    Some(b"keyman-secret-name-builtin") => "keyman-secret-name-builtin",
                    Some(b"keyman-secret-not-found") => "keyman-secret-not-found",
                    Some(b"keyman-secret-name-invalid") => "keyman-secret-name-invalid",
                    _ => "noesis-secret-delete-refused",
                },
                None => "noesis-secret-delete-reply-invalid",
            },
        };
        (ok, signal)
    };
    // Do not signal removal while projection still holds the last good list.
    let readback = machine.refresh_secrets().await;
    if ok && readback.is_err() {
        return outcome(StatusCode::SERVICE_UNAVAILABLE, false, "noesis-secret-delete-readback-unavailable");
    }
    let status = if ok { StatusCode::OK }
        else if status.is_client_error() || status.is_server_error() { status }
        else { StatusCode::BAD_GATEWAY };
    outcome(status, ok, signal)
}

async fn forward_secret(machine: &Machine, headers: &HeaderMap, door: &'static str, value: caduceus::Secret, field: &str, fields: BTreeMap<&str, Option<&str>>) -> Response {
    let started = std::time::Instant::now();
    let submitted = std::str::from_utf8(&value.0).expect("deserialized JSON string");
    let body = {
        let fields: BTreeMap<_, _> = fields.into_iter().chain([(field, Some(submitted))]).collect();
        // Reserve worst-case JSON escapes so the owned buffer need not reallocate.
        let capacity = fields.iter().map(|(key, value)| 6 * (key.len() + value.map_or(0, str::len)) + 10).sum::<usize>() + 2;
        let mut body = caduceus::Secret(Vec::with_capacity(capacity));
        serde_json::to_writer(&mut body.0, &fields).expect("JSON string fields");
        body
    };
    let (status, ok, signal, restarted, maybe_saved) = match machine.client.post_secret(door, body, headers).await {
        Ok(reply) => {
            let bytes = caduceus::Secret(reply.bytes);
            match serde_json::from_slice::<SecretOutcome>(&bytes.0) {
                Ok(outcome) => {
                    let ok = reply.status.is_success() && outcome.ok == Some(true) && outcome.converged != Some(false);
                    let signal = outcome.first_missing_signal.as_ref().and_then(|s| std::str::from_utf8(&s.0).ok()).unwrap_or("");
                    let maybe_saved = door == caduceus::KEYMAN_SECRET && reply.status == StatusCode::SERVICE_UNAVAILABLE
                        && signal.starts_with("keyman-secret-");
                    // Blank the entire diagnostic before copying any part of it.
                    let safe = if !submitted.is_empty() && signal.contains(submitted) { String::new() } else { signal.chars().take(160).collect() };
                    (reply.status, ok, safe, outcome.restarted.unwrap_or(false), maybe_saved)
                }
                Err(_) => {
                    let status = if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY };
                    (status, false, "noesis-secret-reply-invalid".into(), false, false)
                }
            }
        }
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, false, "caduceus-unreachable".into(), false, false),
    };
    drop(value);
    if ok || maybe_saved {
        match door {
            caduceus::FORGE_TOKEN => machine.refresh_forge(),
            caduceus::WOODPECKER_AGENT_TOKEN => machine.refresh_woodpecker(),
            _ => {}
        }
        let _ = machine.refresh_secrets().await;
    }
    // One deed, with no path from the register, request or receipt text.
    eprintln!("noesis who=owner verb=POST target=secret outcome={} duration_ms={}", status.as_u16(), started.elapsed().as_millis());
    secret_response(status, ok, &signal, restarted, maybe_saved)
}

fn forge_receipt(status: StatusCode, ok: bool, signal: &str) -> Response {
    let receipt = if ok { json!({"ok": true}) }
        else { json!({"ok": false, "firstMissingSignal": signal}) };
    (status, [(header::CACHE_CONTROL, "no-store")], Json(receipt)).into_response()
}

fn forge_signal(signal: &str, token: &str) -> String {
    // A replacement marker can itself contain a submitted token. If a door
    // echoes the credential, suppress that diagnostic, not just its substring.
    if signal.contains(token) { String::new() } else { signal.to_owned() }
}

async fn forge_token(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return forge_receipt(StatusCode::FORBIDDEN, false, "noesis-same-origin-action-required");
    }
    let started = std::time::Instant::now();
    let request: serde_json::Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => return forge_receipt(StatusCode::BAD_REQUEST, false, "noesis-forge-token-json-invalid"),
    };
    let Some(token) = request.get("token").and_then(serde_json::Value::as_str).filter(|s| !s.is_empty()) else {
        return forge_receipt(StatusCode::BAD_REQUEST, false, "noesis-forge-token-missing");
    };
    let result = async {
        if request.get("schema").is_some_and(|schema| schema.as_str() != Some(caduceus::FORGE_TOKEN_SCHEMA)) {
            return Err(format!("caduceus-schema-foreign:{}", caduceus::FORGE_TOKEN_SCHEMA));
        }
        let payload = json!({"schema": caduceus::FORGE_TOKEN_SCHEMA, "token": token});
        machine.forge_token_seat().await?.accepts(&payload)?;
        let bytes = serde_json::to_vec(&payload).map_err(|_| "noesis-forge-token-json-invalid".to_owned())?;
        drop(payload);
        machine.client.request(Method::POST, caduceus::FORGE_TOKEN, Some(bytes), &headers).await
    }.await;
    machine.refresh_forge();
    let (status, ok, signal) = match result {
        Ok(reply) => match serde_json::from_slice::<serde_json::Value>(&reply.bytes) {
            Ok(value) => {
                let ok = reply.status.is_success() && value.get("ok").and_then(serde_json::Value::as_bool) == Some(true)
                    && value.get("converged").and_then(serde_json::Value::as_bool) != Some(false);
                let signal = ["firstMissingSignal", "first_missing_signal", "signal", "error"].iter()
                    .filter_map(|key| value.get(key).and_then(serde_json::Value::as_str))
                    .find(|s| !s.is_empty() && *s != "none").unwrap_or("caduceus-forge-token-refused");
                // Preserve ordinary signal text, never opaque bytes or extras.
                (reply.status, ok, forge_signal(signal, token))
            }
            Err(_) => (StatusCode::BAD_GATEWAY, false, "caduceus-forge-token-reply-invalid".into()),
        },
        Err(signal) => (StatusCode::SERVICE_UNAVAILABLE, false, forge_signal(&signal, token)),
    };
    // One deed, no body or upstream diagnostic in the output stream.
    eprintln!("noesis who=owner verb=POST target=thyrsus/forge-token outcome={} accepted={} duration_ms={} signal={}",
        status.as_u16(), ok, started.elapsed().as_millis(), if ok { "none" } else { "forge-token-refused" });
    forge_receipt(status, ok, &signal)
}

async fn woodpecker_agent_token(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return forge_receipt(StatusCode::FORBIDDEN, false, "noesis-same-origin-action-required"); }
    let request: serde_json::Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => return forge_receipt(StatusCode::BAD_REQUEST, false, "noesis-woodpecker-request-invalid"),
    };
    let Some(token) = request.get("token").and_then(serde_json::Value::as_str).filter(|s| !s.is_empty()) else {
        return forge_receipt(StatusCode::BAD_REQUEST, false, "noesis-woodpecker-token-required");
    };
    let started = std::time::Instant::now();
    let payload = serde_json::to_vec(&json!({"token": token})).expect("JSON token");
    let result = machine.client.request(Method::POST, caduceus::WOODPECKER_AGENT_TOKEN, Some(payload), &headers).await;
    let (status, mut receipt) = match result {
        Ok(reply) => match serde_json::from_slice::<serde_json::Value>(&reply.bytes) {
            Ok(value) => {
                let ok = reply.status.is_success() && value.get("ok").and_then(serde_json::Value::as_bool) == Some(true);
                let signal = value.get("firstMissingSignal").and_then(serde_json::Value::as_str)
                    .filter(|s| !s.contains(token)).unwrap_or("");
                (reply.status, json!({"ok":ok,"firstMissingSignal":signal,"restarted":value.get("restarted").and_then(serde_json::Value::as_bool).unwrap_or(false)}))
            }
            Err(_) => (StatusCode::BAD_GATEWAY, json!({"ok":false,"firstMissingSignal":"caduceus-woodpecker-reply-invalid","restarted":false})),
        },
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, json!({"ok":false,"firstMissingSignal":"caduceus-unreachable","restarted":false})),
    };
    if receipt.get("firstMissingSignal").and_then(serde_json::Value::as_str).is_some_and(|s| s.contains(token)) {
        receipt["firstMissingSignal"] = json!("");
    }
    machine.refresh_woodpecker();
    eprintln!("noesis who=owner verb=POST target=woodpecker/agent-token outcome={} duration_ms={}", status.as_u16(), started.elapsed().as_millis());
    (status, [(header::CACHE_CONTROL, "no-store")], Json(receipt)).into_response()
}
