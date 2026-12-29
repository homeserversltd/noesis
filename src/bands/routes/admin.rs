use crate::{caduceus, ui, living::Machine};
use axum::{
    body::Bytes,
    extract::State,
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
    #[serde(rename = "firstMissingSignal", alias = "first_missing_signal")]
    first_missing_signal: Option<caduceus::Secret>,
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
            "firstMissingSignal": null,
        }))).into_response();
    }
    let raw_signal = receipt.as_ref().and_then(|value| {
        [value.first_missing_signal.as_ref(), value.signal.as_ref()]
            .into_iter()
            .flatten()
            .map(caduceus::Secret::as_ref)
            .find(|s| !s.is_empty() && *s != b"none")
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
        "firstMissingSignal": signal,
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

#[derive(serde::Deserialize)]
struct AdminPinInput {
    #[serde(rename = "currentPin", alias = "current_pin")]
    current_pin: caduceus::Secret,
    #[serde(rename = "newPin", alias = "new_pin")]
    new_pin: caduceus::Secret,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminPinReceipt {
    ok: bool,
    code: Option<caduceus::Secret>,
    first_missing_signal: Option<caduceus::Secret>,
}

pub(super) async fn admin_pin_write(
    State(machine): State<Arc<Machine>>,
    headers: HeaderMap,
    body: Result<Bytes, axum::extract::rejection::BytesRejection>,
) -> Response {
    let respond = |status, value| (status, [(header::CACHE_CONTROL, "no-store")], Json(value)).into_response();
    let refuse = |status, signal: &'static str| respond(status, json!({"ok":false,"firstMissingSignal":signal,"signal":signal}));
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
        return respond(reply.status, json!({"ok":true,"firstMissingSignal":"none"}));
    }

    // Project only fixed schema signal words; never echo upstream text or PIN bytes.
    let raw_signal = receipt.as_ref()
        .and_then(|value| value.first_missing_signal.as_ref().or(value.code.as_ref()))
        .map(caduceus::Secret::as_ref)
        .filter(|s| !s.is_empty() && *s != b"none");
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
