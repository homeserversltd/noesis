use crate::{caduceus, living::Machine};
use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use std::sync::Arc;
use serde_json::{json, Value};
use super::common::{mutation_allowed, refusal};
use super::portals::manual_page_url;

async fn memory_proxy(machine: &Machine, method: Method, path: &str, body: Option<Vec<u8>>, headers: &HeaderMap) -> Response {
    memory_reply(machine.client.request(method, path, body, headers).await)
}

fn memory_reply(result: Result<caduceus::Reply, String>) -> Response {
    match result {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":"memory-unavailable"}))).into_response(),
    }
}

pub(super) async fn memory_hermes_checkin_read(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    memory_proxy(&machine, Method::POST, caduceus::HERMES_CHECKIN_SCHEDULE, Some(b"{}".to_vec()), &headers).await
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct CheckinChange {
    enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    frequency: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    days: Option<Vec<u8>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    day_of_month: Option<u8>,
}

pub(super) async fn memory_hermes_checkin_set(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    let change = (body.iter().copied().find(|byte| !byte.is_ascii_whitespace()) == Some(b'{'))
        .then(|| serde_json::from_slice::<CheckinChange>(&body).ok()).flatten();
    let Some(change) = change else {
        return refusal(StatusCode::BAD_REQUEST, "hermes-checkin-invalid-schedule");
    };
    // Relay only schedule fields; the upstream administrative door admits attendance.
    let Ok(body) = serde_json::to_vec(&change) else {
        return refusal(StatusCode::BAD_REQUEST, "hermes-checkin-invalid-schedule");
    };
    memory_proxy(&machine, Method::POST, caduceus::HERMES_CHECKIN_SCHEDULE, Some(body), &headers).await
}

pub(super) async fn memory_hermes_kanban_manager_read(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    memory_proxy(&machine, Method::POST, caduceus::HERMES_KANBAN_MANAGER, Some(json!({}).to_string().into_bytes()), &headers).await
}

pub(super) async fn memory_hermes_kanban_manager_set(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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

pub(super) async fn memory_hermes_local_brain_read(State(machine): State<Arc<Machine>>) -> Response {
    memory_reply(machine.client.post_read_reply(caduceus::HERMES_LOCAL_BRAIN_READ, None).await)
}

pub(super) async fn memory_hermes_local_brain_set(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return ([(header::CACHE_CONTROL, "no-store")], refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required")).into_response();
    }
    let result = machine.client.request(Method::POST, caduceus::HERMES_LOCAL_BRAIN_SET, Some(body.to_vec()), &headers).await;
    if result.as_ref().is_ok_and(|reply| reply.json().is_ok_and(|value| value["ok"].as_bool() == Some(true))) {
        machine.refresh_indicators();
    }
    memory_reply(result)
}

pub(super) async fn memory_read(machine: &Machine, kind: &str) -> Response {
    if kind == "config" {
        return memory_proxy(machine, Method::POST, caduceus::LOCAL_AI_CONFIG,
            Some(json!({"path":"local_ai"}).to_string().into_bytes()), &HeaderMap::new()).await;
    }
    if kind == "schema" {
        return match machine.client.seat_value(caduceus::LOCAL_AI_SCHEMA).await {
            Ok(seat) => ([(header::CACHE_CONTROL, "no-store")], Json(seat)).into_response(),
            Err(_) => (
                StatusCode::SERVICE_UNAVAILABLE,
                [(header::CACHE_CONTROL, "no-store")],
                Json(json!({"ok":false,"signal":"memory-schema-unavailable"})),
            ).into_response(),
        };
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

pub(super) async fn memory_slot(State(machine): State<Arc<Machine>>, Path(slot): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    if !matches!(slot.as_str(), "brain" | "embed" | "ear" | "rerank" | "eye" | "mouth") { return refusal(StatusCode::NOT_FOUND, "memory-slot-unavailable"); }
    memory_proxy(&machine, Method::PUT, &format!("{}/{slot}", caduceus::LOCAL_AI_SLOT), Some(body.to_vec()), &headers).await
}

pub(super) async fn memory_nap(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let body = if body.is_empty() { br#"{"payload":{}}"#.to_vec() } else { body.to_vec() };
    memory_proxy(&machine, Method::POST, caduceus::LOCAL_AI_NAP, Some(body), &headers).await
}

pub(super) async fn memory_nap_toggle(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    memory_proxy(&machine, Method::PUT, caduceus::LOCAL_AI_NAP, Some(body.to_vec()), &headers).await
}

pub(super) async fn nap_guide(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "homesi/nap-and-dream.md").await;
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({"url": url}))).into_response()
}
