use crate::{caduceus, ui, living::Machine};
use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use std::{collections::BTreeMap, sync::Arc};
use serde_json::{json, Value};
use super::gate::{stage, stage_unavailable};
use super::common::mutation_allowed;

#[derive(serde::Deserialize)]
struct SecretInput {
    name: Option<String>,
    about: Option<String>,
    value: Option<caduceus::Secret>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SecretOutcome {
    ok: Option<bool>,
    converged: Option<bool>,
    restarted: Option<bool>,
    #[serde(default, rename = "first_missing_signal")]
    first_missing_signal: caduceus::SecretReceiptSignal,
}

#[derive(serde::Deserialize)]
struct SecretDeleteInput {
    name: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SecretDeleteOutcome {
    ok: Option<bool>,
    converged: Option<bool>,
    deleted: Option<bool>,
    #[serde(default, rename = "first_missing_signal")]
    first_missing_signal: caduceus::SecretReceiptSignal,
}

fn secret_response(status: StatusCode, ok: bool, signal: &str, restarted: bool, maybe_saved: bool) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
        "ok": ok, "first_missing_signal": (!ok && !signal.is_empty()).then_some(signal), "restarted": restarted, "maybeSaved": maybe_saved,
    }))).into_response()
}

fn secret_refusal(status: StatusCode, signal: &str) -> Response {
    secret_response(status, false, signal, false, false)
}

pub(super) async fn your_keys_body(State(machine): State<Arc<Machine>>) -> Response {
    let (secrets, (), ()) = tokio::join!(
        machine.refresh_secrets(),
        machine.refresh_forge_now(), machine.refresh_woodpecker_now(),
    );
    if secrets.is_err() {
        return (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], "Keys are unavailable.").into_response();
    }
    let document = machine.snapshot();
    ([(header::CACHE_CONTROL, "no-store")], ui::render_your_keys_body(&document)).into_response()
}

#[derive(Default, serde::Serialize)]
struct VaultStatus {
    mounted: Option<bool>,
    auto_decrypt_enabled: Option<bool>,
}

async fn read_vault_status(machine: &Machine) -> VaultStatus {
    let Ok(gate) = machine.client.post_read(caduceus::GATE_STATUS, None).await else {
        return VaultStatus::default();
    };
    if gate.get("ok").and_then(Value::as_bool) != Some(true) { return VaultStatus::default(); }
    VaultStatus {
        mounted: gate.pointer("/vault/mounted").and_then(Value::as_bool),
        auto_decrypt_enabled: gate.pointer("/vault/auto_decrypt_enabled").and_then(Value::as_bool),
    }
}

fn vault_response(status: StatusCode, vault: VaultStatus, signal: Option<&str>) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
        "ok": signal.is_none(), "vault": vault, "first_missing_signal": signal,
    }))).into_response()
}

pub(super) async fn vault_auto_unlock_status(State(machine): State<Arc<Machine>>) -> Response {
    let vault = read_vault_status(&machine).await;
    if vault.mounted.is_none() {
        return vault_response(StatusCode::SERVICE_UNAVAILABLE, vault, Some("caduceus-gate-unavailable"));
    }
    vault_response(StatusCode::OK, vault, None)
}

#[derive(serde::Deserialize)]
struct VaultAutoUnlockInput {
    enabled: bool,
    passphrase: Option<caduceus::Secret>,
}

#[derive(serde::Deserialize)]
struct VaultAutoUnlockOutcome {
    ok: Option<bool>,
    success: Option<bool>,
    converged: Option<bool>,
    #[serde(default, rename = "first_missing_signal")]
    first_missing_signal: caduceus::SecretReceiptSignal,
}

pub(super) async fn vault_auto_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return super::common::action_receipt(StatusCode::FORBIDDEN, Some("noesis-same-origin-action-required"));
    }
    let input = serde_json::from_slice::<VaultAutoUnlockInput>(&body);
    drop(body);
    let Ok(input) = input else {
        return super::common::action_receipt(StatusCode::BAD_REQUEST, Some("noesis-vault-auto-unlock-invalid"));
    };
    if !input.enabled && input.passphrase.as_ref().is_none_or(|value| value.0.is_empty()) {
        return super::common::action_receipt(StatusCode::BAD_REQUEST, Some("vault-auto-decrypt-passphrase-required"));
    }
    // The secret buffer is owned and zeroed when the HTTP request completes.
    let enabled = input.enabled;
    let mut payload = caduceus::Secret(Vec::with_capacity(input.passphrase.as_ref().map_or(64, |value| value.0.len().saturating_mul(6).saturating_add(64))));
    let passphrase = input.passphrase.as_ref().map(|value| std::str::from_utf8(value.as_ref()).expect("JSON string"));
    let serialized = if input.enabled {
        serde_json::to_writer(&mut payload.0, &json!({"enabled": true}))
    } else {
        #[derive(serde::Serialize)]
        struct Disable<'a> { enabled: bool, #[serde(skip_serializing_if = "Option::is_none")] passphrase: Option<&'a str> }
        serde_json::to_writer(&mut payload.0, &Disable { enabled: false, passphrase })
    };
    if serialized.is_err() {
        return super::common::action_receipt(StatusCode::BAD_REQUEST, Some("noesis-vault-auto-unlock-invalid"));
    }
    drop(input);
    let reply = machine.client.post_secret(caduceus::VAULT_AUTO_UNLOCK, payload, &headers).await;
    let (status, signal) = match reply {
        Ok(reply) => {
            let bytes = caduceus::Secret(reply.bytes);
            let receipt = serde_json::from_slice::<VaultAutoUnlockOutcome>(bytes.as_ref()).ok();
            let ok = reply.status.is_success() && receipt.as_ref().is_some_and(|value| {
                value.ok == Some(true) && value.success == Some(true) && value.converged != Some(false)
            });
            if ok {
                (StatusCode::OK, None)
            } else {
                let signal = receipt.as_ref().and_then(|value| value.first_missing_signal.resolve(None));
                let projected = match signal {
                    Some(b"vault-auto-decrypt-passphrase-required") => "vault-auto-decrypt-passphrase-required",
                    Some(b"vault-auto-decrypt-passphrase-invalid") => "vault-auto-decrypt-passphrase-invalid",
                    Some(b"vault-must-be-mounted") => "vault-must-be-mounted",
                    Some(b"exousia-pin-required") => "exousia-pin-required",
                    Some(b"caduceus-attendance-not-current") => "caduceus-attendance-not-current",
                    Some(b"noesis-admin-attendance-required") => "noesis-admin-attendance-required",
                    Some(b"caduceus-administrative-pin-required") => "caduceus-administrative-pin-required",
                    Some(b"caduceus-administrative-pin-invalid") => "caduceus-administrative-pin-invalid",
                    _ => "noesis-vault-auto-unlock-unconfirmed",
                };
                let status = if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY };
                (status, Some(projected))
            }
        }
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, Some("noesis-vault-auto-unlock-unconfirmed")),
    };
    let vault = read_vault_status(&machine).await;
    if signal.is_none() && (vault.mounted != Some(true) || vault.auto_decrypt_enabled != Some(enabled)) {
        return vault_response(StatusCode::SERVICE_UNAVAILABLE, vault, Some("noesis-vault-auto-unlock-unconfirmed"));
    }
    vault_response(status, vault, signal)
}

pub(super) async fn builtin_secret(State(machine): State<Arc<Machine>>, Path(name): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return secret_refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    if machine.refresh_secrets().await.is_err() {
        return secret_refusal(StatusCode::SERVICE_UNAVAILABLE, "noesis-secret-register-unavailable");
    }
    let document = machine.snapshot();
    let Some(entry) = document.secrets.builtin.iter().find(|entry| {
        entry.display.name.as_deref().is_some_and(|key| key.eq_ignore_ascii_case(&name))
    }) else {
        return secret_refusal(StatusCode::NOT_FOUND, "noesis-secret-unknown");
    };
    let Some(door) = entry.declared_door() else {
        return secret_refusal(StatusCode::FORBIDDEN, "noesis-secret-door-undeclared");
    };
    let Some(field) = entry.write_field() else {
        return secret_refusal(StatusCode::BAD_REQUEST, "noesis-secret-field-missing");
    };
    let input = serde_json::from_slice::<SecretInput>(&body);
    drop(body);
    let Ok(SecretInput { value: Some(value), .. }) = input else {
        return secret_refusal(StatusCode::BAD_REQUEST, "noesis-secret-request-invalid");
    };
    if value.0.is_empty() {
        return secret_refusal(StatusCode::BAD_REQUEST, "noesis-secret-request-invalid");
    }
    forward_secret(&machine, &headers, door, value, field, BTreeMap::new()).await
}

pub(super) async fn named_secret(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return secret_refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required");
    }
    let input = serde_json::from_slice::<SecretInput>(&body);
    drop(body);
    let Ok(SecretInput { name, about, value }) = input else {
        return secret_refusal(StatusCode::BAD_REQUEST, "keyman-secret-request-invalid");
    };
    let value = value.unwrap_or_else(|| caduceus::Secret(Vec::new()));
    let fields = BTreeMap::from([("name", name.as_deref()), ("about", about.as_deref())]);
    forward_secret(&machine, &headers, caduceus::KEYMAN_SECRET, value, "value", fields).await
}

pub(super) async fn delete_named_secret(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    fn outcome(status: StatusCode, ok: bool, signal: Option<&'static str>) -> Response {
        (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":ok,"signal":signal}))).into_response()
    }

    if !mutation_allowed(&headers) {
        return outcome(StatusCode::FORBIDDEN, false, Some("noesis-same-origin-action-required"));
    }
    let input = serde_json::from_slice::<SecretDeleteInput>(&body);
    drop(body);
    let Ok(SecretDeleteInput { name }) = input else {
        return outcome(StatusCode::BAD_REQUEST, false, Some("keyman-secret-request-invalid"));
    };
    if !crate::living::secret_name_valid(&name) {
        return outcome(StatusCode::BAD_REQUEST, false, Some("keyman-secret-name-invalid"));
    }
    match stage(&machine).await {
        Ok(false) => (),
        Ok(true) => return outcome(StatusCode::LOCKED, false, Some("face-stage-vault")),
        Err(_) => return stage_unavailable(),
    }

    let payload = json!({"name": name}).to_string().into_bytes();
    let Ok(reply) = machine.client.request(Method::POST, caduceus::KEYMAN_SECRET_DELETE, Some(payload), &headers).await else {
        // A lost reply does not say whether the deletion reached the vault.
        let _ = machine.refresh_secrets().await;
        return outcome(StatusCode::SERVICE_UNAVAILABLE, false, Some("caduceus-unreachable"));
    };
    let status = reply.status;
    let (ok, signal) = {
        let bytes = caduceus::Secret(reply.bytes);
        let receipt = serde_json::from_slice::<SecretDeleteOutcome>(bytes.as_ref()).ok();
        let ok = status.is_success() && receipt.as_ref().is_some_and(|value| {
            value.ok == Some(true) && value.converged != Some(false) && value.deleted != Some(false)
        });
        // Pass only fixed refusal words, never diagnostics or other receipt fields.
        let signal = if ok { None } else {
            Some(match status {
                StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => "noesis-admin-attendance-required",
                StatusCode::LOCKED => "face-stage-vault",
                _ => match receipt {
                    Some(value) => match value.first_missing_signal.resolve(None) {
                        Some(b"keyman-secret-name-builtin") => "keyman-secret-name-builtin",
                        Some(b"keyman-secret-not-found") => "keyman-secret-not-found",
                        Some(b"keyman-secret-name-invalid") => "keyman-secret-name-invalid",
                        _ => "noesis-secret-delete-refused",
                    },
                    None => "noesis-secret-delete-reply-invalid",
                },
            })
        };
        (ok, signal)
    };
    // Do not signal removal while projection still holds the last good list.
    let readback = machine.refresh_secrets().await;
    if ok && readback.is_err() {
        return outcome(StatusCode::SERVICE_UNAVAILABLE, false, Some("noesis-secret-delete-readback-unavailable"));
    }
    let status = if ok { StatusCode::OK }
        else if status.is_client_error() || status.is_server_error() { status }
        else { StatusCode::BAD_GATEWAY };
    outcome(status, ok, signal)
}

async fn forward_secret(machine: &Machine, headers: &HeaderMap, door: &'static str, value: caduceus::Secret, field: &str, fields: BTreeMap<&str, Option<&str>>) -> Response {
    let started = std::time::Instant::now();
    let submitted = std::str::from_utf8(&value.0).expect("deserialized JSON string");
    let body = {
        let fields: BTreeMap<_, _> = fields.into_iter().chain([(field, Some(submitted))]).collect();
        // Reserve worst-case JSON escapes so the owned buffer need not reallocate.
        let capacity = fields.iter().map(|(key, value)| 6 * (key.len() + value.map_or(0, str::len)) + 10).sum::<usize>() + 2;
        let mut body = caduceus::Secret(Vec::with_capacity(capacity));
        serde_json::to_writer(&mut body.0, &fields).expect("JSON string fields");
        body
    };
    let (status, ok, signal, restarted, maybe_saved) = match machine.client.post_secret(door, body, headers).await {
        Ok(reply) => {
            let bytes = caduceus::Secret(reply.bytes);
            match serde_json::from_slice::<SecretOutcome>(&bytes.0) {
                Ok(outcome) => {
                    let ok = reply.status.is_success() && outcome.ok == Some(true) && outcome.converged != Some(false);
                    let signal = outcome.first_missing_signal.resolve(None)
                        .and_then(|s| std::str::from_utf8(s).ok()).unwrap_or("");
                    let maybe_saved = door == caduceus::KEYMAN_SECRET && reply.status == StatusCode::SERVICE_UNAVAILABLE
                        && signal.starts_with("keyman-secret-");
                    // Expose fixed protocol words, never upstream diagnostic text.
                    let safe = if !submitted.is_empty() && signal.contains(submitted) { "" } else { match signal {
                        "keyman-secret-name-invalid" | "keyman-secret-about-invalid" | "keyman-secret-value-invalid"
                        | "keyman-secret-name-builtin" | "keyman-secret-not-found" | "face-stage-vault" | "caduceus-unreachable"
                        | "exousia-pin-required" | "caduceus-attendance-not-current" | "noesis-admin-attendance-required"
                        | "link-up-admin-required" | "update-now-admin-required" | "caduceus-administrative-pin-required"
                        | "caduceus-administrative-pin-invalid" => signal,
                        _ => "",
                    } };
                    (reply.status, ok, safe.to_owned(), outcome.restarted.unwrap_or(false), maybe_saved)
                }
                Err(_) => {
                    let status = if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY };
                    (status, false, "noesis-secret-reply-invalid".into(), false, false)
                }
            }
        }
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, false, "caduceus-unreachable".into(), false, false),
    };
    drop(value);
    if ok || maybe_saved {
        let _ = tokio::join!(machine.refresh_secrets(), async {
            match door {
                caduceus::FORGE_TOKEN => machine.refresh_forge_now().await,
                caduceus::WOODPECKER_AGENT_TOKEN => machine.refresh_woodpecker_now().await,
                _ => {}
            }
        });
    }
    // One deed, with no path from the register, request or receipt text.
    eprintln!("noesis who=owner verb=POST target=secret outcome={} duration_ms={}", status.as_u16(), started.elapsed().as_millis());
    secret_response(status, ok, &signal, restarted, maybe_saved)
}
