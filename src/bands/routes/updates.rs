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
use super::gate::{stage, vault_stage_refusal};
use super::common::{mutation_allowed, refusal};
use super::portals::manual_page_url;

pub(super) async fn interactables(State(machine): State<Arc<Machine>>) -> Response {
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

pub(super) async fn update_read(machine: &Machine, path: &str) -> Response {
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
    let accepted = result.as_ref().is_ok_and(|reply| reply.json().is_ok());
    if accepted {
        machine.refresh_notifications();
    }
    if let (Ok(reply), Some(site)) = (&result, match path {
        caduceus::UPDATE_NOW => Some("update-run"),
        caduceus::UPDATE_CHECK => Some("update-check"),
        _ => None,
    }) {
        crate::faults::observe_service(site, reply.status, accepted);
    }
    let outcome = result.as_ref().map(|reply| reply.status.as_str()).unwrap_or("unavailable");
    eprintln!("noesis who=owner verb=POST target={path} outcome={outcome} duration_ms={}", started.elapsed().as_millis());
    update_reply(result)
}

pub(super) async fn update_now(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    update_post(&machine, caduceus::UPDATE_NOW, None, &headers).await
}

pub(super) async fn update_check(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    update_post(&machine, caduceus::UPDATE_CHECK, None, &headers).await
}

pub(super) async fn update_module_set(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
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

pub(super) async fn update_service_toggle(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    update_post(&machine, caduceus::UPDATE_SERVICE_TOGGLE, Some(body.to_vec()), &headers).await
}

pub(super) async fn update_module_mode_read(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    if !serde_json::from_slice::<serde_json::Map<String, Value>>(&body).is_ok_and(|payload| payload.is_empty()) {
        return refusal(StatusCode::BAD_REQUEST, "update-module-mode-invalid");
    }
    if let Some(response) = vault_stage_refusal(stage(&machine).await) { return response; }
    update_reply(machine.client.request(Method::POST, caduceus::UPDATE_MODULE_MODE_READ, Some(b"{}".to_vec()), &headers).await)
}

pub(super) async fn update_module_mode_set(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let valid = serde_json::from_slice::<serde_json::Map<String, Value>>(&body).is_ok_and(|payload| {
        payload.len() == 2
            && payload.get("module").and_then(Value::as_str).is_some_and(|module| !module.is_empty())
            && matches!(payload.get("mode").and_then(Value::as_str), Some("safe" | "developer"))
    });
    if !valid { return refusal(StatusCode::BAD_REQUEST, "update-module-mode-invalid"); }
    if let Some(response) = vault_stage_refusal(stage(&machine).await) { return response; }
    update_post(&machine, caduceus::UPDATE_MODULE_MODE_SET, Some(body.to_vec()), &headers).await
}

pub(super) async fn update_schedule(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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

pub(super) async fn interactable_action(State(machine): State<Arc<Machine>>, Path((id, action)): Path<(String, String)>, headers: HeaderMap) -> Response {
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
            if reply.json().is_ok() { machine.refresh_notifications(); }
            eprintln!("noesis who=owner verb={} target={} outcome={} duration_ms={}", action, path, reply.status.as_u16(), started.elapsed().as_millis());
            (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
        }
        Err(_) => {
            eprintln!("noesis who=owner verb={} target={} outcome=unavailable duration_ms={}", action, path, started.elapsed().as_millis());
            refusal(StatusCode::SERVICE_UNAVAILABLE, "updates-unavailable")
        }
    }
}

pub(super) async fn update_mode_guide(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "how/update-modes.md").await;
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({"url": url}))).into_response()
}
