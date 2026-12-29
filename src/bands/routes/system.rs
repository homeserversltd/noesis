use crate::{caduceus, living::Machine};
use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use std::{collections::BTreeMap, sync::Arc};
use serde_json::{json, Value};
use super::common::{action_result, action_receipt, mutation_allowed, refusal};

pub(super) async fn restartable(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    let reply = machine.client.request(Method::GET, caduceus::RESTARTABLE, None, &headers).await;
    match action_result(reply, "caduceus-restart-reply-invalid") {
        Ok(mut value) if value["restartable"].is_array() => (
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({"ok": true, "restartable": value["restartable"].take()})),
        ).into_response(),
        Ok(_) => action_receipt(StatusCode::BAD_GATEWAY, Some("caduceus-restartable-reply-invalid")),
        Err((status, signal)) => action_receipt(status, Some(&signal)),
    }
}

pub(super) async fn restart_listed(State(machine): State<Arc<Machine>>, Path(name): Path<String>, headers: HeaderMap) -> Response {
    let started = std::time::Instant::now();
    // The name travels as JSON to the fixed door, never as a unit or command.
    let payload = json!({"name": name}).to_string().into_bytes();
    let reply = machine.client.request(Method::POST, caduceus::RESTART_ONE_LISTED, Some(payload), &headers).await;
    let (status, signal) = match action_result(reply, "caduceus-restart-reply-invalid") {
        Ok(_) => (StatusCode::OK, None),
        Err((status, signal)) => (status, Some(signal)),
    };
    eprintln!("noesis who=owner verb=POST target=appliance/restartable-services/restart-one-listed-face-or-guest-service-by-its-restartable-name outcome={} duration_ms={}",
        status.as_u16(), started.elapsed().as_millis());
    action_receipt(status, signal.as_deref())
}

pub(super) async fn power_reboot(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    host_power(&machine, caduceus::POWER_REBOOT, &headers).await
}

pub(super) async fn power_shutdown(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    host_power(&machine, caduceus::POWER_POWEROFF, &headers).await
}

async fn host_power(machine: &Machine, path: &'static str, headers: &HeaderMap) -> Response {
    if !mutation_allowed(headers) {
        return action_receipt(StatusCode::FORBIDDEN, Some("noesis-same-origin-action-required"));
    }
    let started = std::time::Instant::now();
    // Caduceus owns attendance and the deed. Noesis supplies only the fixed JSON ask.
    let reply = machine.client.request(Method::POST, path, Some(b"{}".to_vec()), headers).await;
    let (status, signal) = match action_result(reply, "caduceus-power-reply-invalid") {
        Ok(_) => (StatusCode::OK, None),
        Err((status, signal)) => (status, Some(signal)),
    };
    eprintln!("noesis who=owner verb=POST target={} outcome={} http_status={} duration_ms={}",
        path, if signal.is_none() { "accepted" } else { "refused" }, status.as_u16(), started.elapsed().as_millis());
    action_receipt(status, signal.as_deref())
}

pub(super) async fn speed_test(State(machine): State<Arc<Machine>>, headers: HeaderMap) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let reply = match machine.client.request(
        Method::POST, caduceus::BANDWIDTH_MEASURE, Some(b"{}".to_vec()), &headers,
    ).await {
        Ok(reply) => reply,
        Err(_) => return (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({"message":"Speed test could not run. Please try again."})),
        ).into_response(),
    };
    if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
        return refusal(reply.status, "noesis-admin-attendance-required");
    }
    let result = reply.json().ok().and_then(|value| {
        if value.get("ok").and_then(|v| v.as_bool()) != Some(true) { return None; }
        let number = |key: &str| value.get(key).and_then(|v| v.as_f64()).filter(|n| n.is_finite());
        Some(json!({
            "download": number("download")?,
            "upload": number("upload")?,
            "latency": number("latency")?,
        }))
    });
    match result {
        Some(value) => (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(value)).into_response(),
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({"message":"Speed test could not run. Please try again."})),
        ).into_response(),
    }
}

fn power_panel(sample: &Value) -> Result<Value, &'static str> {
    let power = sample.get("power").filter(|v| v.is_object()).ok_or("power unavailable")?;
    Ok(json!({
        "watts": power.get("calibratedWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "ts": power.get("ts").filter(|v| !v.is_null()).or_else(|| sample.get("ts")),
        "rawWatts": power.get("watts").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "cpuWatts": power.get("calibratedCpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "rawCpuWatts": power.get("cpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "gpuWatts": power.get("calibratedGpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "rawGpuWatts": power.get("gpuWatts").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "gpuDevices": power.get("gpuDevices").filter(|v| v.is_array()).cloned().unwrap_or_else(|| json!([])),
        "gpuCalibration": power.get("gpuCalibration").filter(|v| v.is_object()).cloned(),
        "average5": power.pointer("/calibratedAverages/5s").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "average30": power.pointer("/calibratedAverages/30s").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "average60": power.pointer("/calibratedAverages/60s").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "factor": power.pointer("/calibration/factor").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "default": power.pointer("/calibration/default").and_then(Value::as_f64).filter(|v| v.is_finite()),
        "processor": power.pointer("/calibration/processor").and_then(Value::as_str),
        "known": power.pointer("/calibration/known").and_then(Value::as_bool),
        "overridden": power.pointer("/calibration/overridden").and_then(Value::as_bool),
        "minimum": power.pointer("/calibration/minimum"), "maximum": power.pointer("/calibration/maximum")
    }))
}

pub(super) async fn indicator_panels(State(machine): State<Arc<Machine>>, Query(query): Query<BTreeMap<String, String>>) -> Response {
    if query.get("kind").is_some_and(|kind| kind == "internet") {
        return match machine.refresh_internet().await {
            Ok(internet) => (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(json!({"internet": internet}))).into_response(),
            Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Unavailable. Please try again."}))).into_response(),
        };
    }
    let result = async {
        let sample = machine.client.post_read(caduceus::STATS, None).await?;
        if query.get("kind").is_some_and(|kind| kind == "update") {
            return Ok(json!({"update": sample.get("update")}));
        }
        let power = power_panel(&sample)?;
        if query.get("kind").is_some_and(|kind| kind == "power") {
            return Ok(json!({"power": power}));
        }
        let internet = sample.get("internet").filter(|v| v.is_object()).ok_or("internet unavailable")?;
        let services = sample.get("services").filter(|v| v.is_object()).ok_or("services unavailable")?;
        let rows = services.get("rows").and_then(|v| v.as_array()).ok_or("services unavailable")?;
        let snapshot = machine.snapshot();
        let portal_description = |name: &str| {
            snapshot.portals.available.then(|| snapshot.portals.rows.iter()
                .find(|portal| portal.entry.name == name)
                .map(|portal| portal.entry.description.as_str())
                .filter(|description| !description.is_empty())).flatten()
        };
        let rows: Vec<_> = rows.iter().map(|row| {
            let name = row.get("name").and_then(|v| v.as_str()).ok_or("services unavailable")?;
            let status = row.get("status").and_then(|v| v.as_str()).ok_or("services unavailable")?;
            let mut projected = json!({"name": name, "status": status});
            if let Some(description) = portal_description(name) {
                projected["description"] = json!(description);
            }
            if let Some(port) = row.get("port").and_then(Value::as_u64)
                .and_then(|port| u16::try_from(port).ok()).filter(|&port| port != 0) {
                projected["port"] = json!(port);
            }
            for key in ["path", "slot", "model", "role"] {
                if let Some(text) = row.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    projected[key] = json!(text);
                }
            }
            if let Some(lan) = row.get("lan").and_then(Value::as_bool) {
                projected["lan"] = json!(lan);
            }
            Ok::<_, &str>(projected)
        }).collect::<Result<_, _>>()?;

        let word = |block: &serde_json::Value, key: &str| block.get(key).and_then(|v| v.as_str()).unwrap_or("Unavailable").to_owned();
        Ok::<_, String>(json!({
            "internet": {"status": word(internet, "status"), "signal": internet.get("firstMissingSignal").and_then(|v| v.as_str()).filter(|s| !s.is_empty() && *s != "none")},
            "services": {"rows": rows},
            "power": power,
            "update": sample.get("update"),
            "tailscale": {"status": word(&sample["tailscale"], "status")},
            "openvpn": {"status": word(&sample["vpn"], "vpnStatus")}
        }))
    }.await;
    match result {
        Ok(value) => (StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(value)).into_response(),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Unavailable. Please try again."}))).into_response(),
    }
}

pub(super) async fn power_history(State(machine): State<Arc<Machine>>) -> Response {
    let result = machine.client.post_read(caduceus::STATS_HISTORY, Some(json!({"tier":"raw", "limit":60}))).await;
    let samples = result.ok().and_then(|value| value.pointer("/tiers/raw").and_then(Value::as_array).cloned());
    let value = match samples {
        Some(samples) => json!({"ok":true, "samples":samples.iter().map(|sample| {
            let power = &sample["power"];
            json!({"ts":sample.get("ts"), "watts":power.get("watts"),
                "cpuWatts":power.get("cpuWatts"), "gpuWatts":power.get("gpuWatts")})
        }).collect::<Vec<_>>()}),
        None => json!({"ok":false, "samples":[]}),
    };
    ([(header::CACHE_CONTROL, "no-store")], Json(value)).into_response()
}

pub(super) async fn power_calibration(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let input: Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid"),
    };
    let Some(factor) = input.get("factor") else { return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid"); };
    let mut payload = json!({"factor":factor});
    if let Some(target) = input.get("target").filter(|value| !value.is_null()) {
        payload["target"] = target.clone();
    }
    if let Ok(reply) = machine.client.request(Method::POST, caduceus::POWER_CALIBRATION_SET, Some(payload.to_string().into_bytes()), &headers).await {
        if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
            return refusal(reply.status, "noesis-admin-attendance-required");
        }
        if reply.status == StatusCode::BAD_REQUEST {
            return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid");
        }
        if let Some(response) = power_calibration_success(&machine, reply) {
            return response;
        }
    }
    (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Calibration could not be saved. Please try again."}))).into_response()
}

pub(super) async fn power_calibration_reset(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let input: Value = if body.is_empty() {
        Value::Null
    } else {
        match serde_json::from_slice(&body) {
            Ok(value) => value,
            Err(_) => return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid"),
        }
    };
    let payload = match input.get("target").filter(|value| !value.is_null()) {
        Some(target) => json!({"target":target}),
        None => json!({}),
    };
    if let Ok(reply) = machine.client.request(Method::POST, caduceus::POWER_CALIBRATION_RESET, Some(payload.to_string().into_bytes()), &headers).await {
        if matches!(reply.status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
            return refusal(reply.status, "noesis-admin-attendance-required");
        }
        if reply.status == StatusCode::BAD_REQUEST {
            return refusal(StatusCode::BAD_REQUEST, "noesis-calibration-invalid");
        }
        if let Some(response) = power_calibration_success(&machine, reply) {
            return response;
        }
    }
    (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], Json(json!({"message":"Calibration could not be reset. Please try again."}))).into_response()
}

fn power_calibration_success(machine: &Machine, reply: caduceus::Reply) -> Option<Response> {
    let value = reply.json().ok()?;
    if value.get("ok").and_then(Value::as_bool) != Some(true) { return None; }
    let factor = value.get("factor").filter(|value| value.is_number())?;
    let mut result = json!({"factor":factor});
    for key in ["default", "processor", "known", "overridden", "target", "rev", "gpu"] {
        if let Some(field) = value.get(key) { result[key] = field.clone(); }
    }
    machine.refresh_indicators();
    Some((StatusCode::OK, [(header::CACHE_CONTROL, "no-store")], Json(result)).into_response())
}
