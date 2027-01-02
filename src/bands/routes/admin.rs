use crate::{caduceus, ui, living::Machine};
use axum::{
    body::Bytes,
    extract::{Query, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use std::{collections::BTreeMap, sync::Arc};
use serde_json::{json, Value};
use super::gate::{stage, stage_unavailable};
use super::shell::page;
use super::common::{mutation_allowed, refusal};
use super::portals::manual_page_url;

#[derive(serde::Deserialize)]
pub(super) struct ActivityQuery {
    offset: Option<usize>,
    limit: Option<usize>,
    kind: Option<String>,
}

fn activity_json(value: Value) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], Json(value)).into_response()
}

async fn activity_attendance(machine: &Machine, headers: &HeaderMap) -> Result<(), Response> {
    require_admin_attendance(machine, headers, "activity-unavailable").await
}

async fn activity_read_attendance(machine: &Machine, headers: &HeaderMap) -> Result<(), Response> {
    // Partial or invalid attendance is not the no-attendance PIN-off path.
    if headers.contains_key("x-caduceus-attendance") || headers.contains_key("x-caduceus-document") {
        return activity_attendance(machine, headers).await;
    }
    let pin_off = machine.client.post_read(caduceus::GATE_STATUS, None).await.ok()
        .is_some_and(|gate| gate["ok"] == true && gate["pin"]["readable"] == true
            && gate["pin"]["pin_required"] == false);
    if pin_off { return Ok(()); }
    Err(refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required"))
}

async fn require_admin_attendance(machine: &Machine, headers: &HeaderMap, unavailable: &str) -> Result<(), Response> {
    let token = |name| headers.get(name).and_then(|v| v.to_str().ok()).filter(|v| !v.is_empty() && v.len() <= 256);
    let (Some(attendance), Some(document)) = (token("x-caduceus-attendance"), token("x-caduceus-document")) else {
        return Err(refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required"));
    };
    // The staff socket trusts its local caller for log reads. Mutations can also
    // waive the PIN upstream when disabled. Verify the browser's attendance before either.
    let carrier = caduceus::Secret::json(&BTreeMap::from([
        ("attendance", attendance), ("documentId", document), ("documentIncarnation", document),
    ]), 6 * (attendance.len() + 2 * document.len()) + 96);
    let reply = machine.client.post_secret(caduceus::EXOUSIA_VALIDATE, carrier, &HeaderMap::new()).await
        .map_err(|_| refusal(StatusCode::SERVICE_UNAVAILABLE, unavailable))?;
    let value = serde_json::from_slice::<Value>(&reply.bytes).ok();
    if reply.status.is_success() && value.as_ref().is_some_and(|v| v["ok"] == true) { return Ok(()); }
    if value.as_ref().is_some_and(|v| matches!(caduceus::signal(v, "").as_str(),
        "caduceus-attendance-not-current" | "caduceus-attendance-document-incarnation-mismatch")) {
        return Err(refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required"));
    }
    Err(refusal(StatusCode::SERVICE_UNAVAILABLE, unavailable))
}

async fn activity_call(machine: &Machine, headers: &HeaderMap, path: &'static str, site: &'static str, payload: Value) -> Result<Value, Response> {
    use crate::faults::{self, FaultKind};
    let reply = machine.client.request(Method::POST, path, Some(payload.to_string().into_bytes()), headers).await
        .map_err(|_| refusal(StatusCode::SERVICE_UNAVAILABLE, "activity-unavailable"))?;
    let value = serde_json::from_slice::<Value>(&reply.bytes).ok();
    if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
        && value.as_ref().is_some_and(|v| matches!(caduceus::signal(v, "").as_str(),
            "caduceus-hyalos-read-admin-required" | "exousia-pin-required" | "caduceus-attendance-not-current" | "caduceus-administrative-pin-required")) {
        return Err(refusal(reply.status, "noesis-admin-attendance-required"));
    }
    if reply.status.is_success() {
        if let Some(value) = value {
            let valid = match path {
                caduceus::HYALOS_LIST => value["ok"] != false && value["rows"].is_array() && value["total_lines"].is_u64(),
                caduceus::HYALOS_LEVEL_READ => value["ok"] != false && activity_level_value(&value).is_some(),
                _ => value["ok"] == true,
            };
            if valid && value["converged"] != false { faults::recovered(site); return Ok(value); }
            if value["ok"] == false || value["converged"] == false {
                faults::admit(site, FaultKind::DoorRefused, "relay", site, "refused", "upstream-operation-refused");
                return Err(refusal(StatusCode::BAD_GATEWAY, "activity-refused"));
            }
        }
        faults::admit(site, FaultKind::InternalFault, "project", site, "failed", "upstream-reply-invalid");
        return Err(refusal(StatusCode::BAD_GATEWAY, "activity-unavailable"));
    }
    if reply.status.is_server_error() || reply.status == StatusCode::NOT_FOUND {
        faults::admit(site, FaultKind::DoorUnavailable, "relay", site, "failed", "upstream-door-unavailable");
    }
    let status = if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY };
    Err(refusal(status, "activity-unavailable"))
}

fn activity_level_value(value: &Value) -> Option<u64> {
    value.get("level").and_then(Value::as_u64).filter(|level| (1..=5).contains(level))
}

pub(super) async fn activity(State(machine): State<Arc<Machine>>, headers: HeaderMap, query: Result<Query<ActivityQuery>, axum::extract::rejection::QueryRejection>) -> Response {
    let Ok(Query(query)) = query else { return refusal(StatusCode::BAD_REQUEST, "activity-query-invalid"); };
    let mut payload = json!({"offset":query.offset.unwrap_or(0),"limit":query.limit.unwrap_or(50).clamp(1,100)});
    if let Some(kind) = query.kind.as_deref() {
        if !matches!(kind, "fault" | "change" | "access" | "run" | "state" | "step") {
            return refusal(StatusCode::BAD_REQUEST, "activity-kind-invalid");
        }
        payload["kind"] = json!(kind);
    }
    if let Err(response) = activity_read_attendance(&machine, &headers).await { return response; }
    let (list, detail) = tokio::join!(
        activity_call(&machine, &headers, caduceus::HYALOS_LIST, "activity-list", payload),
        activity_call(&machine, &headers, caduceus::HYALOS_LEVEL_READ, "activity-detail-read", json!({})),
    );
    match list {
        Ok(rows) => activity_json(json!({"ok":true,"rows":rows["rows"],"total_lines":rows["total_lines"],
            "level":detail.ok().as_ref().and_then(activity_level_value)})),
        Err(response) => response,
    }
}

pub(super) async fn activity_level(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let Some(level) = serde_json::from_slice::<Value>(&body).ok().as_ref().and_then(activity_level_value) else {
        return refusal(StatusCode::BAD_REQUEST, "activity-level-invalid");
    };
    if let Err(response) = activity_attendance(&machine, &headers).await { return response; }
    match activity_call(&machine, &headers, caduceus::HYALOS_LEVEL_SET, "activity-detail-set", json!({"level":level})).await {
        Ok(_) => activity_json(json!({"ok":true})),
        Err(response) => response,
    }
}

pub(super) async fn activity_clear(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    if !serde_json::from_slice::<Value>(&body).ok().is_some_and(|v| v.as_object().is_some_and(|v| v.is_empty())) {
        return refusal(StatusCode::BAD_REQUEST, "activity-clear-invalid");
    }
    if let Err(response) = activity_attendance(&machine, &headers).await { return response; }
    match activity_call(&machine, &headers, caduceus::HYALOS_CLEAR, "activity-clear", json!({})).await {
        Ok(value) => activity_json(json!({"ok":true,"deleted":value["deleted"].as_u64()})),
        Err(response) => response,
    }
}

pub(super) async fn pin_required_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct SudoModeInput {
    passwordless_sudo: bool,
}

pub(super) async fn sudo_mode_read(State(machine): State<Arc<Machine>>) -> Response {
    sudo_mode_reply(machine.client.request(Method::GET, caduceus::SUDO_MODE, None, &HeaderMap::new()).await)
}

pub(super) async fn sudo_mode_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    // Require a JSON object (Serde also accepts positional sequences for structs).
    if body.iter().copied().find(|byte| !byte.is_ascii_whitespace()) != Some(b'{') {
        return refusal(StatusCode::BAD_REQUEST, "noesis-sudo-mode-invalid");
    }
    let Ok(SudoModeInput { passwordless_sudo }) = serde_json::from_slice(&body) else {
        return refusal(StatusCode::BAD_REQUEST, "noesis-sudo-mode-invalid");
    };
    let payload = json!({"passwordless_sudo": passwordless_sudo}).to_string().into_bytes();
    sudo_mode_reply(machine.client.request(Method::POST, caduceus::SUDO_MODE, Some(payload), &headers).await)
}

fn sudo_mode_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "sudo-setting-unavailable"),
    }
}

pub(super) async fn ssh_status(State(machine): State<Arc<Machine>>) -> Response {
    ssh_readback(&machine).await
}

async fn ssh_readback(machine: &Machine) -> Response {
    let Ok(receipt) = machine.client.get(caduceus::SSH_STATUS).await else {
        return refusal(StatusCode::BAD_GATEWAY, "ssh-status-unavailable");
    };
    if receipt["ok"] != true {
        return refusal(StatusCode::BAD_GATEWAY, "ssh-status-unavailable");
    }
    let service = receipt.pointer("/readback/service/active").and_then(Value::as_bool);
    let password = match receipt.pointer("/readback/effective/PasswordAuthentication").and_then(Value::as_str) {
        Some("yes") => Some(true),
        Some("no") => Some(false),
        _ => None,
    };
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":true,"service":service,"password":password}))).into_response()
}

pub(super) async fn ssh_service_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    ssh_write(&machine, &headers, &body, caduceus::SSH_ON, caduceus::SSH_OFF).await
}

pub(super) async fn ssh_password_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    ssh_write(&machine, &headers, &body, caduceus::SSH_PASSWORD_ON, caduceus::SSH_PASSWORD_OFF).await
}

async fn ssh_write(machine: &Machine, headers: &HeaderMap, body: &[u8], on: &str, off: &str) -> Response {
    if !mutation_allowed(headers) {
        return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    if headers.get("x-noesis-admin-mode").is_none_or(|mode| mode != "1") {
        return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
    }
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Input { enabled: bool }
    let enabled = match serde_json::from_slice::<Input>(body) {
        Ok(input) if body.iter().copied().find(|byte| !byte.is_ascii_whitespace()) == Some(b'{') => input.enabled,
        _ => return refusal(StatusCode::BAD_REQUEST, "ssh-setting-invalid"),
    };
    // Keep validation and the upstream carrier bound to exactly one header of each kind.
    if ["x-caduceus-attendance", "x-caduceus-document"].into_iter()
        .any(|name| headers.get_all(name).iter().count() != 1) {
        return refusal(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
    }
    // The local staff socket can waive the PIN upstream. Require current browser attendance here.
    if let Err(response) = require_admin_attendance(machine, headers, "ssh-setting-unavailable").await {
        return response;
    }
    let Ok(reply) = machine.client.request(Method::POST, if enabled { on } else { off }, None, headers).await else {
        return refusal(StatusCode::SERVICE_UNAVAILABLE, "ssh-setting-unavailable");
    };
    if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
        && serde_json::from_slice::<Value>(&reply.bytes).ok().is_some_and(|receipt| matches!(
            caduceus::signal(&receipt, "").as_str(),
            "caduceus-attendance-not-current" | "caduceus-attendance-document-incarnation-mismatch"
                | "exousia-pin-required" | "caduceus-administrative-pin-required"
        )) {
        return refusal(reply.status, "noesis-admin-attendance-required");
    }
    if !reply.json().is_ok_and(|receipt| receipt["ok"] == true) {
        return refusal(StatusCode::BAD_GATEWAY, "ssh-setting-refused");
    }
    ssh_readback(machine).await
}

pub(super) async fn git_identity_read(State(machine): State<Arc<Machine>>) -> Response {
    git_identity_reply(machine.client.post_read_reply(caduceus::GIT_IDENTITY_READ, None).await)
}

pub(super) async fn git_identity_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    git_identity_reply(machine.client.request(Method::POST, caduceus::GIT_IDENTITY_SET, Some(body.to_vec()), &headers).await)
}

fn git_identity_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":"git-identity-unavailable"}))).into_response(),
    }
}

pub(super) async fn hermes_matrix_read(State(machine): State<Arc<Machine>>) -> Response {
    hermes_matrix_reply(machine.client.post_read_reply(caduceus::HERMES_MATRIX_READ, None).await)
}

#[derive(serde::Deserialize)]
struct HermesMatrixConnectInput {
    homeserver: Option<String>,
    #[serde(default, deserialize_with = "caduceus::Secret::present_string")]
    bot_username: Option<caduceus::Secret>,
    #[serde(default, deserialize_with = "caduceus::Secret::present_string")]
    bot_password: Option<caduceus::Secret>,
    #[serde(default, deserialize_with = "caduceus::Secret::present_string")]
    access_token: Option<caduceus::Secret>,
    allowed_users: Option<String>,
    allow_all_users: Option<bool>,
}

#[derive(serde::Serialize)]
struct HermesMatrixConnectPayload<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    homeserver: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bot_username: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bot_password: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    access_token: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    allowed_users: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    allow_all_users: Option<bool>,
}

#[derive(serde::Deserialize)]
struct HermesMatrixConnectReceipt {
    ok: bool,
    converged: Option<bool>,
    #[serde(default, rename = "first_missing_signal")]
    first_missing_signal: caduceus::SecretReceiptSignal,
    signal: Option<caduceus::Secret>,
}

pub(super) async fn hermes_matrix_connect(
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
    let input = caduceus::Secret::from_json_object::<HermesMatrixConnectInput>(&body);
    drop(body);
    let Some(input) = input else {
        return hermes_matrix_refusal(StatusCode::BAD_REQUEST, "hermes-matrix-request-invalid");
    };
    match stage(&machine).await {
        Ok(false) => (),
        Ok(true) => return hermes_matrix_refusal(StatusCode::LOCKED, "face-stage-vault"),
        Err(_) => return stage_unavailable(),
    }
    let homeserver = input.homeserver.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let bot_username = input.bot_username.as_ref().map(caduceus::Secret::as_str).map(str::trim).filter(|s| !s.is_empty());
    let bot_password = input.bot_password.as_ref().map(caduceus::Secret::as_str).filter(|s| !s.trim().is_empty());
    let access_token = input.access_token.as_ref().map(caduceus::Secret::as_str).filter(|s| !s.trim().is_empty());
    let allowed_users = input.allowed_users.as_deref().map(str::trim);
    let outgoing = HermesMatrixConnectPayload {
        homeserver,
        bot_username,
        bot_password,
        access_token,
        allowed_users,
        allow_all_users: input.allow_all_users,
    };
    let text_len = [homeserver, bot_username, bot_password, access_token, allowed_users]
        .into_iter().flatten().map(str::len).sum::<usize>();
    let payload = caduceus::Secret::json(&outgoing, 6 * text_len + 160);
    drop(input);
    let started = std::time::Instant::now();
    let Ok(reply) = machine.client.post_secret(caduceus::HERMES_MATRIX_CONNECT, payload, &headers).await else {
        eprintln!("noesis who=owner verb=POST target=hermes-matrix outcome=unavailable http_status=503 duration_ms={} signal=hermes-matrix-unavailable", started.elapsed().as_millis());
        return hermes_matrix_refusal(StatusCode::SERVICE_UNAVAILABLE, "hermes-matrix-unavailable");
    };
    let bytes = caduceus::Secret(reply.bytes);
    let receipt = serde_json::from_slice::<HermesMatrixConnectReceipt>(bytes.as_ref()).ok();
    if let Some(value) = receipt.as_ref().filter(|value| reply.status.is_success() && value.ok && value.converged != Some(false)) {
        eprintln!("noesis who=owner verb=POST target=hermes-matrix outcome=accepted http_status={} duration_ms={} signal=none", reply.status.as_u16(), started.elapsed().as_millis());
        return (reply.status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
            "ok": true,
            "converged": value.converged.unwrap_or(true),
            "first_missing_signal": null,
        }))).into_response();
    }
    let raw_signal = receipt.as_ref().and_then(|value| {
        value.first_missing_signal.resolve(value.signal.as_ref())
    });
    let (status, signal) = match raw_signal {
        Some(b"hermes-matrix-login-failed") => (
            if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::UNAUTHORIZED },
            "hermes-matrix-login-failed",
        ),
        _ if reply.status == StatusCode::LOCKED => (StatusCode::LOCKED, "face-stage-vault"),
        _ if reply.status.is_redirection() || (reply.status.is_success() && receipt.is_none()) => (StatusCode::BAD_GATEWAY, "hermes-matrix-reply-invalid"),
        _ => (
            if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY },
            "hermes-matrix-refused",
        ),
    };
    eprintln!("noesis who=owner verb=POST target=hermes-matrix outcome=refused http_status={} duration_ms={} signal={signal}", status.as_u16(), started.elapsed().as_millis());
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
        "ok": false,
        "first_missing_signal": signal,
        "signal": signal,
    }))).into_response()
}

fn hermes_matrix_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => hermes_matrix_refusal(StatusCode::SERVICE_UNAVAILABLE, "hermes-matrix-unavailable"),
    }
}

pub(super) fn hermes_matrix_refusal(status: StatusCode, signal: &str) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], refusal(status, signal)).into_response()
}

#[derive(serde::Deserialize)]
struct AdminPasswordInput {
    old_password: caduceus::Secret,
    new_password: caduceus::Secret,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminPasswordReceipt {
    ok: bool,
    changed: Option<bool>,
    converged: Option<bool>,
    #[serde(default, rename = "first_missing_signal")]
    first_missing_signal: caduceus::SecretReceiptSignal,
}

pub(super) async fn admin_password_write(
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
        return respond(reply.status, json!({"ok":true,"changed":value.changed,"first_missing_signal":null}));
    }

    // Project fixed words, not upstream diagnostics (which may echo input).
    let signal = receipt.as_ref().and_then(|value| value.first_missing_signal.resolve(None));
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

#[derive(serde::Deserialize)]
struct AdminPinInput {
    #[serde(rename = "currentPin")]
    current_pin: caduceus::Secret,
    #[serde(rename = "newPin")]
    new_pin: caduceus::Secret,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminPinReceipt {
    ok: bool,
    code: Option<caduceus::Secret>,
    #[serde(default, rename = "first_missing_signal")]
    first_missing_signal: caduceus::SecretReceiptSignal,
}

pub(super) async fn admin_pin_write(
    State(machine): State<Arc<Machine>>,
    headers: HeaderMap,
    body: Result<Bytes, axum::extract::rejection::BytesRejection>,
) -> Response {
    let respond = |status, value| (status, [(header::CACHE_CONTROL, "no-store")], Json(value)).into_response();
    let refuse = |status, signal: &'static str| respond(status, json!({"ok":false,"first_missing_signal":signal,"signal":signal}));
    if !mutation_allowed(&headers) {
        return refuse(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    if headers.get("x-noesis-admin-mode").is_none_or(|mode| mode != "1") {
        return refuse(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
    }
    let Some(attendance) = headers.get("x-caduceus-attendance").and_then(|v| v.to_str().ok()).filter(|v| !v.is_empty() && v.len() <= 512) else {
        return refuse(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
    };
    let Some(document_id) = headers.get("x-caduceus-document").and_then(|v| v.to_str().ok()).filter(|v| !v.is_empty() && v.len() <= 512) else {
        return refuse(StatusCode::FORBIDDEN, "noesis-admin-attendance-required");
    };
    let body = match body {
        Ok(body) => body,
        Err(rejection) => return refuse(rejection.status(), "admin-pin-request-invalid"),
    };
    let input = caduceus::Secret::from_json_object::<AdminPinInput>(&body);
    drop(body);
    let Some(input) = input else {
        return refuse(StatusCode::BAD_REQUEST, "admin-pin-fields-required");
    };
    let current_pin = input.current_pin.as_str();
    let new_pin = input.new_pin.as_str();
    if current_pin.is_empty() {
        return refuse(StatusCode::BAD_REQUEST, "exousia-pin-required");
    }
    if new_pin.is_empty() {
        return refuse(StatusCode::BAD_REQUEST, "exousia-pin-new-required");
    }
    if current_pin.len() > 512 || new_pin.len() > 512 {
        return refuse(StatusCode::BAD_REQUEST, "admin-pin-invalid");
    }

    let capacity = 6 * (attendance.len() + 2 * document_id.len() + current_pin.len() + new_pin.len()) + 160;
    let payload = caduceus::Secret::json(&BTreeMap::from([
        ("attendance", attendance),
        ("documentId", document_id),
        ("documentIncarnation", document_id),
        ("currentPin", current_pin),
        ("newPin", new_pin),
    ]), capacity);
    drop(input);
    let started = std::time::Instant::now();
    let Ok(reply) = machine.client.post_secret(caduceus::ADMIN_PIN_CHANGE, payload, &headers).await else {
        eprintln!("noesis who=owner verb=POST target=admin-pin outcome=unavailable http_status=503 duration_ms={} signal=admin-pin-unavailable", started.elapsed().as_millis());
        return refuse(StatusCode::SERVICE_UNAVAILABLE, "admin-pin-unavailable");
    };
    let bytes = caduceus::Secret(reply.bytes);
    let receipt = serde_json::from_slice::<AdminPinReceipt>(bytes.as_ref()).ok();
    if receipt.as_ref().is_some_and(|value| reply.status.is_success() && value.ok) {
        eprintln!("noesis who=owner verb=POST target=admin-pin outcome=accepted http_status={} duration_ms={} signal=none", reply.status.as_u16(), started.elapsed().as_millis());
        return respond(reply.status, json!({"ok":true,"first_missing_signal":null}));
    }

    // Project only fixed schema signal words; never echo upstream text or PIN bytes.
    let raw_signal = receipt.as_ref()
        .and_then(|value| value.first_missing_signal.resolve(value.code.as_ref()));
    let (status, signal) = match raw_signal {
        Some(b"exousia-pin-wrong") => (StatusCode::UNAUTHORIZED, "exousia-pin-wrong"),
        Some(b"exousia-pin-new-required") => (StatusCode::BAD_REQUEST, "exousia-pin-new-required"),
        Some(b"exousia-pin-required") => (StatusCode::BAD_REQUEST, "exousia-pin-required"),
        Some(b"caduceus-attendance-not-current") => (
            if reply.status == StatusCode::UNAUTHORIZED { reply.status } else { StatusCode::FORBIDDEN },
            "caduceus-attendance-not-current",
        ),
        Some(b"caduceus-attendance-document-incarnation-mismatch") => (StatusCode::FORBIDDEN, "caduceus-attendance-document-incarnation-mismatch"),
        Some(b"caduceus-attendance-documentId-missing"
            | b"caduceus-attendance-documentIncarnation-missing"
            | b"caduceus-attendance-attendance-missing") => (StatusCode::FORBIDDEN, "noesis-admin-attendance-required"),
        Some(b"exousia-pin-not-yet-provisioned") => (StatusCode::CONFLICT, "exousia-pin-not-yet-provisioned"),
        Some(b"exousia-config-unreadable") => (StatusCode::SERVICE_UNAVAILABLE, "exousia-config-unreadable"),
        Some(b"caduceus-attendance-unavailable") => (StatusCode::SERVICE_UNAVAILABLE, "caduceus-attendance-unavailable"),
        Some(b"caduceus-attendance-change-failed") => (StatusCode::INTERNAL_SERVER_ERROR, "caduceus-attendance-change-failed"),
        Some(b"caduceus-blocking-task-join-failed") => (StatusCode::INTERNAL_SERVER_ERROR, "caduceus-blocking-task-join-failed"),
        _ if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) => (reply.status, "noesis-admin-attendance-required"),
        _ if reply.status == StatusCode::LOCKED => (reply.status, "face-stage-vault"),
        _ if reply.status.is_redirection() || (reply.status.is_success() && receipt.is_none()) => (StatusCode::BAD_GATEWAY, "admin-pin-reply-invalid"),
        _ => (if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY }, "admin-pin-refused"),
    };
    eprintln!("noesis who=owner verb=POST target=admin-pin outcome=refused http_status={} duration_ms={} signal={signal}", status.as_u16(), started.elapsed().as_millis());
    refuse(status, signal)
}

pub(super) async fn hermes_matrix_explain(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "homesi/matrix.md").await;
    page(ui::hermes_matrix_explain_fragment(Some(url.as_deref())), StatusCode::OK)
}
