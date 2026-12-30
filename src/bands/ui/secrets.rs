use xenia_kit::composite::EmptyState;
use xenia_kit::present::{Text, TextKind};
use xenia_kit::Render;
use crate::living::Document;
use maud::{html, Markup};
use xenia_kit::ux::{Dialog, DialogId, DialogSize, Input};
use xenia_kit::keys_modal::{
    YourKeysBody, KeyEntry, KeyEntryState, KeyFormKind, KeyFormTarget, KeyDeleteAction,
    VaultAutoUnlockSection, VaultAutoUnlockState,
};
use super::{modal_seats, data, marker};

pub(super) fn secrets_dialog() -> Markup {
    let mut seats = modal_seats("data-secret-modal-backdrop");
    seats.dialog.push(marker("data-keys-modal"));
    let dialog = Dialog::new(DialogId::new("secrets-modal").expect("static dialog id"),
        "Your Keys", DialogSize::Large, html! {
            p data-secrets-feedback role="status" aria-live="polite" {}
            template data-named-key-about-input {
                (Input { label: Some("About (optional, not secret)".into()), name: Some("about".into()),
                    autocomplete: Some("off".into()), ..Input::default() })
            }
            div id="secrets-modal-slot" data-secrets-slot {}
        }).with_seats(seats);
    dialog.render()
}

pub fn render_your_keys_body(state: &Document, vault_state: VaultAutoUnlockState, message: Option<&str>, error: bool) -> Markup {
    let secret_kind = |minlength, maxlength| KeyFormKind::SecretValue {
        value_name: "value".into(), value_label: "New Key Value".into(),
        verify_label: "Verify New Key Value".into(), minlength, maxlength,
    };
    let mut entries = Vec::new();
    let (mut has_forge, mut has_woodpecker) = (false, false);
    for (index, entry) in state.secrets.builtin.iter().enumerate() {
        let Some(name) = entry.display.name.as_deref() else { continue };
        let posture = match entry.posture.as_deref() {
            Some("forge") => {
                has_forge = true;
                Some((state.forge.token_present, state.forge.reachable, &state.forge.summary,
                    "Connected", "Set · Unreachable"))
            }
            Some("woodpecker") => {
                has_woodpecker = true;
                Some((state.woodpecker.token_present, state.woodpecker.unit_active, &state.woodpecker.summary,
                    "Set · Running locally", "Set · Not running"))
            }
            _ => None,
        };
        let (about, state, status_label, prompt) = match posture {
            Some((present, active, summary, active_label, inactive_label)) => {
                let state = match present {
                    Some(true) => KeyEntryState::Set,
                    Some(false) => KeyEntryState::Unset,
                    None => KeyEntryState::Unavailable,
                };
                let status_label = match (present, active) {
                    (Some(true), Some(true)) => Some(active_label.into()),
                    (Some(true), Some(false)) => Some(inactive_label.into()),
                    _ => None,
                };
                let summary = (!summary.is_empty()).then_some(summary);
                let prompt = present.and(summary).cloned();
                let about = entry.display.about.clone().filter(|text| !text.is_empty())
                    .or_else(|| summary.cloned());
                (about, state, status_label, prompt)
            }
            None => (entry.display.about.clone(), KeyEntryState::Unset, None, None),
        };
        entries.push(KeyEntry {
            id: format!("builtin-{index}"), label: entry.display.label.clone().unwrap_or_else(|| name.into()),
            about, state, status_label, prompt,
            form_kind: secret_kind(entry.min.map(usize::from), entry.max.map(usize::from)),
            form: KeyFormTarget { action: Some(format!("/secret/{name}")), submit_label: "Save".into(),
                seats: vec![data("data-keys-kind", "builtin".into()), data("data-keys-name", name.into())], ..Default::default() },
            delete: None, tile_seats: vec![],
        });
    }
    for (index, entry) in state.secrets.guided.iter().enumerate() {
        let saved = state.secrets.named.iter().find(|key|
            key.name.as_deref().is_some_and(|name| name.eq_ignore_ascii_case(&entry.name)));
        let saved_name = saved.and_then(|key| key.name.as_deref());
        entries.push(KeyEntry {
            id: format!("guided-{index}"), label: entry.label.clone(),
            about: saved.and_then(|key| key.about.clone()).filter(|note| !note.is_empty()).or_else(|| Some(entry.about.clone())),
            state: if saved.is_some() { KeyEntryState::Set } else { KeyEntryState::Unset },
            status_label: None, prompt: Some(entry.prompt.clone()),
            form_kind: KeyFormKind::Credentials {
                username_name: entry.username_name.clone(), password_name: "value".into(),
                username_label: entry.username_label.clone(), password_label: entry.password_label.clone(),
                verify_label: format!("Verify {}", entry.password_label),
            },
            form: KeyFormTarget {
                action: Some("/keyman/secret".into()), submit_label: entry.submit_label.clone(),
                seats: vec![data("data-keys-kind", "guided".into()), data("data-keys-name", saved_name.unwrap_or(&entry.name).into()),
                    data("data-keys-username-name", entry.username_name.clone()), data("data-keys-about", entry.about.clone())],
                ..Default::default()
            },
            delete: saved_name.map(|name| KeyDeleteAction {
                label: "Delete".into(), confirm: Some(format!("Delete the saved {} login?", entry.label)),
                action: Some("/keyman/secret/delete".into()), hidden_fields: vec![("name".into(), name.into())],
                seats: vec![data("data-keys-delete-name", name.into())], ..Default::default()
            }),
            tile_seats: vec![],
        });
    }
    for (index, entry) in state.secrets.named.iter().enumerate() {
        let Some(name) = entry.name.as_deref() else { continue };
        if state.secrets.guided.iter().any(|key| key.name.eq_ignore_ascii_case(name)) { continue; }
        entries.push(KeyEntry {
            id: format!("named-{index}"), label: entry.label.clone().unwrap_or_else(|| name.into()),
            about: entry.about.clone(), state: KeyEntryState::Set, status_label: None, prompt: None,
            form_kind: secret_kind(None, None),
            form: KeyFormTarget { action: Some("/keyman/secret".into()), submit_label: "Save".into(),
                hidden_fields: vec![("name".into(), name.into()), ("about".into(), entry.about.clone().unwrap_or_default())],
                seats: vec![data("data-keys-kind", "named".into())], ..Default::default() },
            delete: Some(KeyDeleteAction { label: "Delete".into(), confirm: Some(format!("Delete the key {name}?")),
                action: Some("/keyman/secret/delete".into()), hidden_fields: vec![("name".into(), name.into())],
                seats: vec![data("data-keys-delete-name", name.into())], ..Default::default() }),
            tile_seats: vec![],
        });
    }
    let add = KeyEntry {
        id: "add".into(), label: "Add a key".into(), about: Some("Store a personal key for your scripts".into()),
        state: KeyEntryState::Unset, status_label: None,
        prompt: Some("Add a new key to your vault. If the name already exists, this replaces it.".into()),
        form_kind: KeyFormKind::AddKey { name_field: "name".into(), about_field: "about".into(), value_field: "value".into(), name_pattern: None },
        form: KeyFormTarget { action: Some("/keyman/secret".into()), submit_label: "Add Key".into(),
            seats: vec![data("data-keys-kind", "add".into())], ..Default::default() },
        delete: None, tile_seats: vec![],
    };
    let target = |enabled: &str| KeyFormTarget {
        action: Some("/secrets/vault-auto-unlock".into()),
        seats: vec![data("data-vault-auto-unlock", enabled.into())],
        ..Default::default()
    };
    let vault_auto_unlock = VaultAutoUnlockSection {
        state: vault_state, enable_form: Some(target("enable")), disable_form: Some(target("disable")),
        password_field: "passphrase".into(), password_label: "Current Vault Password".into(),
        ..Default::default()
    };
    let body = YourKeysBody { blurb: "Save keys and passwords in this HomeSI’s encrypted vault so your apps and services can connect. Saved values are never shown back to you.".into(),
        status_message: message.map(str::to_owned), status_error: error, vault_auto_unlock: Some(vault_auto_unlock),
        entries, add_entry: Some(add), ..Default::default() };
    html! {
        div data-keys-modal-body {
            @if state.secrets.builtin.is_empty() {
                (EmptyState {
                    title: "Built-in service key slots aren’t configured on this HomeSI yet.".into(),
                    next: Some("Run an appliance update before adding service tokens.".into()),
                    ..Default::default()
                })
            }
            @if has_forge {
                (Text { kind: TextKind::Paragraph, content: html! {
                    "Hermes needs a Forgejo token to create and update custom tabs on your HomeServer. Once you save it with your Admin PIN, Hermes can build and update tabs without asking for your PIN. Sign in at "
                    a href="https://git.home.arpa" target="_blank" rel="noopener noreferrer" { "git.home.arpa" }
                    " as owner using your HomeServer’s Appliance Skeleton Key (not this HomeSI’s). In Settings → Applications, create a token with Read and Write access for repository and user (write:repository and write:user). Save it under Your HomeServer’s Forgejo token below. "
                    a href="/manual/services/your-own-tab/" target="_blank" rel="noopener noreferrer" { "Custom tab guide ↗" }
                } })
            }
            @if has_woodpecker {
                (Text { kind: TextKind::Paragraph, content: html! {
                    (Text { kind: TextKind::Strong, content: html! { "Optional" } })
                    " — your HomeServer already builds custom tabs automatically. To lend extra build power from this HomeSI, sign in at "
                    a href="https://ci.home.arpa" target="_blank" rel="noopener noreferrer" { "ci.home.arpa" }
                    " with your HomeServer’s Appliance Skeleton Key. In Admin Settings → Agents, get the separate agent token (not your Forgejo token) and save it under Woodpecker agent token below."
                } })
            }
            (body)
        }
    }
}
