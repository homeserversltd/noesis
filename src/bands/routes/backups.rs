use crate::{caduceus, living::Machine};
use axum::{
    body::Bytes,
    extract::State,
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use std::sync::Arc;
use serde_json::{json, Value};
use super::common::{mutation_allowed, refusal};

fn drive_action_allowed(headers: &HeaderMap) -> bool {
    mutation_allowed(headers)
        && headers.get("x-noesis-admin-mode").is_some_and(|value| value == "1")
}

pub(super) async fn drive_census(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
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

pub(super) async fn drive_add(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DRIVE_ADD, &headers, body, false).await
}

pub(super) async fn drive_remove(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DRIVE_REMOVE, &headers, body, false).await
}

pub(super) async fn drive_health(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DISK_HEALTH, &headers, body, false).await
}

pub(super) async fn drive_wipe(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::DISK_WIPE, &headers, body, true).await
}

pub(super) async fn drive_sync(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_plain_action(&machine, caduceus::BACKUP_DRIVE_SYNC, &headers, body, false).await
}

pub(super) async fn drive_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    backup_drive_unlock(State(machine), headers, body).await
}

pub(super) async fn drive_eject(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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
    let signal = if ok { None } else {
        Some(match caduceus::first_missing_signal(&receipt) {
            Some("skeleton-key-mismatch") => "skeleton-key-mismatch",
            Some("exousia-pin-required") => "exousia-pin-required",
            Some("exousia-pin-wrong") => "exousia-pin-wrong",
            Some("caduceus-attendance-not-current") => "caduceus-attendance-not-current",
            _ => "drive-request-refused",
        })
    };
    let mut result = json!({"ok":ok, "first_missing_signal":signal});
    for key in ["matched", "converged", "keyStored", "legit"] {
        if let Some(value) = receipt.get(key).and_then(Value::as_bool) { result[key] = Value::Bool(value); }
    }
    (reply.status, [(header::CACHE_CONTROL, "no-store")], Json(result)).into_response()
}

pub(super) async fn drive_format(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_secret_action(&machine, caduceus::BACKUP_DRIVE_FORMAT, &headers, body).await
}

pub(super) async fn drive_skeleton_verify(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    drive_secret_action(&machine, caduceus::SKELETON_VERIFY, &headers, body).await
}

pub(super) async fn backup_drive_card(State(machine): State<Arc<Machine>>) -> Response {
    backup_get(&machine, caduceus::BACKUP_DRIVE_CARD, "backup-drive-unavailable").await
}

pub(super) async fn backup_drive_verify(State(machine): State<Arc<Machine>>) -> Response {
    backup_get(&machine, caduceus::BACKUP_DRIVE_VERIFY, "backup-drive-unavailable").await
}

pub(super) async fn backup_drive_eject(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    let respond = |status, ok, signal| (status, [(header::CACHE_CONTROL, "no-store")],
        Json(json!({"ok":ok, "first_missing_signal":signal}))).into_response();
    if !mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return respond(StatusCode::FORBIDDEN, false, Some("noesis-admin-attendance-required"));
    }
    let Ok(reply) = machine.client.request(Method::POST, caduceus::BACKUP_DRIVE_EJECT, Some(body.to_vec()), &headers).await else {
        return respond(StatusCode::SERVICE_UNAVAILABLE, false, Some("backup-drive-eject-unavailable"));
    };
    let Ok(receipt) = serde_json::from_slice::<Value>(&reply.bytes) else {
        return respond(StatusCode::BAD_GATEWAY, false, Some("backup-drive-eject-unavailable"));
    };
    let ok = reply.status.is_success() && receipt.get("ok").and_then(Value::as_bool) == Some(true)
        && receipt.get("converged").and_then(Value::as_bool) != Some(false);
    let signal = if ok { None } else {
        Some(match caduceus::first_missing_signal(&receipt) {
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
            _ => "backup-drive-eject-unavailable",
        })
    };
    respond(reply.status, ok, signal)
}

pub(super) async fn backup_drive_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    let respond = |status, ok, signal| (status, [(header::CACHE_CONTROL, "no-store")],
        Json(json!({"ok":ok, "first_missing_signal":signal}))).into_response();
    if !mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return respond(StatusCode::FORBIDDEN, false, Some("noesis-admin-attendance-required"));
    }
    let payload = caduceus::Secret(body.to_vec());
    drop(body);
    let Ok(reply) = machine.client.post_secret(caduceus::BACKUP_DRIVE_UNLOCK, payload, &headers).await else {
        return respond(StatusCode::SERVICE_UNAVAILABLE, false, Some("backup-drive-unavailable"));
    };
    #[derive(serde::Deserialize)]
    struct Receipt {
        ok: bool,
        converged: Option<bool>,
        #[serde(default, rename = "first_missing_signal")]
        first_missing_signal: caduceus::SecretReceiptSignal,
        #[serde(default, rename = "firstMissingSignal")]
        legacy_signal: caduceus::SecretReceiptSignal,
    }
    // Never reflect untrusted upstream bytes: even a refusal could echo a secret.
    let bytes = caduceus::Secret(reply.bytes);
    let Ok(receipt) = serde_json::from_slice::<Receipt>(bytes.as_ref()) else {
        return respond(StatusCode::BAD_GATEWAY, false, Some("backup-drive-reply-invalid"));
    };
    let ok = reply.status.is_success() && receipt.ok && receipt.converged != Some(false);
    let signal = if ok { None } else {
        Some(match receipt.first_missing_signal.resolve(&receipt.legacy_signal, None) {
            Some(b"backup-drive-passphrase-required") => "backup-drive-passphrase-required",
            Some(b"backup-drive-passphrase-wrong") => "backup-drive-passphrase-wrong",
            Some(b"backup-drive-absent") => "backup-drive-absent",
            Some(b"backup-drive-choice-required") => "backup-drive-choice-required",
            Some(b"caduceus-administrative-pin-required") => "caduceus-administrative-pin-required",
            Some(b"caduceus-administrative-pin-invalid") => "caduceus-administrative-pin-invalid",
            Some(b"exousia-pin-required") => "exousia-pin-required",
            Some(b"caduceus-attendance-not-current") => "caduceus-attendance-not-current",
            _ => "backup-drive-unlock-refused",
        })
    };
    respond(reply.status, ok, signal)
}

pub(super) async fn backup_last_copy(State(machine): State<Arc<Machine>>) -> Response {
    backup_get(&machine, caduceus::BOX_SYNC_LAST_COPY, "backup-last-copy-unavailable").await
}

async fn backup_get(machine: &Machine, path: &'static str, unavailable: &str) -> Response {
    match machine.client.request(Method::GET, path, None, &HeaderMap::new()).await {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, unavailable),
    }
}

pub(super) async fn backup_post(machine: &Machine, path: &'static str, headers: &HeaderMap, body: Bytes) -> Response {
    // The shared folders door can also save. Caduceus alone judges attendance
    // and owns the selection, copy, link, and their deeds.
    if path != caduceus::BACKUP_LOCAL_FOLDERS && !mutation_allowed(headers) {
        return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    let result = if path == caduceus::BACKUP_BOX_SYNC_LINK {
        let payload = caduceus::Secret(body.to_vec());
        drop(body);
        machine.client.post_secret(path, payload, headers).await
    } else {
        let body = (!body.is_empty()).then(|| body.to_vec());
        machine.client.request(Method::POST, path, body, headers).await
    };
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "backup-request-unavailable"),
    }
}
