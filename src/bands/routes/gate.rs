use crate::{caduceus, living::Machine};
use axum::{
    body::Bytes,
    extract::{MatchedPath, State, Request},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    middleware::Next,
    Json,
};
use std::{collections::BTreeMap, sync::Arc};
use serde_json::{json, Value};
use super::common::{action_receipt, mutation_allowed, refusal};
use super::admin::hermes_matrix_refusal;

pub(super) const VAULT_UNLOCK_PATH: &str = "/api/v1/storage/vault/unlock";

pub(super) async fn stage(machine: &Machine) -> Result<bool, String> {
    if let Ok(gate) = machine.client.post_read(caduceus::GATE_STATUS, None).await {
        if gate.get("ok").and_then(Value::as_bool) == Some(true) {
            if let Some(value) = gate.pointer("/vault/unlock_required").and_then(Value::as_bool) {
                return Ok(value);
            }
        }
    }
    Err("caduceus-gate-unavailable".to_owned())
}

pub(super) async fn admin_entry(State(machine): State<Arc<Machine>>) -> Response {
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

pub(super) async fn stage_guard(State(machine): State<Arc<Machine>>, request: Request, next: Next) -> Response {
    let path = request.uri().path();
    if path.starts_with("/static/") || (request.method() == Method::GET
        && (matches!(path, "/" | "/stage" | "/vault/status" | "/health" | "/api/themes" | "/favicon.ico")
            || path.starts_with("/api/portals/images/") || path.starts_with("/explain/")))
        || (request.method() == Method::POST && path == VAULT_UNLOCK_PATH) {
        return next.run(request).await;
    }
    if request.method() == Method::POST && matches!(path, "/sunshine/status" | "/sunshine/pair" | "/sunshine/unpair") {
        let headers = request.headers();
        if !mutation_allowed(headers) {
            return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
        }
        if headers.get("x-noesis-admin-mode").is_none_or(|mode| mode != "1") {
            return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
        }
        let attended = ["x-caduceus-attendance", "x-caduceus-document"].into_iter().all(|name| {
            headers.get(name).and_then(|value| value.to_str().ok())
                .is_some_and(|value| !value.is_empty() && value.len() <= 256)
        });
        if !attended {
            // Only the upstream, readable PIN-off posture permits an unattended Admin request.
            let pin_off = machine.client.post_read(caduceus::GATE_STATUS, None).await.ok()
                .is_some_and(|gate| gate["ok"] == true && gate["pin"]["readable"] == true
                    && gate["pin"]["pin_required"] == false && gate["vault"]["unlock_required"] == false);
            if !pin_off { return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required"); }
            return next.run(request).await;
        }
        // Only Caduceus validates the attendance token against its document.
    }
    if request.method() == Method::POST && path == "/admin-pin" {
        let headers = request.headers();
        if !mutation_allowed(headers) {
            return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
        }
        if headers.get("x-noesis-admin-mode").is_none_or(|mode| mode != "1") {
            return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
        }
        let attended = ["x-caduceus-attendance", "x-caduceus-document"].into_iter().all(|name| {
            headers.get(name).and_then(|value| value.to_str().ok())
                .is_some_and(|value| !value.is_empty() && value.len() <= 512)
        });
        if !attended {
            return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
        }
        // Only Caduceus validates the attendance token against its document.
    }
    // These handlers validate locally before any vault stage check.
    if request.method() == Method::POST && matches!(path, "/update/module-mode/read" | "/update/module-mode/set" | "/update/schedule" | "/keyman/secret/delete" | "/admin-password" | "/hermes-matrix") {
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

pub(super) fn stage_unavailable() -> Response {
    refusal(StatusCode::SERVICE_UNAVAILABLE, "face-stage-unavailable")
}

pub(super) fn vault_stage_refusal(stage: Result<bool, String>) -> Option<Response> {
    match stage {
        Ok(false) => None,
        Ok(true) => Some(vault_stage_locked()),
        Err(_) => Some(stage_unavailable()),
    }
}

pub(super) async fn vault_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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
                let success = reply.status.is_success()
                    && value.get("ok").or_else(|| value.get("success")).and_then(Value::as_bool) == Some(true)
                    && value.get("converged").and_then(Value::as_bool) != Some(false);
                let no_password_echo = |text: &&str| !text.contains(password);
                let safe = |key: &str| value.get(key).and_then(Value::as_str).filter(no_password_echo).unwrap_or("");
                let signal = if success { None } else { caduceus::first_missing_signal(&value).filter(no_password_echo) };
                (reply.status, json!({"success":success,"message":safe("message"),"first_missing_signal":signal,"warning":safe("warning")}))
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

pub(super) async fn attendance_open(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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
