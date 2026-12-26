use crate::{caduceus, living::Machine};
use axum::{
    body::Bytes,
    extract::State,
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
};
use std::{collections::BTreeMap, sync::Arc};
use serde_json::Value;
use super::common::{mutation_allowed, refusal};

pub(super) async fn wifi_read(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::WIFI_RADIO_READ, None, &headers).await
}

pub(super) async fn wifi_status(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::WIFI_STATUS, None, &headers).await
}

pub(super) async fn wifi_saved(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::WIFI_SAVED, None, &headers).await
}

pub(super) async fn wifi_scan(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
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

pub(super) async fn wifi_connect(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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

pub(super) async fn wifi_disconnect(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    wifi_payload(&machine, &headers, body, caduceus::WIFI_DISCONNECT, "interface").await
}

pub(super) async fn wifi_forget(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    wifi_payload(&machine, &headers, body, caduceus::WIFI_FORGET, "uuid").await
}

pub(super) async fn bluetooth_read(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    wifi_proxy(&machine, caduceus::BLUETOOTH_RADIO_READ, None, &headers).await
}

pub(super) async fn bluetooth_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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

pub(super) async fn wifi_write(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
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

async fn wifi_proxy(machine: &Machine, path: &str, body: Option<Vec<u8>>, headers: &HeaderMap) -> Response {
    wifi_reply(machine.client.request(Method::POST, path, body, headers).await)
}

fn wifi_reply(reply: Result<caduceus::Reply, String>) -> Response {
    match reply {
        Ok(reply) => (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response(),
        Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "wifi-unavailable"),
    }
}
