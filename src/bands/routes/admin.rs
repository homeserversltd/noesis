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

pub(super) async fn hermes_matrix_explain(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "homesi/matrix.md").await;
    page(ui::hermes_matrix_explain_fragment(Some(url.as_deref())), StatusCode::OK)
}
