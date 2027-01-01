use crate::caduceus;
use axum::{http::{header, HeaderMap, StatusCode}, response::{IntoResponse, Response}, Json};
use serde_json::{json, Value};

pub(super) fn action_result(reply: Result<caduceus::Reply, String>, invalid: &str) -> Result<Value, (StatusCode, String)> {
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

pub(super) fn action_receipt(status: StatusCode, signal: Option<&str>) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
        "ok": signal.is_none(), "first_missing_signal": signal,
    }))).into_response()
}

pub(crate) fn mutation_allowed(headers: &HeaderMap) -> bool {
    // The browser marks an intentional JSON action. Cross-site HTML forms cannot.
    headers.get("x-noesis-action").is_some_and(|value| value == "1")
        && headers.get("sec-fetch-site").is_none_or(|value| value == "same-origin")
        && headers.get(header::CONTENT_TYPE).is_some_and(|value| value.as_bytes().starts_with(b"application/json"))
}

pub(super) fn refusal(status: StatusCode, signal: &str) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":signal}))).into_response()
}
