use crate::living::Document;
use maud::{html, Markup, DOCTYPE, PreEscaped};
use xenia_kit::ux::{Button, ButtonTone, Form, Input, Size, ToastKind, VisibleToast};
use xenia_kit::composite::{BubbleCard, PaneFrame, PaneTone, HeadlessDisconnect, HeadlessDisconnectSeats};
use xenia_kit::layout::{AddPortalCard, AddPortalOpener, PortalGrid};
use super::{data, marker};
use super::backups::backups_pane;
use super::dialogs::{
    confirm_dialog, admin_pin_dialog, restart_dialog, power_shutdown_dialog, power_reboot_dialog,
};
use super::indicators::{indicator_dialog, indicator, notifications_indicator};
use super::secrets::secrets_dialog;
use super::portals::{add_portal_dialog, portals_gate, portal};
use super::admin::{
    git_identity_dialog, admin_tabs, admin_password_dialog, wifi_dialog, hermes_matrix_dialog,
};
use super::memory::memory_panel;
use super::updates::update_modals;

pub fn vault_document() -> Markup {
    html! { (DOCTYPE) html lang="en" data-theme="dark" {
        head { meta charset="utf-8"; meta name="viewport" content="width=device-width, initial-scale=1";
            title { "HomeSI" }
            link rel="icon" href="/favicon.ico" sizes="any";
            link rel="icon" type="image/svg+xml" href="/static/crown/favicon.svg";
            link rel="apple-touch-icon" sizes="180x180" href="/static/crown/apple-touch-icon.png";
            link rel="stylesheet" href="/static/crown/theme.css";
            link rel="stylesheet" href="/static/crown/shell/base-and-chrome.css";
            link rel="stylesheet" href="/static/crown/library/_pane-frame.css";
            link rel="stylesheet" href="/static/crown/library/_bubble-card.css";
            link rel="stylesheet" href="/static/crown/library/_card.css";
            link rel="stylesheet" href="/static/crown/library/_input.css";
            link rel="stylesheet" href="/static/crown/library/_button.css";
            link rel="stylesheet" href="/static/app.css";
            script src="/static/crown/theme.js" defer {}
            script src="/static/vault.js" defer {}
        }
        body { main data-face-stage="vault" {
            h1 { "HomeSI" }
            (PaneFrame { tone: PaneTone::Accent, body: html! {
                (BubbleCard { title: "Unlock Vault".into(), body: html! {
                    (Form { method_post: true, autocomplete: Some("off".into()), seats: vec![marker("data-vault-form")], body: html! {
                        (Input { label: Some("Vault password".into()), id: Some("vault-password".into()), kind: Some("password".into()), autocomplete: Some("current-password".into()), required: true, ..Default::default() })
                        (Button { tone: Some(ButtonTone::Primary), seats: vec![marker("data-vault-submit")], ..Button::new("Unlock Vault") })
                    }, ..Default::default() })
                    p data-vault-result role="status" aria-live="polite" {}
                }, ..Default::default() })
            }, ..Default::default() })
        } }
    } }
}

pub fn document(state: &Document, gate_unavailable: bool) -> Markup {
    let assistant_warn = state.alive.value.is_some_and(|v| v > 0) && state.memory.assistant_needs_local_model;
    html! { (DOCTYPE) html lang="en" data-theme="dark" data-immortal-floor-state="Seated" {
        head {
            meta charset="utf-8"; meta name="viewport" content="width=device-width, initial-scale=1";
            title { "HomeSI" }
            link rel="icon" href="/favicon.ico" sizes="any";
            link rel="icon" type="image/svg+xml" href="/static/crown/favicon.svg";
            link rel="apple-touch-icon" sizes="180x180" href="/static/crown/apple-touch-icon.png";
            link rel="stylesheet" href="/static/crown/theme.css";
            link rel="stylesheet" href="/static/crown/shell/base-and-chrome.css";
            link rel="stylesheet" href="/static/crown/shell/explain.css";
            @for sheet in LIBRARY { link rel="stylesheet" href=(format!("/static/crown/{}", if sheet.starts_with("library/") { sheet.to_string() } else { format!("library/{sheet}") })); }
            link rel="stylesheet" href="/static/crown/packs/portals.css";
            link rel="stylesheet" href="/static/crown/packs/stats.css";
            link rel="stylesheet" href="/static/crown/shell/document-2-css.css";
            link rel="stylesheet" href="/static/crown/vendor/fontawesome/css/all.min.css";
            link rel="stylesheet" href="/static/app.css";
            script src="/static/crown/theme.js" defer {}
            script src="/static/crown/explain.js" defer {}
            script src="/static/crown/choice.js" defer {}
            script src="/static/crown/schedule-modal.js" defer {}
            script src="/static/crown/modal-dismiss.js" defer {}
            script src="/static/app.js" defer {}
            script src="/static/restart.js" defer {}
            script src="/static/git-identity.js" defer {}
            script src="/static/hermes-matrix.js" defer {}
            script src="/static/backups.js" defer {}
            script src="/static/drives.js" defer {}
        }
        body {
            main class="app" data-product="HomeSI" data-admin-mode="false" {
                @if gate_unavailable { p role="status" { "Caduceus is unavailable; vault status is unknown." } }
                header class="top-bar header" { div class="header-top-row" {
                    div class="header-left" {
                        h1 class="sr-only" { "HomeSI" }
                        span class="assistant-status" aria-live="polite" data-assistant-status
                            data-state=(if assistant_warn { "warn" } else if state.alive.value.is_some_and(|v| v > 0) { "ready" } else { "idle" })
                            title=(format!("Processes: {} · Observed: {}", state.alive.value.map(|v| v.to_string()).unwrap_or_else(|| "unknown".into()), state.alive.observed_at.as_deref().unwrap_or("unknown"))) {
                            span data-assistant-reading { (match state.alive.value { Some(v) if v > 0 && !assistant_warn => "● Assistant ready", Some(0) => "○ Assistant offline", Some(_) => "", None => "Checking assistant…" }) }
                            (Button { button_type: true, tone: Some(ButtonTone::Warning), size: Some(Size::Small),
                                seats: vec![marker("data-assistant-si")], ..Button::new("▲ Needs a chat model") })
                        }
                    }
                    div class="header-center" { div class="status-indicators" aria-label="Status indicators" data-bind-each="indicators" {
                        template { (indicator(None)) } @for row in &state.indicators { (indicator(Some(row))) }
                    }

                        (notifications_indicator(&state.notifications))
                    }
                    div class="header-right" {
                        (Button { button_type: true, title: Some("Current theme: dark. Click to switch theme.".into()), seats: vec![marker("data-theme-button")], ..Button::new("Dark") })
                        (Button { button_type: true, seats: vec![marker("data-admin-button"), data("data-admin-state", "logged-out".into())], ..Button::new("Enter Admin Mode") })
                    }
                } }
                nav class="tab-bar hidden" aria-label="HomeSI views" role="tablist" {
                    div class="tab active" role="tab" tabindex="0" aria-controls="pane-portals" id="tab-portals" aria-selected="true" data-pane="portals" { span class="tab-name" { "Portals" } }
                    div class="tab" role="tab" tabindex="-1" aria-controls="pane-si" id="tab-si" aria-selected="false" data-pane="si" data-admin-only { span class="tab-name" { "SI" } }
                    div class="tab" role="tab" tabindex="-1" aria-controls="pane-admin" id="tab-admin" aria-selected="false" data-pane="admin" data-admin-only { span class="tab-name" { "Admin" } }
                    div class="tab" role="tab" tabindex="-1" aria-controls="pane-backups" id="tab-backups" aria-selected="false" data-pane="backups" data-admin-only { span class="tab-name" { "Backups" } }
                }
                section class="content" {
                    section class="pane active" id="pane-portals" data-pane-panel="portals" data-view-panel="portals" role="tabpanel" aria-labelledby="tab-portals" {
                        div class="portals-tablet" data-portals-viewport {
                            (PortalGrid { seats: vec![marker("data-portals-grid"), data("data-bind-each", "portals.rows".into())], content: html! {
                                template { (portal(None)) }
                                article class="portal-card portal-empty" data-bind-keep data-bind-show="portals.empty" hidden[!state.portals.empty] { h2 { "Your portals belong here" } p { "Add a portal in Admin Mode to get started." } }
                                article class="portal-card portal-empty" data-bind-keep data-bind-hide="portals.available" hidden[state.portals.available] { p { "Your portals are not available yet." } }
                                @for row in &state.portals.rows { (portal(Some(row))) }
                                (AddPortalCard {
                                    accessible_label: "Add new portal".into(), title: "Add Portal".into(),
                                    description: "Create a new portal for your services".into(), gate: Some(portals_gate()),
                                    opener: Some(AddPortalOpener::Page), seats: vec![marker("data-bind-keep"), marker("data-bind-tail")],
                                })
                            } })
                            p id="action-status" class="noesis-feedback" role="status" aria-live="polite" {}
                        }
                    }
                    section class="pane" id="pane-si" data-pane-panel="si" role="tabpanel" aria-labelledby="tab-si" data-admin-only {
                        (memory_panel(state))
                    }
                    section class="pane" id="pane-admin" data-pane-panel="admin" role="tabpanel" aria-labelledby="tab-admin" data-admin-only {
                        (admin_tabs(state))
                    }
                    (backups_pane())
                    section class="pane" id="pane-headless" data-pane-panel="headless" data-view-panel="headless" role="tabpanel" aria-label="Disconnected" {
                        (HeadlessDisconnect {
                            logo: Some(PreEscaped(xenia_kit::style::NOESIS_FAVICON_SVG.into())),
                            message: "You have been disconnected due to inactivity.".into(),
                            action_label: "Reload Page".into(),
                            footnote: Some("Product of HOMESERVER LLC".into()),
                            seats: HeadlessDisconnectSeats {
                                root: vec![marker("data-noesis-headless-viewport")],
                                button: vec![marker("data-noesis-headless-reload")],
                            },
                        })
                    }
                }
                (admin_pin_dialog())
                (crate::notifications::modal(&state.notifications))
                (indicator_dialog())
                (restart_dialog())
                (secrets_dialog())
                (git_identity_dialog())
                (admin_password_dialog())
                (hermes_matrix_dialog())
                (wifi_dialog())
                (power_shutdown_dialog())
                (power_reboot_dialog())
                footer class="noesis-connection" { span id="connection-status" role="status" { "Connecting…" } }
                (add_portal_dialog())
                (confirm_dialog())
                noscript { p { "This page shows the current state. Live updates and changes need JavaScript." } }
            }
            // Let the kit own dialog display; the app's Admin reveal rule reverts it.
            (update_modals())
            div class="toast-container" popover="manual" data-noesis-toast-stack aria-live="polite" {}
            @for (name, kind) in [("info", ToastKind::Info), ("success", ToastKind::Success), ("warning", ToastKind::Warning), ("error", ToastKind::Error)] {
                template data-noesis-toast-template=(name) { (VisibleToast { kind, message: String::new() }) }
            }
        }
    } }
}
const LIBRARY: &[&str] = &[
    "library/_line-chart.css",
    "_step-strip.css", "_drive-chiplet.css",
    "_stat-tile.css", "_sub-tabs.css", "_switch.css", "_empty-state.css", "_setting-row.css", "_update-card.css",
    "_update-history.css", "_update-modules.css", "_block-gauge.css", "_scale-strip.css",
    "_notification-tile.css",
    "_keys-modal.css",
    "_badge.css",
    "_breadcrumbs.css",
    "_bubble-card.css",
    "_button.css",
    "_calendar.css",
    "_card.css",
    "_checkbox.css",
    "_collapsible.css",
    "_choice.css",
    "_detail-sheet.css",
    "_editable-field.css",
    "_file-input.css",
    "_headless-disconnect.css",
    "_icon-button.css",
    "_input.css",
    "_ip-calendar.css",
    "_loading-spinner.css",
    "_modal.css",
    "_schedule-modal.css",
    "_nested-button.css",
    "_pane-frame.css",
    "_plus-button.css",
    "_progress-bar.css",
    "_result-line.css",
    "_row-info-tile.css",
    "_select.css",
    "_skeleton.css",
    "_slider.css",
    "_slot.css",
    "_status-tile.css",
    "_table.css",
    "_tabs.css",
    "_text-box.css",
    "_time-picker.css",
    "_toast.css",
    "_toggle.css",
    "_usage-bar.css",
    "_visibility-toggle.css",
];
