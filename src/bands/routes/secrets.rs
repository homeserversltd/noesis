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
    #[serde(alias = "first_missing_signal")]
    first_missing_signal: Option<caduceus::Secret>,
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
    #[serde(alias = "first_missing_signal")]
    first_missing_signal: Option<caduceus::Secret>,
}

fn secret_response(status: StatusCode, ok: bool, signal: &str, restarted: bool, maybe_saved: bool) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({
        "ok": ok, "firstMissingSignal": signal, "restarted": restarted, "maybeSaved": maybe_saved,
    }))).into_response()
}

fn secret_refusal(status: StatusCode, signal: &str) -> Response {
    secret_response(status, false, signal, false, false)
}

pub(super) async fn your_keys_body(State(machine): State<Arc<Machine>>) -> Response {
    keys_body_response(&machine, StatusCode::OK, None, false).await
}

async fn keys_body_response(machine: &Machine, status: StatusCode, message: Option<&str>, error: bool) -> Response {
    let (secrets, gate, (), ()) = tokio::join!(
        machine.refresh_secrets(), machine.client.post_read(caduceus::GATE_STATUS, None),
        machine.refresh_forge_now(), machine.refresh_woodpecker_now(),
    );
    if secrets.is_err() {
        return (StatusCode::SERVICE_UNAVAILABLE, [(header::CACHE_CONTROL, "no-store")], "Keys are unavailable.").into_response();
    }
    use xenia_kit::keys_modal::VaultAutoUnlockState;
    let gate = gate.ok()
        .filter(|gate| gate.get("ok").and_then(Value::as_bool) == Some(true));
    let vault_state = match gate.as_ref().and_then(|gate| gate.pointer("/vault/mounted")).and_then(Value::as_bool) {
        Some(false) => VaultAutoUnlockState::Unmounted,
        Some(true) => match gate.as_ref().and_then(|gate| gate.pointer("/vault/auto_decrypt_enabled")).and_then(Value::as_bool) {
            Some(true) => VaultAutoUnlockState::Enabled,
            Some(false) => VaultAutoUnlockState::Disabled,
            None => VaultAutoUnlockState::Unavailable,
        },
        None => VaultAutoUnlockState::Unavailable,
    };
    let document = machine.snapshot();
    (status, [(header::CACHE_CONTROL, "no-store")], ui::render_your_keys_body(&document, vault_state, message, error)).into_response()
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
    #[serde(rename = "firstMissingSignal", alias = "first_missing_signal")]
    first_missing_signal: Option<caduceus::Secret>,
}

pub(super) async fn vault_auto_unlock(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    if !mutation_allowed(&headers) {
        return keys_body_response(&machine, StatusCode::FORBIDDEN, Some("Enter Admin Mode and try again."), true).await;
    }
    let input = serde_json::from_slice::<VaultAutoUnlockInput>(&body);
    drop(body);
    let Ok(input) = input else {
        return keys_body_response(&machine, StatusCode::BAD_REQUEST, Some("The auto-unlock request was invalid."), true).await;
    };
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
        return keys_body_response(&machine, StatusCode::BAD_REQUEST, Some("The auto-unlock request was invalid."), true).await;
    }
    let reply = machine.client.post_secret(caduceus::VAULT_AUTO_UNLOCK, payload, &headers).await;
    drop(input);
    let (status, message, error) = match reply {
        Ok(reply) => {
            let bytes = caduceus::Secret(reply.bytes);
            let receipt = serde_json::from_slice::<VaultAutoUnlockOutcome>(bytes.as_ref()).ok();
            let ok = reply.status.is_success() && receipt.as_ref().is_some_and(|value| {
                value.ok == Some(true) && value.success == Some(true) && value.converged != Some(false)
            });
            if ok {
                let confirmed = machine.client.post_read(caduceus::GATE_STATUS, None).await.ok().is_some_and(|gate| {
                    gate.get("ok").and_then(Value::as_bool) == Some(true)
                        && gate.pointer("/vault/mounted").and_then(Value::as_bool) == Some(true)
                        && gate.pointer("/vault/auto_decrypt_enabled").and_then(Value::as_bool) == Some(enabled)
                });
                if confirmed {
                    (StatusCode::OK, if enabled { "Vault auto-unlock enabled." } else { "Vault auto-unlock disabled." }, false)
                } else {
                    (StatusCode::SERVICE_UNAVAILABLE, "The auto-unlock change could not be confirmed.", true)
                }
            } else {
                let signal = receipt.as_ref().and_then(|value| value.first_missing_signal.as_ref()).map(caduceus::Secret::as_ref);
                let message = match signal {
                    Some(b"vault-auto-decrypt-passphrase-required") => "Enter the current vault password to disable auto-unlock.",
                    Some(b"vault-auto-decrypt-passphrase-invalid") => "The current vault password was not accepted.",
                    Some(b"vault-must-be-mounted") => "Mount the vault before changing auto-unlock.",
                    _ if reply.status == StatusCode::UNAUTHORIZED || reply.status == StatusCode::FORBIDDEN => "Enter Admin Mode and try again.",
                    _ => "The auto-unlock change could not be confirmed.",
                };
                let status = if reply.status.is_client_error() || reply.status.is_server_error() { reply.status } else { StatusCode::BAD_GATEWAY };
                (status, message, true)
            }
        }
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, "The box could not confirm the auto-unlock change.", true),
    };
    keys_body_response(&machine, status, Some(message), error).await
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
    let Some(field) = entry.write_field(door) else {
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
    let mut fields = BTreeMap::new();
    if door == caduceus::FORGE_TOKEN {
        // This door accepts an omitted schema tag, not a foreign one. Keep
        // the legacy caller's canonical tag and check the loaded seat's keys.
        fields.insert("schema", Some(caduceus::FORGE_TOKEN_SCHEMA));
        let seat = match machine.forge_token_seat().await {
            Ok(seat) => seat,
            Err(_) => return secret_refusal(StatusCode::SERVICE_UNAVAILABLE, "noesis-secret-forge-seat-unavailable"),
        };
        if seat.accepts_keys(|key| key == field || fields.contains_key(key)).is_err() {
            return secret_refusal(StatusCode::SERVICE_UNAVAILABLE, "noesis-secret-forge-seat-unavailable");
        }
    }
    forward_secret(&machine, &headers, door, value, field, fields).await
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
    fn outcome(status: StatusCode, ok: bool, signal: &'static str) -> Response {
        (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":ok,"signal":signal}))).into_response()
    }

    if !mutation_allowed(&headers) {
        return outcome(StatusCode::FORBIDDEN, false, "noesis-same-origin-action-required");
    }
    let input = serde_json::from_slice::<SecretDeleteInput>(&body);
    drop(body);
    let Ok(SecretDeleteInput { name }) = input else {
        return outcome(StatusCode::BAD_REQUEST, false, "keyman-secret-request-invalid");
    };
    if !crate::living::secret_name_valid(&name) {
        return outcome(StatusCode::BAD_REQUEST, false, "keyman-secret-name-invalid");
    }
    match stage(&machine).await {
        Ok(false) => (),
        Ok(true) => return outcome(StatusCode::LOCKED, false, "face-stage-vault"),
        Err(_) => return stage_unavailable(),
    }

    let payload = json!({"name": name}).to_string().into_bytes();
    let Ok(reply) = machine.client.request(Method::POST, caduceus::KEYMAN_SECRET_DELETE, Some(payload), &headers).await else {
        // A lost reply does not say whether the deletion reached the vault.
        let _ = machine.refresh_secrets().await;
        return outcome(StatusCode::SERVICE_UNAVAILABLE, false, "caduceus-unreachable");
    };
    let status = reply.status;
    let (ok, signal) = {
        let bytes = caduceus::Secret(reply.bytes);
        let receipt = serde_json::from_slice::<SecretDeleteOutcome>(bytes.as_ref()).ok();
        let ok = status.is_success() && receipt.as_ref().is_some_and(|value| {
            value.ok == Some(true) && value.converged != Some(false) && value.deleted != Some(false)
        });
        // Pass only fixed refusal words, never diagnostics or other receipt fields.
        let signal = match status {
            _ if ok => "none",
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => "noesis-admin-attendance-required",
            StatusCode::LOCKED => "face-stage-vault",
            _ => match receipt {
                Some(value) => match value.first_missing_signal.as_ref().map(caduceus::Secret::as_ref) {
                    Some(b"keyman-secret-name-builtin") => "keyman-secret-name-builtin",
                    Some(b"keyman-secret-not-found") => "keyman-secret-not-found",
                    Some(b"keyman-secret-name-invalid") => "keyman-secret-name-invalid",
                    _ => "noesis-secret-delete-refused",
                },
                None => "noesis-secret-delete-reply-invalid",
            },
        };
        (ok, signal)
    };
    // Do not signal removal while projection still holds the last good list.
    let readback = machine.refresh_secrets().await;
    if ok && readback.is_err() {
        return outcome(StatusCode::SERVICE_UNAVAILABLE, false, "noesis-secret-delete-readback-unavailable");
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
                    let signal = outcome.first_missing_signal.as_ref().and_then(|s| std::str::from_utf8(&s.0).ok()).unwrap_or("");
                    let maybe_saved = door == caduceus::KEYMAN_SECRET && reply.status == StatusCode::SERVICE_UNAVAILABLE
                        && signal.starts_with("keyman-secret-");
                    // Expose fixed protocol words, never upstream diagnostic text.
                    let safe = if !submitted.is_empty() && signal.contains(submitted) { "" } else { match signal {
                        "none" | "keyman-secret-name-invalid" | "keyman-secret-about-invalid" | "keyman-secret-value-invalid"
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
