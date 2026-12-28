use axum::{
    body::Bytes,
    extract::{MatchedPath, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::Arc};

use crate::{caduceus, living::Machine};

use super::common::refusal;

use caduceus::{SUNSHINE_PAIR as PAIR, SUNSHINE_STATUS as STATUS, SUNSHINE_UNPAIR as UNPAIR};

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    password: Option<caduceus::Secret>,
    pin: Option<caduceus::Secret>,
    name: Option<String>,
    pairing_id: Option<String>,
    uuid: Option<String>,
}

pub(super) async fn proxy(
    State(machine): State<Arc<Machine>>,
    route: MatchedPath,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let target = match route.as_str() {
        "/sunshine/status" => STATUS,
        "/sunshine/pair" => PAIR,
        "/sunshine/unpair" => UNPAIR,
        _ => return refusal(StatusCode::NOT_FOUND, "sunshine-request-invalid"),
    };
    let input = if target == STATUS && body.is_empty() {
        Some(Input::default())
    } else {
        caduceus::Secret::from_json_object::<Input>(&body)
    };
    drop(body);
    let Some(input) = input else {
        return refusal(StatusCode::BAD_REQUEST, "sunshine-request-invalid");
    };
    let mut fields = BTreeMap::new();
    let password = input.password.as_ref().map(caduceus::Secret::as_str).filter(|s| !s.is_empty());
    let pin = input.pin.as_ref().map(caduceus::Secret::as_str);
    if let Some(password) = password { fields.insert("password", password); }
    match target {
        PAIR => {
            let Some(pin) = pin.filter(|pin| pin.len() == 4 && pin.bytes().all(|b| b.is_ascii_digit())) else {
                return refusal(StatusCode::BAD_REQUEST, "sunshine-pin-invalid");
            };
            fields.insert("pin", pin);
            if let Some(name) = input.name.as_deref() { fields.insert("name", name); }
            if let Some(id) = input.pairing_id.as_deref() { fields.insert("pairing_id", id); }
        }
        UNPAIR => {
            let Some(uuid) = input.uuid.as_deref().filter(|s| !s.trim().is_empty()) else {
                return refusal(StatusCode::BAD_REQUEST, "sunshine-uuid-required");
            };
            fields.insert("uuid", uuid);
        }
        _ => (),
    }
    let capacity = 96 + 6 * fields.values().map(|s| s.len()).sum::<usize>();
    let payload = caduceus::Secret::json(&fields, capacity);
    let Ok(reply) = machine.client.post_secret(target, payload, &headers).await else {
        return refusal(StatusCode::SERVICE_UNAVAILABLE, "sunshine-unavailable");
    };
    let bytes = caduceus::Secret(reply.bytes);
    let Ok(value) = serde_json::from_slice::<Value>(bytes.as_ref()) else {
        return refusal(StatusCode::BAD_GATEWAY, "sunshine-reply-invalid");
    };
    let upstream_signal = ["firstMissingSignal", "first_missing_signal", "signal"]
        .into_iter().filter_map(|key| value.get(key).and_then(Value::as_str))
        .find(|word| !word.is_empty() && *word != "none");
    let signal = match upstream_signal {
        Some("caduceus-administrative-pin-required" | "caduceus-administrative-pin-invalid"
            | "exousia-pin-required" | "exousia-pin-wrong" | "caduceus-attendance-not-current") => {
            return refusal(if reply.status == StatusCode::UNAUTHORIZED { reply.status } else { StatusCode::FORBIDDEN },
                "noesis-admin-attendance-required");
        }
        Some(word @ ("sunshine-service-inactive" | "sunshine-unreachable" | "sunshine-auth-required"
            | "sunshine-request-failed" | "sunshine-pin-invalid" | "sunshine-no-pending-pairing"
            | "sunshine-multiple-pending-pairings" | "sunshine-pair-rejected" | "sunshine-uuid-required"
            | "sunshine-unpair-rejected")) => word,
        _ => "sunshine-request-failed",
    };
    let ok = reply.status.is_success() && value["ok"] == true && value["converged"] != false
        && upstream_signal.is_none();
    if ok && ((target == PAIR && value["paired"] != true) || (target == UNPAIR && value["unpaired"] != true)) {
        return refusal(StatusCode::BAD_GATEWAY, "sunshine-reply-invalid");
    }
    let clean = |v: &Value| v.as_str().filter(|s| {
        !password.is_some_and(|password| s.contains(password))
            && !pin.is_some_and(|pin| !pin.is_empty() && s.contains(pin))
    }).map(str::to_owned);
    let mut output = json!({"ok": ok, "firstMissingSignal": if ok { "none" } else { signal }});
    match target {
        STATUS => {
            if let Some(running) = value["running"].as_bool() { output["running"] = json!(running); }
            output["auth_required"] = json!(signal == "sunshine-auth-required");
            if ok {
                let (Some(pending), Some(clients), Some(_)) = (value["pending_pairings"].as_array(),
                    value["paired_clients"].as_array(), value["running"].as_bool()) else {
                    return refusal(StatusCode::BAD_GATEWAY, "sunshine-reply-invalid");
                };
                output["pending_pairings"] = json!(pending.iter().filter_map(|row| {
                    Some(json!({"id": clean(&row["id"])?}))
                }).collect::<Vec<_>>());
                output["paired_clients"] = json!(clients.iter().filter_map(|row| {
                    Some(json!({"uuid": clean(&row["uuid"])?, "name": clean(&row["name"])?}))
                }).collect::<Vec<_>>());
            }
        }
        PAIR => {
            output["paired"] = json!(ok && value["paired"] == true);
            if let Some(name) = clean(&value["name"]) { output["name"] = json!(name); }
            if let Some(id) = clean(&value["pairing_id"]) { output["pairing_id"] = json!(id); }
        }
        UNPAIR => {
            output["unpaired"] = json!(ok && value["unpaired"] == true);
            if let Some(uuid) = clean(&value["uuid"]) { output["uuid"] = json!(uuid); }
        }
        _ => (),
    }
    let status = if reply.status.is_redirection() { StatusCode::BAD_GATEWAY } else { reply.status };
    (status, [(header::CACHE_CONTROL, "no-store")], Json(output)).into_response()
}
