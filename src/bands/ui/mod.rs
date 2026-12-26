mod assets;
pub(crate) use assets::{APP_JS, DRIVES_JS};
use crate::living::{Document, Indicator, Meter, Portal};
use maud::{html, Markup, DOCTYPE};
use xenia_kit::ux::{ActionRow, ActionRowSeats, Badge, Button, ButtonTone, Checkbox, Dialog, DialogId, DialogSeats, DialogSize, EditableTextBox, Form, IndicatorChip, Input, LinkButton, Select, SelectOption, Size, Tone, ToastKind, VisibleToast};
use xenia_kit::composite::{BlockGauge, BlockGaugeCell, BlockGaugeSeats, Choice, ChoiceOption, CollapsibleBubble, EmptyState, MarkTone, RoleMark, ScaleTone, SettingField, SettingRow, SettingRowSeats, SettingRows, StatTile, StatTileSeats, StatTiles, StatusMark, SubTab, SubTabs, Switch, UpdateCard, UpdateCardSeats, UpdateCards};
use xenia_kit::composite::{BubbleCard, DrillDown, DrillDownRow, DrillDownRowSeats, DrillDownSeats, DrillDownView, DrillDownViewSeats, InlineControlRow, LineChart, LineChartSeats, ManagedRow, ManagedRowSeats, ManagedRows, PaneFrame, PaneTone};
use xenia_kit::composite::{HeadlessDisconnect, HeadlessDisconnectSeats};
use xenia_kit::composite::DangerCallout;
use xenia_kit::composite::{DriveChiplet, DriveChipletSeats, DriveOverviewCard, DriveOverviewCardSeats, ExplainedActionList, ExplainedActionListSeats, ExplainedActionRow, ExplainedActionRowSeats, DetailSheet, StepStrip, StepStripSeats, StepItem, StepState};
use xenia_kit::fragment::DataSeat;
use xenia_kit::layout::{AddPortalCard, AddPortalOpener, AdminGate, PortalCard, PortalDelete, PortalGrid, PortalLink, PortalSeats, PortalState};
use xenia_kit::present::Paragraph;
use xenia_kit::review::{ResultLine, ResultLineSeats};
use xenia_kit::composite::{UsageBar, UsageBarSeats, UsageBars};
use xenia_kit::composite::{UpdateOutcomePill, UpdateOutcomeStrip, UpdateOutcomeTone};
use xenia_kit::composite::{UpdateModeDelta, UpdateModeDeltaSeats};
use xenia_kit::Render;
use xenia_kit::explain::{Dot, ExplainId, Pointer, Second};

pub fn portal_kind_dot(url: Option<Option<&str>>) -> Dot {
    let dot = Dot::new("Kind", "What the tile opens and how the box controls it.", Second::Does("A link only opens a page; an app on this box starts and stops cleanly on its own; a script-started one runs once and needs a box reboot to reset."));
    match url {
        Some(url) => dot.pointer(Pointer { id: ExplainId::new("portal-kind").expect("literal explain id"), page: "admin/portals.md", about: "adding or removing a portal", url }),
        None => dot,
    }
}

pub fn hermes_matrix_dot(url: Option<Option<&str>>) -> Dot {
    let dot = xenia_kit::explain_dot!(
        "Matrix Connection",
        "Connects Hermes to your household Matrix chat server.",
        Put,
        "Paste the access key for your Hermes account, or leave it blank to keep the saved one."
    );
    match url {
        Some(url) => dot.pointer(Pointer { id: ExplainId::new("hermes-matrix").expect("literal explain id"), page: "homesi/matrix.md", about: "connecting Hermes to Matrix", url }),
        None => dot,
    }
}

pub fn hermes_matrix_explain_fragment(url: Option<Option<&str>>) -> Markup {
    html! {
        (hermes_matrix_dot(url))
        @if let Some(Some(href)) = url {
            (LinkButton {
                href: href.into(),
                text: "Matrix guide".into(),
                tone: Some(ButtonTone::Secondary),
                size: Some(Size::Small),
                target: Some("_blank".into()),
                rel: Some("noopener noreferrer".into()),
                aria_label: Some("Open the Matrix guide in a new tab".into()),
                seats: vec![marker("data-hermes-matrix-guide-link")],
                ..LinkButton::default()
            })
        }
    }
}

use maud::PreEscaped;
use xenia_kit::keys_modal::{YourKeysBody, KeyEntry, KeyEntryState, KeyFormKind, KeyFormTarget, KeyDeleteAction, VaultAutoUnlockSection, VaultAutoUnlockState};

pub fn asset(path: &str) -> Option<(&'static str, &'static [u8])> { assets::get(path) }
pub fn portal_image(filename: &str) -> (&'static str, &'static [u8]) {
    asset(&format!("portals/{filename}")).unwrap_or_else(|| asset("portals/default.png").expect("embedded fallback"))
}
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
                    div class="tab active" role="tab" tabindex="0" aria-controls="pane-portals" aria-selected="true" data-pane="portals" { span class="tab-name" { "Portals" } }
                    div class="tab" role="tab" tabindex="0" aria-controls="pane-si" aria-selected="false" data-pane="si" data-admin-only { span class="tab-name" { "SI" } }
                    div class="tab" role="tab" tabindex="0" aria-controls="pane-admin" aria-selected="false" data-pane="admin" data-admin-only { span class="tab-name" { "Admin" } }
                    div class="tab" role="tab" tabindex="0" aria-controls="pane-backups" aria-selected="false" data-pane="backups" data-admin-only { span class="tab-name" { "Backups" } }
                }
                section class="content" {
                    section class="pane active" id="pane-portals" data-pane-panel="portals" data-view-panel="portals" aria-label="Portals" {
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
                    section class="pane" id="pane-si" data-pane-panel="si" aria-label="SI" data-admin-only {
                        (memory_panel(state))
                    }
                    section class="pane" id="pane-admin" data-pane-panel="admin" aria-label="Admin" data-admin-only {
                        (admin_tabs(state))
                    }
                    section class="pane" id="pane-backups" data-pane-panel="backups" aria-label="Backups" data-admin-only {
                        div class="noesis-backups-header" {
                            div class="noesis-backups-heading" {
                                h2 { "Backups" }
                                (xenia_kit::explain_dot!("Backups", "Keep a copy of the folders you choose on your HomeServer.", Does, "Copied automatically when HomeServer backs up.", Put, "Plug a USB drive into this HomeSI, then add it from your HomeServer's Backups tab."))
                            }
                            (Button {
                                button_type: true,
                                tone: Some(ButtonTone::Secondary),
                                size: Some(Size::Small),
                                seats: vec![marker("data-backups-refresh")],
                                ..Button::new("Refresh")
                            })
                        }
                        div data-backups-strip {
                            div data-backups-node="box" {
                                span data-node-caption { "This box" }
                                span data-node-first {} span data-node-second {}
                            }
                            div data-backups-link {
                                span { "your folders" }
                                span data-backups-arrow aria-hidden="true" {}
                            }
                            div data-backups-node="homeserver" {
                                span data-node-caption { "Backup hub" }
                                span data-node-first { "HomeServer" } span data-node-second {}
                            }
                            div data-backups-link {
                                span { "a full copy" }
                                span data-backups-arrow aria-hidden="true" {}
                            }
                            div data-backups-node="drive" {
                                span data-node-caption { "Destination" }
                                span data-node-first { "USB drive" } span data-node-second {}
                            }
                        }
                        div data-backups-places {
                            section class="ui-pane-frame" data-pane-tone="accent" data-backups-place="folders" aria-labelledby="box-sync-title" {
                                div class="noesis-place-label ui-pane-frame__head" {
                                    span id="box-sync-title" { "Folders copied to your HomeServer" }
                                    (xenia_kit::explain_dot!("Folders copied to your HomeServer", "The folders of this box that are kept on your HomeServer.", Does, "A copy only adds files, so nothing already on your HomeServer is removed.", Put, "Choose folders sets which ones are copied, and Copy to HomeServer now sends them at once."))
                                }
                                div data-box-sync-state hidden {}
                                template data-box-sync-mark { (StatusMark::new(MarkTone::Idle, "Not copied")) }
                                div data-box-sync-selection {}
                                div class="noesis-box-sync-actions" {
                                    (ActionRow { seats: ActionRowSeats { back: vec![marker("data-box-sync-choose"), marker("data-admin-only")], confirm: vec![marker("data-box-sync-copy")], ..Default::default() },
                                        ..ActionRow::new(Button { button_type: true, disabled: true, tone: Some(ButtonTone::Secondary), ..Button::new("Choose folders") },
                                            Button { button_type: true, disabled: true, ..Button::new("Copy to HomeServer now") }) })
                                    div data-box-sync-link-action hidden {
                                        (Button { button_type: true, tone: Some(ButtonTone::Primary), seats: vec![marker("data-admin-only")], ..Button::new("Link to HomeServer") })
                                    }
                                }
                                p data-box-sync-feedback role="status" aria-live="polite" hidden {
                                    span data-box-sync-result {}
                                    span data-box-sync-readout {}
                                }
                                div data-box-sync-record hidden {
                                    dl class="noesis-backup-facts" data-box-sync-facts hidden {
                                        div { dt { "Last copied" } dd data-box-sync-last-copied {} }
                                        div data-box-sync-not-copied hidden {
                                            dt { "Not copied since" }
                                            dd { span data-box-sync-failed-at {} p data-box-sync-failed-reason {} }
                                        }
                                    }
                                    p data-box-sync-record-feedback role="status" aria-live="polite" {}
                                }
                            }
                            section class="ui-pane-frame" data-pane-tone="success" data-backups-place="drive" aria-labelledby="backups-drive-title" {
                                div class="noesis-place-label ui-pane-frame__head" {
                                    span id="backups-drive-title" { "USB drive in this box" }
                                    (xenia_kit::explain_dot!("USB drive in this box", "The backup drive that your HomeServer fills with a full copy.", Does, "Your HomeServer copies to it, and this box only shows what is on it.", Put, "Plug a drive into this box, then add this box from your HomeServer's Backups tab."))
                                }
                                div data-backups-drive-state hidden {}
                                template data-backups-drive-mark { (StatusMark::new(MarkTone::Idle, "None yet")) }
                                template data-backups-drive-chiplet {
                                    (DriveChiplet {
                                        title: "Backup drive".into(), clickable: true,
                                        status: Some(StatusMark::new(MarkTone::Idle, "Checking…")),
                                        seats: DriveChipletSeats {
                                            root: vec![marker("data-drive-chiplet")],
                                            title: vec![marker("data-drive-title")],
                                            subtitle: vec![marker("data-drive-subtitle")],
                                            status: vec![marker("data-drive-status")],
                                            meta: vec![marker("data-drive-meta")],
                                            ..Default::default()
                                        }, ..DriveChiplet::default()
                                    })
                                }
                                div data-backups-drive role="status" { "Loading…" }
                                ol data-backups-guide hidden {
                                    li { "Plug a USB drive into this box." span data-guide-mark {} ul data-guide-seen {} }
                                    li { "On your HomeServer, open Backups and add this box." span data-guide-mark {} }
                                    li { "Press Yes here when it asks." span data-guide-mark {} }
                                }
                                div data-backups-asks {}
                                template data-backups-ask-yes {
                                    (Button { button_type: true, tone: Some(ButtonTone::Primary), size: Some(Size::Small),
                                        seats: vec![marker("data-backups-ask-yes")], ..Button::new("Yes") })
                                }
                                p data-backups-feedback role="status" aria-live="polite" {}
                                template data-backups-drive-usage {
                                    (UsageBars { label: "USB drive".into(), bars: vec![UsageBar {
                                        tag: "Used".into(), max: 100,
                                        seats: UsageBarSeats {
                                            name: vec![marker("data-drive-used")], reading: vec![marker("data-drive-size")],
                                            detail: vec![marker("data-drive-free")], ..Default::default()
                                        }, ..Default::default()
                                    }] })
                                }
                                template data-backups-drive-copy {
                                    dl class="noesis-backup-facts" {
                                        div { dt { "Copied from your HomeServer" } dd {} }
                                    }
                                }
                            }
                        }
                    }
                    (box_sync_dialog())
                    (box_sync_link_dialog())
                    (backups_choice_dialog())
                    (backups_pin_dialog())
                    (backups_drive_dialog())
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
fn modal_seats(host: &str) -> DialogSeats {
    DialogSeats {
        dialog: vec![marker(host)],
        close: vec![marker("data-noesis-dialog-close")],
        ..Default::default()
    }
}

fn drive_location() -> Markup {
    Badge { pill: true, outline: true, seats: vec![marker("data-drive-location")],
        ..Badge::new("Plugged into this HomeSI · USB") }.render()
}

fn drive_overview() -> DriveOverviewCard {
    DriveOverviewCard {
        health: Some(StatusMark::new(MarkTone::Idle, "Not tested yet")),
        meta: Some(String::new()),
        seats: DriveOverviewCardSeats {
            health: vec![marker("data-drive-health")], meta: vec![marker("data-drive-meta")],
            meter: vec![marker("data-drive-meter")], space: vec![marker("data-drive-space")],
            ..Default::default()
        }, ..Default::default()
    }
}

fn backups_drive_dialog() -> Markup {
    let steps = StepStrip {
        items: [("plugged", 1, "Plugged"), ("unlocked", 2, "Unlocked"),
            ("asked", 3, "Asked"), ("active", 4, "Active")]
            .into_iter().map(|(id, number, label)| StepItem {
                id, number, label: label.into(), state: StepState::Pending,
            }).collect(),
        seats: StepStripSeats { root: Some("data-drive-steps") },
    };
    let form = Form {
        method_post: true, autocomplete: Some("off".into()),
        seats: vec![marker("data-drive-passphrase-form")],
        body: html! {
            (Input { label: Some("Backup drive password".into()), name: Some("passphrase".into()),
                kind: Some("password".into()), autocomplete: Some("off".into()), required: true, compact: true,
                ..Input::default() })
            (Button::new("Unlock"))
        }, ..Default::default()
    };
    let action = |title: &str, description: &str, label: &str, row: &str, button: &str| ExplainedActionRow {
        title: title.into(), description: description.into(), hidden: true,
        control: Some(Button { button_type: true, tone: Some(ButtonTone::Secondary),
            seats: vec![marker(button)], ..Button::new(label) }.render()),
        seats: ExplainedActionRowSeats { row: vec![marker(row)], ..Default::default() },
        ..Default::default()
    };
    let sheet = DetailSheet {
        name: "".into(), location: Some(drive_location()), overview: Some(drive_overview()),
        action_list: Some(ExplainedActionList { heading: Some("What you can do".into()), rows: vec![
            action("Unlock this backup drive", "Unlocks this encrypted drive so your HomeServer can save copies to it.", "Unlock drive", "data-drive-unlock-row", "data-drive-unlock"),
            action("Unplug without losing files", "Finishes saving and disconnects this drive cleanly so you can pull the cable without corrupting files.", "Eject safely", "data-drive-eject-row", "data-drive-eject"),
            action("Connect to your HomeServer", "Accepts your HomeServer's request to use this drive for backups.", "Yes, Join Pool", "data-drive-pair-row", "data-drive-pair"),
        ], ..Default::default() }), ..Default::default()
    };
    let dialog = Dialog::new(DialogId::new("backups-drive").expect("static dialog id"),
        "Backup drive", DialogSize::Medium, html! {
            (steps)
            (sheet)
            p data-drive-modal-status role="status" aria-live="polite" {}
            div data-drive-passphrase hidden { (form) }
        }).with_seats(modal_seats("data-backups-drive-modal"));
    dialog.render()
}

fn box_sync_dialog() -> Markup {
    let add = Form {
        seats: vec![marker("data-box-sync-add-form")],
        body: html! {
            label for="box-sync-typed-path" { "Add another folder" }
            div class="noesis-typed-input-row" {
                (Input { id: Some("box-sync-typed-path".into()), kind: Some("text".into()),
                    autocomplete: Some("off".into()), spellcheck: Some(false), disabled: true,
                    placeholder: Some("/home/owner/Projects".into()),
                    seats: vec![marker("data-box-sync-path")], ..Input::default() })
                (Button { disabled: true, ..Button::new("Add") })
            }
        },
        ..Default::default()
    };
    let save = Form {
        method_post: true,
        seats: vec![marker("data-box-sync-form")],
        body: html! {
            (ActionRow { seats: ActionRowSeats { back: vec![marker("data-box-sync-cancel")], confirm: vec![marker("data-box-sync-save")], ..Default::default() },
                ..ActionRow::new(Button::dismiss("Cancel"), Button { disabled: true, ..Button::new("Save") }) })
        },
        ..Default::default()
    };
    let mut dialog = Dialog::new(DialogId::new("box-sync-dialog").expect("static dialog id"),
        "Choose folders to copy", DialogSize::Medium, html! {
            div class="ux-stack" data-box-sync-editor {
                p { "The folders you tick are copied to your HomeServer and kept up to date. Nothing already on your HomeServer is ever deleted." }
                ul class="noesis-folder-rows" data-box-sync-house role="list" {}
                p data-box-sync-house-feedback role="status" aria-live="polite" {}
                ul class="noesis-folder-rows" data-box-sync-typed role="list" {}
                template data-box-sync-house-template { li { (Checkbox::default()) } }
                template data-box-sync-typed-template {
                    li class="noesis-typed-folder" {
                        code class="noesis-path" {}
                        small class="noesis-typed-tag" { "typed" }
                        (Button { button_type: true, tone: Some(ButtonTone::Secondary), ..Button::new("Remove") })
                    }
                }
                (add)
                div class="noesis-typed-result" data-box-sync-typed-result role="status" aria-live="polite" hidden {
                    span data-box-sync-typed-glyph aria-hidden="true" {}
                    code class="noesis-path" data-box-sync-typed-path {}
                    span data-box-sync-typed-message {}
                }
            }
            p data-box-sync-save-feedback role="status" aria-live="polite" {}
        }).with_seats(modal_seats("data-box-sync-dialog"));
    // Keep Add and Save as separate native submits, with Save in the fixed action slot.
    dialog.actions = Some(save.render());
    dialog.render()
}

fn box_sync_link_dialog() -> Markup {
    let form = Form {
        method_post: true,
        autocomplete: Some("off".into()),
        seats: vec![marker("data-box-sync-link-form")],
        body: html! {
            div data-dialog-form-fields {
                p id="box-sync-link-intro" { "Linking lets this HomeSI copy your chosen folders to your HomeServer over your home network. You only need to do this once, and it asks for your HomeServer's PIN, not this HomeSI's." }
                (Input { label: Some("HomeServer Admin PIN".into()), kind: Some("password".into()), compact: true,
                    autocomplete: Some("off".into()), autofocus: true,
                    aria_describedby: Some("box-sync-link-intro".into()),
                    seats: vec![marker("data-box-sync-link-pin")], ..Input::default() })
                p data-box-sync-link-feedback role="status" aria-live="polite" {}
            }
            (ActionRow { seats: ActionRowSeats { back: vec![marker("data-box-sync-link-cancel")], confirm: vec![marker("data-box-sync-link-submit")], ..Default::default() },
                ..ActionRow::new(Button::dismiss("Cancel"), Button::new("Link")) })
        },
        ..Default::default()
    };
    Dialog::new(DialogId::new("box-sync-link").expect("static dialog id"),
        "Link to your HomeServer", DialogSize::Small, form.render())
        .with_seats(modal_seats("data-box-sync-link-dialog")).render()
}

fn backups_choice_dialog() -> Markup {
    let dialog = Dialog::new(DialogId::new("backups-choice").expect("static dialog id"),
        "Choose a backup drive", DialogSize::Medium, html! {
            p data-backups-choice-prompt { "No USB drive is plugged into this HomeSI. Plug one in and it will show up here." }
            template data-backups-choice-button {
                (Button { button_type: true, ..Button::new("") })
            }
            div class="ux-stack" data-backups-choices {}
        }).with_seats(modal_seats("data-backups-choice"));
    dialog.render()
}

fn backups_pin_dialog() -> Markup {
    let form = Form {
        method_post: true,
        autocomplete: Some("off".into()),
        seats: vec![marker("data-backups-pin-form")],
        body: html! {
            div data-dialog-form-fields {
                (DangerCallout { title: "Everything on this drive will be permanently erased".into(),
                    body: "This wipes the whole drive and can't be undone. If anything on it matters to you, copy it somewhere safe first.".into(),
                    meta: vec![html! { p data-backups-pin-drive {} }, html! { p data-backups-pin-state {} }], ..DangerCallout::default() })
                (Input { label: Some("This HomeSI's Admin PIN".into()), name: Some("pin".into()), kind: Some("password".into()), compact: true,
                    autocomplete: Some("off".into()), required: true, autofocus: true,
                    aria_describedby: None, ..Input::default() })
                (Checkbox { label: "I understand everything on this drive will be erased for good.".into(),
                    name: Some("confirm-erase".into()), seats: vec![marker("data-backups-pin-ack")], ..Checkbox::default() })
                p data-backups-pin-feedback role="status" aria-live="polite" {}
            }
            (ActionRow { seats: ActionRowSeats { back: vec![marker("data-backups-cancel")], ..Default::default() },
                ..ActionRow::new(Button::dismiss("Cancel"), Button { button_type: true,
                    tone: Some(ButtonTone::Danger), disabled: true, seats: vec![marker("data-backups-pin-submit")], ..Button::new("Erase and use for backups") }) })
        },
        ..Default::default()
    };
    Dialog::new(DialogId::new("backups-pin").expect("static dialog id"),
        "Erase this drive?", DialogSize::Small, form.render())
        .with_seats(modal_seats("data-backups-pin")).render()
}

fn confirm_dialog() -> Markup {
    Dialog::new(DialogId::new("noesis-confirm").expect("static dialog id"),
        "Confirm action", DialogSize::Small, html! { p id="noesis-confirm-message" data-confirm-message {} })
        .with_seats(modal_seats("data-confirm-dialog"))
        .with_action_row(ActionRow::new(Button::dismiss("Cancel"), Button {
            button_type: true, tone: Some(ButtonTone::Danger), seats: vec![marker("data-confirm-accept")],
            ..Button::new("Confirm")
        })).render()
}

fn admin_pin_dialog() -> Markup {
    let form = Form {
        method_post: true,
        seats: vec![marker("data-admin-form")],
        body: html! {
            div data-dialog-form-fields {
                (Input { label: Some("Household PIN".into()), name: Some("pin".into()), compact: true,
                    kind: Some("password".into()), autocomplete: Some("current-password".into()),
                    required: true, autofocus: true, ..Input::default() })
                p data-admin-feedback role="status" aria-live="polite" {}
            }
            (ActionRow::new(Button::dismiss("Cancel"), Button::new("Enter")))
        },
        ..Default::default()
    };
    Dialog::new(DialogId::new("admin-pin").expect("static dialog id"),
        "Enter Admin Mode", DialogSize::Small, form.render())
        .with_seats(modal_seats("data-admin-modal-backdrop")).render()
}

fn power_modal() -> Markup {
    let tiles = StatTiles {
        label: "Power consumption".into(), row: true,
        tiles: [("Current", "data-power-current"), ("5s avg", "data-power-avg-5"),
            ("30s avg", "data-power-avg-30"), ("60s avg", "data-power-avg-60")]
            .into_iter().map(|(label, hook)| StatTile {
                unit: Some("W".into()), raised: true,
                seats: StatTileSeats { reading: vec![marker(hook)], ..Default::default() },
                ..StatTile::new(label, "—")
            }).collect(),
    };
    let chart = LineChart {
        title: "Power history".into(), subtitle: Some("Last 60s".into()),
        label: "Power consumption over the last 60 seconds".into(), unit: "W".into(),
        seats: LineChartSeats { root: vec![marker("data-power-chart")], ..Default::default() },
        ..Default::default()
    };
    let settings = ManagedRows {
        label: "Power settings".into(), seats: vec![marker("data-admin-only"), marker("data-power-settings-row")],
        rows: vec![ManagedRow {
            name: "Settings".into(), source: Some("".into()),
            source_links: vec![],
            action: Button { tone: Some(ButtonTone::Secondary), size: Some(Size::Small), button_type: true,
                seats: vec![data("data-ui-drilldown-open", "settings".into())], ..Button::new("Open ›") },
            seats: ManagedRowSeats { source: vec![marker("data-power-settings-summary")], ..Default::default() },
        }],
    };
    let factor_input = |hook: &str| Input {
        label: Some("Factor".into()), kind: Some("number".into()), min: Some("0.1".into()),
        max: Some("10.0".into()), step: Some("0.01".into()), compact: true, size: Some(Size::Small),
        seats: vec![marker(hook)], ..Default::default()
    };
    let action = |label: &str, hook: &str, tone| Button {
        tone: Some(tone), size: Some(Size::Small), button_type: true, seats: vec![marker(hook)], ..Button::new(label)
    };
    let cpu = BubbleCard { title: "CPU Calibration".into(), badge: Some("—".into()),
        badge_seats: vec![marker("data-power-source")], body: html! {
        p class="ui-bubble-card__meta" { span data-power-processor {} " · " span data-power-default {} }
        (InlineControlRow { items: html! {
            (factor_input("data-power-factor"))
            (ActionRow::new(
                action("Reset", "data-power-reset", ButtonTone::Secondary),
                action("Save CPU", "data-power-save-cpu", ButtonTone::Primary),
            ))
        }, ..Default::default() })
        p data-power-status role="status" {}
    }, ..Default::default() };
    let gpu = BubbleCard { title: "GPU Calibration".into(), seats: vec![marker("data-power-gpu-card")],
        badge: Some("—".into()), badge_seats: vec![marker("data-power-gpu-source")], body: html! {
        p class="ui-bubble-card__meta" { span data-power-gpu-rev {} " · " span data-power-gpu-default {} }
        (InlineControlRow { items: html! {
            (factor_input("data-power-gpu-factor"))
            (ActionRow::new(
                action("Reset GPU", "data-power-gpu-reset", ButtonTone::Secondary),
                action("Save GPU", "data-power-gpu-save", ButtonTone::Primary),
            ))
        }, ..Default::default() })
        p data-power-gpu-status role="status" {}
    }, ..Default::default() };
    let breakdown = BubbleCard { title: "Breakdown".into(), seats: vec![marker("data-power-breakdown-card")],
        body: html! { div data-power-breakdown-list { p { "CPU (RAPL): " span data-power-cpu-watts {} } div data-power-gpu-rows {} } },
        ..Default::default() };
    DrillDown {
        overview: html! { div class="ui-stacked-cards" {
            (tiles) (chart) div data-power-breakdown-container hidden { (breakdown) } (settings)
        } },
        views: vec![DrillDownView {
            title: "Settings".into(), title_id: Some("power-settings-title".into()), back_label: "← Back".into(),
            body: html! { div class="ui-stacked-cards" { (cpu) div data-power-gpu-container hidden { (gpu) } } },
            seats: DrillDownViewSeats { section: vec![data("data-ui-drilldown-view", "settings".into()), marker("data-admin-only")],
                back: vec![marker("data-ui-drilldown-back")] }, ..Default::default()
        }],
        seats: DrillDownSeats { root: vec![marker("data-ui-drilldown"), marker("data-power-modal")],
            overview: vec![data("data-ui-drilldown-view", "overview".into())] }, ..Default::default()
    }.render()
}

fn indicator_dialog() -> Markup {
    let mut seats = modal_seats("data-indicator-modal-backdrop");
    seats.title.push(marker("data-indicator-title"));
    let dialog = Dialog::new(DialogId::new("indicator-modal").expect("static dialog id"),
        "Indicator details", DialogSize::Medium, html! {
            div data-indicator-content role="status" aria-live="polite" {}
            template data-power-modal-template {
                (power_modal())
            }
            template data-power-gpu-row-template {
                p { span data-power-gpu-label {} ": " span data-power-gpu-watts {} }
            }
            template data-indicator-template="internet" {
                div class="internet-status-modal" data-indicator-body="internet" data-bind-attr="data-internet-state:internet.status" {
                    (BubbleCard { title: "".into(), body: html! {
                        div data-indicator-status { (StatusMark::new(MarkTone::Idle, "Checking…")) }
                        p data-internet-note hidden {}
                        p data-internet-signal data-admin-only data-bind="internet.signal" data-bind-show="internet.signal" hidden {}
                    }, ..Default::default() })
                    div class="speed-test-section" {
                        (BubbleCard { title: "Speed Test".into(), seats: vec![marker("data-admin-only")], body: html! {
                            (StatTiles { label: "Speed test results".into(), row: true,
                                tiles: [("download", "Download", "Mbps"), ("upload", "Upload", "Mbps"), ("latency", "Latency", "ms")]
                                    .into_iter().map(|(key, label, unit)| StatTile {
                                        unit: Some(unit.into()),
                                        seats: StatTileSeats { reading: vec![data("data-speed-value", key.into())], ..Default::default() },
                                        ..StatTile::new(label, "—")
                                    }).collect() })
                            (InlineControlRow { items: html! {
                                (Button { tone: Some(ButtonTone::Primary), button_type: true, seats: vec![marker("data-speed-test")],
                                    ..Button::new("Run Speed Test") })
                            }, ..Default::default() })
                            (ResultLine { seats: ResultLineSeats { line: vec![marker("data-speed-message")], ..Default::default() }, ..Default::default() })
                        }, ..Default::default() })
                    }
                }
            }
            template data-indicator-template="services" {
                div class="services-status-modal" data-indicator-body="services" {
                    p class="services-status-intro" { "Everything your HomeSI is running right now. Green means working, red means stopped, yellow means partly up, and grey means it couldn't be checked." }
                    p data-services-empty hidden { "No services on this box." }
                    ul class="service-status-list" data-services-list hidden {}
                }
            }
            template data-service-row-template {
                li class="service-status-item" {
                    div class="service-item-content" {
                        div class="service-item-info" {
                            span class="service-description" data-service-description { (StatusMark::new(MarkTone::Idle, "Unknown")) }
                            span class="service-subtitle" data-service-subtitle hidden {}
                            div class="service-meta-pills" data-service-pills hidden {}
                        }
                        div class="service-item-anchor" {
                            span class="service-name" data-service-name {}
                        }
                    }
                }
            }
            @for kind in ["tailscale", "openvpn"] {
                template data-indicator-template=(kind) {
                    div data-indicator-body=(kind) {
                        (BubbleCard { title: "".into(), body: html! {
                            div data-indicator-status { (StatusMark::new(MarkTone::Idle, "Checking…")) }
                        }, ..Default::default() })
                    }
                }
            }
        }).with_seats(seats);
    dialog.render()
}

fn restart_dialog() -> Markup {
    let dialog = Dialog::new(DialogId::new("restart-modal").expect("static dialog id"),
        "Restart Services", DialogSize::Medium, html! {
            template data-restart-row {
                (ManagedRow { name: String::new(), source: Some(String::new()),
                    source_links: vec![],
                    action: Button { button_type: true, ..Button::new("Restart") },
                    seats: ManagedRowSeats { name: vec![marker("data-restart-label")], source: vec![marker("data-restart-here")], ..Default::default() } })
            }
            (ManagedRows { label: "Restartable services".into(), rows: vec![], seats: vec![marker("data-restart-rows"), marker("data-initial-hidden")] })
            p data-restart-feedback role="status" aria-live="polite" {}
        }).with_seats(modal_seats("data-restart-modal-backdrop"));
    dialog.render()
}

fn secrets_dialog() -> Markup {
    let mut seats = modal_seats("data-secret-modal-backdrop");
    seats.dialog.push(marker("data-keys-modal"));
    let dialog = Dialog::new(DialogId::new("secrets-modal").expect("static dialog id"),
        "Your Keys", DialogSize::Large, html! {
            (Paragraph { text: "Manage the keys and passwords that let your apps and services connect.".into() })
            p data-secrets-feedback role="status" aria-live="polite" {}
            template data-named-key-about-input {
                (Input { label: Some("About (optional, not secret)".into()), name: Some("about".into()),
                    autocomplete: Some("off".into()), ..Input::default() })
            }
            div id="secrets-modal-slot" data-secrets-slot {}
        }).with_seats(seats);
    dialog.render()
}

fn git_identity_dialog() -> Markup {
    let form = Form {
        method_post: true,
        action: Some("/git-identity".into()),
        autocomplete: Some("off".into()),
        seats: vec![marker("data-git-identity-form")],
        body: html! {
            div data-dialog-form-fields {
                (Paragraph { text: "Only needed if you use Git on this box. It adds your name and email to the changes you save with Git, so others know who made them.".into() })
                @for (name, label, kind, example) in [("name", "Name", "text", "Jane Doe"), ("email", "Email", "email", "jane@home.arpa")] {
                    (Input { label: Some(label.into()), name: Some(name.into()), kind: Some(kind.into()),
                        placeholder: Some(example.into()), required: true, disabled: true, ..Input::default() })
                }
                p data-git-identity-feedback role="status" aria-live="polite" {}
            }
            (ActionRow::new(Button::dismiss("Cancel"), Button { disabled: true,
                seats: vec![marker("data-git-identity-save")], ..Button::new("Save") }))
        },
        ..Default::default()
    };
    Dialog::new(DialogId::new("git-identity-modal").expect("static dialog id"),
        "Git Identity", DialogSize::Small, form.render())
        .with_seats(modal_seats("data-git-identity-modal-backdrop")).render()
}

fn add_portal_dialog() -> Markup {
    let form = Form {
        method_post: true,
        seats: vec![marker("data-portal-add")],
        body: html! {
            div class="portal-form" data-dialog-form-fields {
                @for (name, label, dot, example) in [
                    ("name", "Name", xenia_kit::explain_dot!("Name", "The name on the tile.", Limit, "Two portals can't share a name."), "Jellyfin"),
                    ("description", "Description", xenia_kit::explain_dot!("Description", "One short line under the name.", Does, "It tells everyone in the house what the tile is for."), "Family movies and shows"),
                    ("localURL", "Address", xenia_kit::explain_dot!("Address", "Where the tile takes you, on your home network or anywhere on the web, like https://jellyfin.home.arpa.", Put, "A page on this box works too, like /manual/."), "https://jellyfin.home.arpa")
                ] {
                    div {
                        div class="ui-inline-explain-head" { label for=(format!("portal-{name}")) { (label) } (dot) }
                        (Input { id: Some(format!("portal-{name}")), name: Some(name.into()), maxlength: Some(2048),
                            placeholder: Some(example.into()), autofocus: name == "name", ..Input::default() })
                        @if name == "name" { p class="error-text" data-portal-name-error role="alert" hidden {} }
                    }
                }
                div {
                    div class="ui-inline-explain-head" { span class="ui-inline-explain-head__title" { "Kind" } span data-portal-kind-dot { (portal_kind_dot(None)) } }
                    (Choice { name: "type".into(), label: "Kind".into(), options: vec![
                        ChoiceOption { value: "link".into(), icon: "fa-link".into(), title: "Just a link".into(), line: "Opens a page. Nothing on this box to watch.".into(), checked: true, ..ChoiceOption::default() },
                        ChoiceOption { value: "systemd".into(), icon: "fa-cog".into(), title: "App on this box".into(), line: "Runs here all the time. Starts, stops, and restarts cleanly on its own.".into(), checked: false, ..ChoiceOption::default() },
                        ChoiceOption { value: "script".into(), icon: "fa-scroll".into(), title: "Script-started".into(), line: "One-shot setup script. State isn't reversible, so you restart the box to reset it.".into(), checked: false, ..ChoiceOption::default() },
                    ], seats: vec![], ..Default::default() })
                }
                (CollapsibleBubble { title: "More options".into(), line: "Programs and port".into(), open: false, seats: vec![marker("data-portal-more"), marker("data-portal-service-fields")], body: html! {
                    div {
                        div class="ui-inline-explain-head" { label for="portal-services" { "Programs that run it" } (xenia_kit::explain_dot!("Programs that run it", "The background programs behind this app, like jellyfin.", Put, "Separate several with commas.", Limit, "The box watches whether they're running.")) }
                        (Input { id: Some("portal-services".into()), name: Some("services".into()), placeholder: Some("jellyfin".into()), ..Input::default() })
                    }
                    div {
                        div class="ui-inline-explain-head" { label for="portal-port" { "Port" } (xenia_kit::explain_dot!("Port", "The number the app listens on, like 8096.", Put, "Use a number from 1 to 65535.")) }
                        (Input { id: Some("portal-port".into()), name: Some("port".into()), kind: Some("number".into()),
                            min: Some("1".into()), max: Some("65535".into()), placeholder: Some("8096".into()), ..Input::default() })
                    }
                }, ..Default::default() })
                p class="error-text" data-portal-add-error role="alert" hidden {}
            }
            (ActionRow::new(Button::dismiss("Cancel"), Button::new("Add Portal")))
        },
        ..Default::default()
    };
    Dialog::new(DialogId::new("add-portal").expect("static dialog id"),
        "Add Portal", DialogSize::Medium, form.render())
        .with_seats(modal_seats("data-add-portal-modal")).render()
}

fn data(name: &str, value: String) -> DataSeat { DataSeat::new(name, Some(value)).expect("static data seat") }
fn raised_tile(title: &str, glyph: &str, reading: &str) -> StatTile {
    let mut tile = StatTile::new(title, reading);
    tile.raised = true;
    tile.glyph = Some(glyph.into());
    tile
}
fn system_tile(title: &str, glyph: &str, path: &str, meter: Option<&Meter>, gpu: bool) -> StatTile {
    let mut tile = raised_tile(title, glyph, meter.and_then(|m| m.label.as_deref()).unwrap_or("—"));
    tile.percent = meter.and_then(|m| m.width).map(|width| width.clamp(0.0, 100.0) as u8);
    tile.detail = meter.and_then(|m| m.details.clone());
    tile.seats = StatTileSeats {
        tile: if gpu { vec![data("data-bind-show", "system.gpu".into())] } else { vec![] },
        reading: vec![data("data-bind", format!("system.{path}.label"))],
        unit: vec![],
        meter: vec![data("data-bind-attr", format!("value:system.{path}.width"))],
        detail: vec![data("data-bind", format!("system.{path}.details")), data("data-bind-show", format!("system.{path}.details"))],
        ..Default::default()
    };
    if meter.and_then(|m| m.width).is_none() { tile.seats.meter.push(data("data-initial-hidden", "true".into())); }
    tile
}

pub fn render_your_keys_body(state: &Document, vault_state: VaultAutoUnlockState, message: Option<&str>, error: bool) -> Markup {
    let secret_kind = |minlength, maxlength| KeyFormKind::SecretValue {
        value_name: "value".into(), value_label: "New Key Value".into(),
        verify_label: "Verify New Key Value".into(), minlength, maxlength,
    };
    let mut entries = Vec::new();
    for (index, entry) in state.secrets.builtin.iter().enumerate() {
        let Some(name) = entry.display.name.as_deref() else { continue };
        let (present, summary) = match entry.posture.as_deref() {
            Some("forge") => (state.forge.token_present, Some(&state.forge.summary)),
            Some("woodpecker") => (state.woodpecker.token_present, Some(&state.woodpecker.summary)),
            _ => (None, None),
        };
        let about = entry.display.about.clone().or_else(|| summary.filter(|text| !text.is_empty()).cloned());
        entries.push(KeyEntry {
            id: format!("builtin-{index}"), label: entry.display.label.clone().unwrap_or_else(|| name.into()),
            about, state: if present == Some(true) { KeyEntryState::Set } else { KeyEntryState::Unset },
            status_label: None, prompt: None,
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
    YourKeysBody { blurb: "These are your appliance and personal vault keys. Values are never shown back to you.".into(),
        status_message: message.map(str::to_owned), status_error: error, vault_auto_unlock: Some(vault_auto_unlock),
        entries, add_entry: Some(add), ..Default::default() }.render()
}

fn admin_tabs(state: &Document) -> SubTabs {
    let mut temperature = raised_tile("Temperature", "℃", state.system.temperature.as_deref().unwrap_or("—"));
    temperature.seats.reading.push(data("data-bind", "system.temperature".into()));
    let mut uptime = raised_tile("Uptime", "◷", state.system.uptime.as_deref().unwrap_or("—"));
    uptime.seats.reading.push(data("data-bind", "system.uptime".into()));
    let mut gpu = system_tile("GPU", "▦", "gpu", state.system.gpu.as_ref(), true);
    if state.system.gpu.is_none() { gpu.seats.tile.push(data("data-initial-hidden", "true".into())); }
    let system = StatTiles { label: "System".into(), tiles: vec![
        system_tile("CPU", "↗", "cpu", Some(&state.system.cpu), false),
        system_tile("RAM", "◒", "ram", Some(&state.system.ram), false),
        system_tile("Storage", "⌂", "disk", Some(&state.system.disk), false), temperature, uptime, gpu,
    ], row: false };
    let marker = |name: &str| DataSeat::new(name, None).expect("static data seat");

    let empty_updates = EmptyState { title: "Nothing waiting".into(), why: Some("There are no updates waiting for your decision.".into()), next: Some("Check back later for updates.".into()), ..Default::default() };
    let update_card = |silenced, diff| UpdateCard { silenced, diff, sentence: Some(String::new()), seats: UpdateCardSeats { feedback: vec![marker("data-update-feedback")], ..Default::default() }, ..Default::default() };
    let waiting = update_card(false, Some(String::new()));
    let silenced = update_card(true, Some(String::new()));
    let no_diff = update_card(false, None);
    let silenced_no_diff = update_card(true, None);
    let update_frame = UpdateCards { label: "Updates".into(), cards: vec![] };
    let silenced_frame = UpdateCards { label: "Updates".into(), cards: vec![silenced.clone()] };
    let bluetooth = Switch { label: "Bluetooth".into(), disabled: true, seats: vec![marker("data-bluetooth-switch")], ..Default::default() };
    let tab = |id: &str, label: &str, content: Markup| SubTab { id: id.into(), label: label.into(), content, ..Default::default() };
    use xenia_kit::ux::{Skeleton, SkeletonChild, Slot};
    let status_slot = Slot::new("update-status", "update-status", html! {
        div class="scaffold-slot-pending" data-scaffold-status="pending" role="status" { "Loading update status…" }
        div data-updates-slot-body hidden { (update_status_card()) }
    }).expect("static status slot");
    let interactables_slot = Slot::new("update-interactables", "update-interactables", html! {
        div class="scaffold-slot-pending" data-scaffold-status="pending" role="status" { "Loading pending files…" }
        div data-updates-slot-body hidden {
            template data-updates-empty { (empty_updates.clone()) } template data-updates-frame { (update_frame) } template data-updates-silenced-frame { (silenced_frame) } template data-update-waiting { (waiting) } template data-update-silenced { (silenced) } template data-update-no-diff { (no_diff) } template data-update-silenced-no-diff { (silenced_no_diff) } div data-updates-list { (empty_updates) }
        }
    }).expect("static interactables slot");
    let mut updates = tab("updates", "Updates", html! {
        (Skeleton::new("noesis", "1").expect("static skeleton").with_children(vec![SkeletonChild::Slot(status_slot), SkeletonChild::Slot(interactables_slot)]))
    });
    updates.count = Some("—".into());
    SubTabs { scope: "admin".into(), label: "Admin sections".into(), depth: 1, selected: Some("system".into()), tabs: vec![
        tab("system", "System", html! {
            div class="noesis-admin-panes" {
                section class="noesis-admin-pane ui-pane-frame" data-pane-tone="accent" data-admin-pane="stats" aria-labelledby="admin-stats-title" {
                    div class="noesis-place-label ui-pane-frame__head" { span id="admin-stats-title" { "System Stats" } }
                    (system)
                }
                section class="noesis-admin-pane ui-pane-frame" data-pane-tone="info" data-admin-pane="controls" data-admin-only aria-label="System controls" {
                    div class="noesis-admin-banner" {
                        div class="noesis-admin-power-actions" {
                            div data-power-shutdown-open {
                                (Button { button_type: true, tone: Some(ButtonTone::Danger), crown_dialog_open: Some(power_shutdown_dialog_id()), ..Button::new("Shutdown") })
                            }
                            div data-power-reboot-open {
                                (Button { button_type: true, tone: Some(ButtonTone::Warning), crown_dialog_open: Some(power_reboot_dialog_id()), ..Button::new("Reboot") })
                            }
                            div class="noesis-restart-action" data-restart-open {
                                (Button { button_type: true, tone: Some(ButtonTone::Secondary), seats: vec![marker("data-admin-only")], ..Button::new("Restart Services") })
                            }
                        }
                    }
                    div class="noesis-admin-section" data-admin-section="secrets" aria-labelledby="admin-secrets-title" {
                        div class="noesis-place-label ui-pane-frame__head" { span id="admin-secrets-title" { "Secrets & Access" } }
                        div class="noesis-admin-pills" {
                            div class="noesis-secrets-action" data-secrets-open { (Button { button_type: true, tone: Some(ButtonTone::Secondary), seats: vec![marker("data-admin-only")], ..Button::new("Your Keys") }) }
                            div data-admin-password-open {
                                (Button { tone: Some(ButtonTone::Secondary), crown_dialog_open: Some(admin_password_dialog_id()), ..Button::new("Admin Password") })
                            }
                            div class="noesis-git-identity-action" data-git-identity-open { (Button { button_type: true, tone: Some(ButtonTone::Secondary), seats: vec![marker("data-admin-only")], ..Button::new("Git Identity") }) }
                        }
                        div {
                            (Switch { label: "Require PIN".into(), description: Some("Ask for the household PIN before opening Admin and for protected actions.".into()), disabled: true, seats: vec![marker("data-pin-switch")], ..Default::default() })
                            p class="noesis-wifi-feedback" data-pin-feedback role="status" aria-live="polite" {}
                        }
                    }
                    div class="noesis-admin-section" data-admin-section="connections" aria-labelledby="admin-connections-title" {
                        div class="noesis-place-label ui-pane-frame__head" { span id="admin-connections-title" { "Connections" } }
                        div class="noesis-admin-connections-row" {
                            div data-admin-only data-hermes-matrix-open {
                                (Button { tone: Some(ButtonTone::Secondary), crown_dialog_open: Some(hermes_matrix_dialog_id()), ..Button::new("Matrix") })
                            }
                            div data-wifi-open hidden {
                                (Button { tone: Some(ButtonTone::Secondary), crown_dialog_open: Some(wifi_dialog_id()), ..Button::new("Wi-Fi") })
                            }
                            div class="noesis-bluetooth-controls" data-bluetooth-controls hidden {
                                template data-bluetooth-row { (bluetooth) }
                                div data-bluetooth-rows {}
                                p class="noesis-wifi-feedback" data-bluetooth-feedback role="status" aria-live="polite" {}
                            }
                        }
                    }
                }
            }
        }), tab("drives", "Drives", admin_drives()), updates,
    ], ..Default::default() }
}

fn admin_drives() -> Markup {
    use xenia_kit::ux::{Card, CardBody, CardState};
    use xenia_kit::composite::{DetailDanger, DetailDangerSeats, DetailFact, DetailGroup, DetailSheetSeats};
    let seat = |name| vec![marker(name)];
    let card = Card { state: Some(CardState::Clickable), seats: seat("data-drive-card"),
        body: CardBody::Markup(html! {
            span class="disk-card-icon" aria-hidden="true" { "▣" }
            span class="disk-card-copy" {
                strong data-drive-card-label {}
                span data-drive-card-device {}
                span data-drive-card-status {}
                span class="disk-space" data-drive-card-space hidden {
                    meter min="0" max="100" value="0" aria-label="Space used" {}
                    span data-drive-card-space-text {}
                }
                span class="disk-card-hint" { "Tap for details" }
            }
        }), ..Default::default() };
    let group = |label: &str, facts: &[(&str, &str)]| DetailGroup { label: label.into(),
        facts: facts.iter().map(|(label, key)| DetailFact { label: (*label).into(), value: String::new(),
            seats: vec![data("data-drive-fact", (*key).into())] }).collect(), ..Default::default() };
    let sheet = DetailSheet {
        glyph: Some("▣".into()), name: "Drive".into(), subtitle: Some(String::new()),
        role: Some(StatusMark::new(MarkTone::Idle, "Drive")),
        location: Some(drive_location()), overview: Some(drive_overview()),
        action_list: Some(ExplainedActionList { heading: Some("What you can do".into()),
            seats: ExplainedActionListSeats { list: seat("data-drive-options"), ..Default::default() },
            ..Default::default() }),
        danger: Some(DetailDanger { summary: "Advanced & destructive tools".into(),
            facts: vec![group("Drive", &[("Device", "device"), ("Partition", "partition"), ("Serial", "serial")]),
                group("Storage", &[("Filesystem", "filesystem"), ("Encryption", "encryption"), ("Mounted at", "mount")])],
            note: Some("Drive is mounted, in use, or its state is unavailable — eject or unmount it before wiping or arming as NAS backup.".into()),
            seats: DetailDangerSeats { details: seat("data-drive-danger"), note: seat("data-drive-danger-note"), actions: seat("data-drive-danger-options") }, ..Default::default() }),
        seats: DetailSheetSeats { name: seat("data-drive-sheet-name"), subtitle: seat("data-drive-sheet-subtitle"),
            role: seat("data-drive-sheet-role"), ..Default::default() },
        ..Default::default()
    };
    let sheet_dialog = Dialog::new(DialogId::new("admin-drive-sheet").expect("literal dialog id"), "Drive details", DialogSize::Large, html! {
        (sheet)
        div data-drive-result hidden role="status" aria-live="polite" {}
    })
        .with_seats(modal_seats("data-drive-sheet-dialog"));
    let confirm = Dialog::new(DialogId::new("admin-drive-confirm").expect("literal dialog id"), "Confirm destructive action", DialogSize::Small, html! {
        (DangerCallout { title: "ALL DATA WILL BE PERMANENTLY LOST".into(),
            body: "This erases EVERYTHING on this drive and cannot be undone. Back up anything you want to keep before continuing.".into(),
            meta: vec![html! { p data-drive-confirm-target {} }], ..DangerCallout::default() })
        p data-drive-confirm-prompt {}
        (Input { label: Some("Type the device name".into()), name: Some("device".into()), autocomplete: Some("off".into()), compact: true, seats: seat("data-drive-confirm-name"), ..Default::default() })
        (Input { label: Some("Appliance Skeleton Key".into()), name: Some("passphrase".into()), kind: Some("password".into()), autocomplete: Some("off".into()), compact: true, seats: seat("data-drive-confirm-phrase"), ..Default::default() })
        p data-drive-confirm-feedback role="status" aria-live="polite" {}
    }).with_seats(modal_seats("data-drive-confirm"))
      .with_action_row(ActionRow { seats: ActionRowSeats { confirm: seat("data-drive-confirm-submit"), ..Default::default() },
          ..ActionRow::new(Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") }, Button { button_type: true, tone: Some(ButtonTone::Danger), ..Button::new("Confirm") }) });
    let unlock = Dialog::new(DialogId::new("admin-drive-unlock").expect("literal dialog id"), "Unlock backup drive", DialogSize::Small, html! {
        (Input { label: Some("Drive passphrase".into()), name: Some("passphrase".into()), kind: Some("password".into()), autocomplete: Some("off".into()), compact: true, seats: seat("data-drive-unlock-phrase"), ..Default::default() })
        p data-drive-unlock-feedback role="status" aria-live="polite" {}
    }).with_seats(modal_seats("data-drive-unlock"))
      .with_action_row(ActionRow { seats: ActionRowSeats { confirm: seat("data-drive-unlock-submit"), ..Default::default() },
          ..ActionRow::new(Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") }, Button { button_type: true, ..Button::new("Unlock") }) });
    let action = |label: &str, key: &str, danger: bool| Button { button_type: true,
        tone: Some(if danger { ButtonTone::Danger } else { ButtonTone::Secondary }),
        seats: vec![data("data-drive-action", key.into())], ..Button::new(label) };
    html! {
        (PaneFrame { tone: PaneTone::Success, title: Some("Connected drives".into()),
            head_actions: Some(Button { button_type: true, tone: Some(ButtonTone::Secondary), size: Some(Size::Small),
                seats: seat("data-admin-drives-refresh"), ..Button::new("Refresh") }.render()), body: html! {
            p data-admin-drives-status role="status" aria-live="polite" { "Select Drives to load connected drives." }
            div class="disk-list" data-admin-drives-list {}
        }, ..Default::default() })
        template data-drive-card-template { (card) }
        template data-drive-empty-template { (Card { body: CardBody::Text("No connected drives found.".into()), ..Default::default() }) }
        template data-drive-sheet { (sheet_dialog) }
        template data-drive-action-row-template { (ExplainedActionRow {
            seats: ExplainedActionRowSeats { title: seat("data-drive-action-title"), description: seat("data-drive-action-description"),
                control: seat("data-drive-action-control"), ..Default::default() }, ..Default::default()
        }) }
        template data-drive-confirm-dialog { (confirm) }
        template data-drive-unlock-dialog { (unlock) }
        template data-drive-button-unlock { (action("Unlock", "unlock", false)) }
        template data-drive-button-eject { (action("Eject safely", "eject", false)) }
        template data-drive-button-open { (action("Open", "open", false)) }
        template data-drive-button-drive-eject { (action("Eject safely", "drive-eject", false)) }
        template data-drive-button-sync { (action("Sync now", "sync", false)) }
        template data-drive-button-health { (action("Drive health", "health", false)) }
        template data-drive-button-format { (action("Arm as NAS backup", "format", true)) }
        template data-drive-button-wipe { (action("Wipe drive", "wipe", true)) }
    }
}

fn power_shutdown_dialog_id() -> DialogId {
    DialogId::new("noesis-power-shutdown-dialog").expect("static dialog id")
}

fn power_shutdown_dialog() -> Markup {
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { button_type: true, tone: Some(ButtonTone::Danger), ..Button::new("Shut Down") },
    );
    actions.seats.confirm.push(marker("data-power-shutdown-confirm"));
    Dialog::new(power_shutdown_dialog_id(), "Shut down this box?", DialogSize::Small, html! {
        (Paragraph { text: "This box and its services will be unavailable until you turn it back on.".into() })
        p data-power-shutdown-feedback role="status" aria-live="polite" {}
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() })
        .with_action_row(actions).render()
}

fn power_reboot_dialog_id() -> DialogId {
    DialogId::new("noesis-power-reboot-dialog").expect("static dialog id")
}

fn power_reboot_dialog() -> Markup {
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { button_type: true, ..Button::new("Reboot") },
    );
    actions.seats.confirm.push(marker("data-power-reboot-confirm"));
    Dialog::new(power_reboot_dialog_id(), "Reboot this box?", DialogSize::Small, html! {
        (Paragraph { text: "This box and its services will be temporarily unavailable while it restarts.".into() })
        p data-power-reboot-feedback role="status" aria-live="polite" {}
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() })
        .with_action_row(actions).render()
}

fn admin_password_dialog_id() -> DialogId {
    DialogId::new("noesis-admin-password").expect("static dialog id")
}

fn admin_password_dialog() -> Markup {
    let row = |label: &str, name: &str, new_password| SettingRow {
        label: label.into(),
        field: Some(SettingField { name: name.into(), new_password, ..Default::default() }),
        ..Default::default()
    };
    let mut confirm = row("Confirm New Password", "confirm_password", true);
    confirm.seats = SettingRowSeats {
        status: vec![marker("data-admin-password-match")],
        feedback: vec![marker("data-admin-password-feedback")],
    };
    let rows = SettingRows { label: "Admin password fields".into(), rows: vec![
        row("Current Admin Password", "old_password", false),
        row("New Admin Password", "new_password", true),
        confirm,
    ] };
    let warning = Paragraph { text: "Your Admin Password is used for the owner login and the vault. Changing it updates both. Keep your recovery key somewhere safe.".into() };
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { disabled: true, ..Button::new("Update Password") },
    );
    actions.seats.confirm.push(marker("data-admin-password-update"));
    let form = Form { method_post: true, body: html! {
        div data-dialog-form-fields { (warning) (rows) }
        (actions)
    }, ..Form::default() };
    Dialog::new(admin_password_dialog_id(), "Update Admin Password", DialogSize::Medium, form.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
}

fn wifi_dialog_id() -> DialogId {
    DialogId::new("noesis-wifi-dialog").expect("static dialog id")
}

fn wifi_dialog() -> Markup {
    let button = |label: &str, hook: &str, tone| Button { button_type: true, tone: Some(tone),
        size: Some(Size::Small), seats: vec![marker(hook)], ..Button::new(label) };
    let row = |hook: &str, label: &str| ManagedRow {
        name: String::new(), source: Some(String::new()),
        source_links: vec![],
        action: button(label, hook, ButtonTone::Secondary),
        seats: ManagedRowSeats { row: vec![marker("data-wifi-net-row")], name: vec![marker("data-wifi-net-name")],
            source: vec![marker("data-wifi-net-detail")], ..Default::default() },
    };
    let adapter = BubbleCard { title: "Adapter & Radio".into(), body: html! {
        p data-wifi-active-summary { "Checking connection…" }
        template data-wifi-row { (Switch { label: "Wi-Fi radio".into(), disabled: true,
            seats: vec![marker("data-wifi-switch")], ..Default::default() }) }
        div data-wifi-rows {}
    }, ..Default::default() };
    let available = BubbleCard { title: "Available Networks".into(), body: html! {
        (button("Rescan", "data-wifi-rescan", ButtonTone::Secondary))
        template data-wifi-scan-row { (row("data-wifi-net-action", "Connect")) }
        template data-wifi-connected-badge { (Badge { text: "Connected".into(), pill: true, outline: true, ..Default::default() }) }
        (ManagedRows { label: "Available networks".into(), rows: vec![], seats: vec![marker("data-wifi-scan-list")] })
        div class="noesis-wifi-join" data-wifi-join-form hidden {
            p data-wifi-join-name {}
            (Input { label: Some("Password".into()), kind: Some("password".into()), autocomplete: Some("off".into()),
                seats: vec![marker("data-wifi-password")], ..Input::default() })
            (InlineControlRow { items: html! {
                (button("Cancel", "data-wifi-join-cancel", ButtonTone::Secondary))
                (button("Join", "data-wifi-join-submit", ButtonTone::Primary))
            }, ..Default::default() })
        }
    }, ..Default::default() };
    let saved = BubbleCard { title: "Saved Networks".into(), body: html! {
        template data-wifi-saved-row { (row("data-wifi-net-action", "Forget")) }
        (ManagedRows { label: "Saved networks".into(), rows: vec![], seats: vec![marker("data-wifi-saved-list")] })
        p data-wifi-saved-status hidden {}
    }, ..Default::default() };
    Dialog::new(wifi_dialog_id(), "Wi-Fi", DialogSize::Medium, html! {
        div class="noesis-wifi-dialog" { (adapter) (available) (saved)
            p data-wifi-feedback role="status" aria-live="polite" {} }
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
}

fn hermes_matrix_dialog_id() -> DialogId {
    DialogId::new("noesis-hermes-matrix-dialog").expect("static dialog id")
}

fn hermes_matrix_dialog() -> Markup {
    let mut actions = ActionRow::new(Button::dismiss("Cancel"), Button { disabled: true, ..Button::new("Connect") });
    actions.seats.confirm.push(marker("data-hermes-matrix-save"));
    let form = Form {
        method_post: true,
        action: Some("/hermes-matrix".into()),
        autocomplete: Some("off".into()),
        seats: vec![marker("data-hermes-matrix-form")],
        body: html! {
            div data-dialog-form-fields {
                (Paragraph { text: "Message your assistant from Agora or any Matrix chat app, at home or away when remote access is enabled. In a one-to-one chat it always replies. In a group room, mention Hermes by name to get a reply.".into() })
                div class="ui-inline-explain-head" {
                    div data-hermes-matrix-explain { (hermes_matrix_dot(None)) }
                    div data-hermes-matrix-guide {}
                }
                div class="matrix-status-chips" data-hermes-matrix-status role="status" {
                    span { "Chat connection: Checking…" }
                    span { "Assistant account: Checking…" }
                    span { "Saved sign-in: Checking…" }
                }
                (Input {
                    label: Some("Matrix server address".into()),
                    name: Some("homeserver".into()),
                    kind: Some("url".into()),
                    placeholder: Some("https://matrix.home.arpa".into()),
                    required: true,
                    ..Input::default()
                })
                (Input {
                    label: Some("Assistant sign-in token (optional)".into()),
                    name: Some("access_token".into()),
                    kind: Some("password".into()),
                    autocomplete: Some("new-password".into()),
                    placeholder: Some("Leave blank to use the one already saved".into()),
                    ..Input::default()
                })
                (Input {
                    label: Some("Who can message your assistant".into()),
                    name: Some("allowed_users".into()),
                    placeholder: Some("@owner:home.arpa".into()),
                    ..Input::default()
                })
                (Checkbox {
                    label: "Let everyone with an account on your Matrix server message the assistant".into(),
                    name: Some("allow_all_users".into()),
                    ..Checkbox::default()
                })
                p data-hermes-matrix-feedback role="status" aria-live="polite" {}
            }
            (actions)
        },
        ..Form::default()
    };
    Dialog::new(hermes_matrix_dialog_id(), "Chat with your assistant", DialogSize::Medium, form.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() })
        .render()
}

fn memory_max_dialog() -> Dialog {
    let seats = |name| vec![marker(name)];
    let view_seats = |view: &str| vec![data("data-memory-nap-view", view.into())];
    let button = |label: &str, tone| Button {
        button_type: true, tone, disabled: true, size: Some(Size::Small), ..Button::new(label)
    };
    let nap_toggle = Checkbox {
        label: "Run Nap automatically".into(), name: Some("memory-nap-toggle".into()),
        disabled: true, ..Default::default()
    };
    let nap_run = button("Run Nap now", None);
    // The kit renders DrillDownRows through DrillDown. Keep this row in the Nap card;
    // its target is a sibling of the outer overview, not another nested view.
    let filter_row = DrillDown {
        rows_label: "Nap settings".into(),
        rows: vec![DrillDownRow {
            label: "Filter rules · what Nap hides".into(),
            seats: DrillDownRowSeats { button: seats("data-memory-nap-filter-open"), ..Default::default() },
            ..Default::default()
        }],
        ..Default::default()
    };
    let built_in = BubbleCard {
        title: "Memory Max · Stored on your second drive · Checking…".into(),
        title_id: Some("memory-max-drive-label".into()),
        body: html! {
            p { "Memory Max is your assistant's long-term memory. It keeps what it learns on this box's second drive. The Text-to-Text model decides which facts are worth saving, and the Search model pulls up the right ones when they matter." }
            p data-memory-drive-notice role="status" hidden {}
        },
        ..Default::default()
    };
    let nap = BubbleCard {
        title: "Nap · Free tidy-up, right here".into(),
        title_id: Some("memory-nap-label".into()),
        badge: Some("Local".into()),
        badge_tone: Some(Tone::Success),
        seats: seats("data-memory-nap"),
        body: html! {
            p id="memory-nap-copy" { "Memory piles up clutter over time: repeats, out-of-date facts, and anything your filter rules call noise. Nap is a free cleanup that runs here on this box and marks that clutter so searches skip it. Nothing gets deleted. Nap and Dream can run together." }
            (nap_toggle)
            div class="memory-control-row" data-memory-nap-controls hidden {
                p data-memory-nap-status role="status" { "Checking Nap status…" }
                (nap_run)
            }
            p data-memory-nap-note hidden { "Reconnect the second drive to use Nap." }
            p data-memory-nap-feedback role="status" aria-live="polite" {}
            (filter_row)
        },
        ..Default::default()
    };
    let dream = BubbleCard {
        title: "Dream · Deeper cleanup in the cloud (paid)".into(),
        title_id: Some("memory-dream-label".into()),
        badge: Some("Cloud".into()),
        badge_tone: Some(Tone::Secondary),
        body: html! {
            p { "Dream is a deeper cleanup that Mem0's cloud service runs off-device. It requires a paid Mem0 account. It can replace out-of-date facts and combine repeats; some plans can also find bigger patterns across your memories." }
            p { "Dream and Nap can work side by side. If you pay for Dream, you can pause automatic Nap or keep its filter rules short. To do its work, Dream sends your memories to Mem0's servers." }
            div class="memory-dream-links" {
                a href="https://docs.mem0.ai/platform/features/dream" target="_blank" rel="noopener noreferrer" { "How Mem0 Dream works ↗" }
                a href="https://mem0.ai/pricing" target="_blank" rel="noopener noreferrer" { "Mem0 pricing ↗" }
            }
        },
        ..Default::default()
    };
    let copy_prompt = button("Copy prompt for your assistant", Some(ButtonTone::Secondary));
    let preview = CollapsibleBubble {
        title: "Show the prompt".into(),
        body: html! { pre class="memory-prompt-preview" data-memory-nap-prompt-preview {} },
        ..Default::default()
    };
    let editor = EditableTextBox {
        title: Some("Filter rules".into()),
        aria_label: Some("Filter rules".into()),
        rows: Some(10),
        placeholder: Some("{\n  \"keep_patterns\": [],\n  \"drop_sources\": [],\n  \"drop_patterns\": [],\n  \"max_batch\": 256\n}".into()),
        textarea_seats: seats("data-memory-nap-filter-input"),
        copy_label: Some("Copy rules".into()),
        copy_seats: seats("data-memory-nap-copy-json"),
        ..Default::default()
    };
    let filter_actions = ActionRow {
        seats: ActionRowSeats {
            back: seats("data-memory-nap-filter-reset"), confirm: seats("data-memory-nap-filter-save"),
            ..Default::default()
        },
        ..ActionRow::new(
            Button { button_type: true, disabled: true, tone: Some(ButtonTone::Secondary), ..Button::new("Clear all rules") },
            Button { button_type: true, disabled: true, tone: Some(ButtonTone::Primary), ..Button::new("Save rules") },
        )
    };
    let filter = DrillDownView {
        title: "Nap filter rules".into(),
        title_id: Some("memory-nap-filter-title".into()),
        seats: DrillDownViewSeats { section: view_seats("filter"), back: seats("data-memory-nap-filter-back") },
        body: html! {
            div class="memory-nap-filter" {
                p { "These rules are optional. They tell Nap what to leave alone and what to treat as noise. Text can match anywhere inside a memory, and capital letters don't matter." }
                ul class="memory-filter-keys" {
                    li { code { "keep_patterns" } ": words or phrases to protect. The drop rules never mark a memory that contains one." }
                    li { code { "drop_sources" } ": sources or channels to ignore. Memories that came from them are marked as noise." }
                    li { code { "drop_patterns" } ": words or phrases that mean noise. A memory that contains one is marked as noise." }
                    li { code { "max_batch" } ": the most not-yet-checked memories one Nap run will look at. A smaller number keeps each run short." }
                }
                p class="memory-copy" { "Not sure how to write these? Copy the prompt into ChatGPT or your local assistant, tell it in your own words what to keep and what to hide, then paste the rules it writes into the box. Before pasting into a cloud assistant, check the rules for anything private." }
                div data-memory-nap-copy-prompt { (copy_prompt) }
                (preview)
                (editor)
                div class="memory-filter-actions" {
                    (filter_actions)
                    p class="memory-copy" data-memory-nap-filter-drive hidden { "Reconnect the second drive to save filter rules." }
                    p data-memory-nap-filter-feedback role="status" aria-live="polite" { "Loading saved filter rules…" }
                }
            }
        },
        ..Default::default()
    };
    let drill_down = DrillDown {
        overview: html! {
            div class="ui-bubble-stack" { (built_in) (nap) (dream) }
            a class="memory-manual-link" data-memory-nap-guide hidden { "Read the Nap & Dream guide" }
        },
        views: vec![filter],
        seats: DrillDownSeats { overview: view_seats("overview"), ..Default::default() },
        ..Default::default()
    };
    let id = DialogId::new("memory-max-dialog").expect("literal dialog id");
    let dialog = Dialog::new(id, "Memory Max", DialogSize::Medium, drill_down.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() });
    dialog
}

fn memory_panel(state: &Document) -> Markup {
    use xenia_kit::composite::{DetailFact, DetailGroup, DetailSheet, DetailSheetSeats, DetailStatus, MarkTone, StatusMark};

    let empty_gpu = EmptyState { title: "No graphics card on this box".into(), why: Some("Local models load into a graphics card's own memory.".into()), next: Some("Add a graphics card to load models.".into()), ..Default::default() };
    let gauge = BlockGauge {
        seats: BlockGaugeSeats {
            gauge: vec![marker("data-memory-gauge")],
            reading: vec![marker("data-memory-reading")],
            preview: vec![marker("data-memory-preview")],
        },
        cells: vec![BlockGaugeCell {
            seats: vec![marker("data-memory-cell")],
            release_seats: vec![marker("data-memory-release")],
            ..Default::default()
        }],
        ..Default::default()
    };
    let rows = |label: &str, rows| SettingRows { label: label.into(), rows };
    let row = |action| SettingRow {
        action: Some(Button::new(action)),
        seats: SettingRowSeats { status: vec![marker("data-memory-row-status")], ..Default::default() },
        ..Default::default()
    };
    let hermes_brain = Switch { label: "Think with the model on this box".into(), disabled: true,
        description: Some("On uses the Text-to-Text model loaded here. Off uses your saved cloud service. It only changes when you flip it, and never jumps between the two on its own.".into()),
        seats: vec![marker("data-memory-hermes-local-brain")], ..Default::default() };
    let hermes_restart = Checkbox { label: "Restart the assistant after switching".into(), checked: true, disabled: true,
        seats: vec![marker("data-memory-hermes-restart")], ..Default::default() };
    let clear_non_brain = Button {
        button_type: true, disabled: true, size: Some(Size::Small),
        seats: vec![marker("data-memory-clear-non-brain")], ..Button::new("Unload all but Text-to-Text")
    };
    let roles_open = Button { button_type: true, size: Some(Size::Small),
        seats: vec![data("data-explain-cards-open", "model-roles".into())], ..Button::new("Model roles guide") };
    let roles_explain = xenia_kit::composite::ExplainCards { name: "model-roles".into(), cards: vec![
        xenia_kit::explain_card!("memory-card", "How the memory card works", "Your graphics card has a fixed amount of fast memory, drawn here as blocks.", Does, "Bigger models fill more blocks. Models on card answer right away; models on the shelf wait on disk until you load one."),
        xenia_kit::explain_card!("text-voice", "Text-to-Text & Voice-to-Text", "Your assistant can read, think, and write replies with the Text-to-Text model.", Does, "Voice-to-Text listens to speech and turns it into written words. Memory Max also uses Text-to-Text to pick out facts worth saving."),
        xenia_kit::explain_card!("search-ranking", "Memory Search & Result Ranking", "The Search model turns each memory into a meaning fingerprint, so it can find related notes even when the wording differs.", Does, "The Ranking model reads the top matches and puts the most useful first. Memory Max relies on Search."),
        xenia_kit::explain_card!("image-speech", "Image-to-Text & Text-to-Voice", "A picture goes in and a written description comes out with Image-to-Text.", Does, "Text-to-Voice does the reverse of Voice-to-Text and speaks words aloud. Each one takes up blocks, so load them only when you need them."),
    ] };
    let assistant_id = DialogId::new("memory-assistant-dialog").expect("literal dialog id");
    let assistant_open = Button {
        size: Some(Size::Small), crown_dialog_open: Some(assistant_id.clone()),
        seats: vec![marker("data-memory-assistant-open")], ..Button::new("Settings…")
    };
    let assistant_dialog = Dialog::new(assistant_id, "Hermes settings", DialogSize::Medium, html! {
        div class="ux-stack" {
            (xenia_kit::explain_line!("Hermes settings", "Choose where Hermes does its thinking.", Does, "You can also pick whether it works on task board cards by itself."))
            (hermes_brain)
            (hermes_restart)
            p data-memory-hermes-dialog-status role="status" { "Checking where your assistant is thinking…" }
            div data-memory-cloud-setup hidden {
                (LinkButton { href: "/dashboard/".into(), text: "Set up a cloud model in Hermes Dashboard ↗".into(),
                    tone: Some(ButtonTone::Secondary), size: Some(Size::Small), target: Some("_blank".into()),
                    rel: Some("noopener noreferrer".into()), ..Default::default() })
            }
            p data-memory-hermes-dialog-feedback role="status" aria-live="polite" {}
            section data-memory-kanban {
                div class="memory-kanban-head" {
                    h3 { "Task board" }
                    div class="memory-kanban-links" {
                        a href="/dashboard/kanban" target="_blank" rel="noopener noreferrer" { "Open task board ↗" }
                        a href="/manual/homesi/kanban/" target="_blank" rel="noopener noreferrer" { "How this works ↗" }
                    }
                }
                (xenia_kit::explain_line!("Task board", "Your task board holds cards for jobs the assistant can work on.", Does, "Pick HomeSI's checked queue, Hermes's specialist team, or move cards by hand."))
                (Choice {
                    name: "kanban-manager".into(), label: "Task board manager".into(), inline: true,
                    options: vec![
                        ChoiceOption { value: "ours".into(), title: "HomeSI Orchestrator".into(), line: "One assistant with a gatekeeper. Wakes on board changes, checks that each card is clear before starting, keeps your card list intact, and runs all work through your main assistant.".into(), ..Default::default() },
                        ChoiceOption { value: "theirs".into(), title: "Hermes Built-in".into(), line: "Multi-agent team scheduler. Checks your boards every 60 seconds and routes cards straight to named specialist profiles, each with its own memory and workspace.".into(), ..Default::default() },
                        ChoiceOption { value: "none".into(), title: "Off".into(), line: "Manual only. Nothing runs on its own — cards move only when you move or run them yourself.".into(), ..Default::default() },
                    ], ..Default::default()
                })
                p data-memory-kanban-feedback role="status" aria-live="polite" {}
            }
        }
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() });
    let max_dialog = memory_max_dialog();
    let memory_max_open = Button {
        size: Some(Size::Small), crown_dialog_open: Some(max_dialog.id.clone()),
        seats: vec![marker("data-memory-max-open")], ..Button::new("Manage…")
    };

    let seat = |name| vec![marker(name)];
    let sheet = DetailSheet {
        role: Some(StatusMark::new(MarkTone::Idle, "Role")),
        groups: vec![DetailGroup {
            label: "File facts".into(),
            facts: [("Vectors", "vectors"), ("Pooling", "pooling"), ("Reasoning", "reasoning"),
                ("Architecture", "architecture"), ("Size on disk", "bytes"), ("Blocks on this card", "blocks"),
                ("Parameters", "parameters"), ("Trained context", "context"), ("Quantization", "quantisation"),
                ("License", "licence")].into_iter().map(|(label, key)| DetailFact {
                    label: label.into(), value: String::new(), seats: vec![data("data-memory-sheet-fact", key.into())],
                }).collect(),
            seats: seat("data-memory-sheet-facts"),
        }],
        status: Some(DetailStatus { label: "Card status".into(), mark: StatusMark::new(MarkTone::Idle, "Card status"), action: None }),
        seats: DetailSheetSeats {
            name: seat("data-memory-sheet-name"), subtitle: seat("data-memory-sheet-subtitle"),
            role: seat("data-memory-sheet-role"), status: seat("data-memory-sheet-status"),
            ..Default::default()
        },
        ..Default::default()
    };
    let runtime_select = |label: &str, key: &str, default: &str, options: &[(&str, &str)]| Select {
        label: label.into(), seats: vec![data("data-memory-setting", key.into())],
        choices: std::iter::once(SelectOption { value: String::new(), label: default.into(), ..Default::default() })
            .chain(options.iter().map(|(value, word)| SelectOption { value: (*value).into(), label: (*word).into(), ..Default::default() })).collect(),
        ..Default::default()
    };
    let modes = [("auto", "Auto"), ("on", "On"), ("off", "Off")];
    let sheet_actions = ActionRow {
        seats: ActionRowSeats { confirm: seat("data-memory-sheet-slot"), ..Default::default() },
        ..ActionRow::new(Button::dismiss("Cancel"), Button { button_type: true, disabled: true, ..Button::new("Load") })
    };
    let save_id = DialogId::new("memory-save-dialog").expect("literal dialog id");
    let mut save_dialog = Dialog::new(save_id, "Model details", DialogSize::Medium, html! {
        template data-memory-save-sheet {
            div {
                (sheet)
                section class="ui-detail-sheet__group" data-memory-sheet-sidecar hidden {
                    p class="ui-detail-sheet__group-label" { "Model notes" }
                    p data-memory-sheet-summary hidden {}
                    p data-memory-sheet-notes hidden {}
                }
                aside class="ui-detail-sheet__group" data-memory-sheet-dim-warning role="note" hidden {
                    (StatusMark::new(MarkTone::Moving, "Vector count change"))
                    p id="memory-save-dimension-message" data-memory-sheet-dim-message {}
                }
                fieldset class="ui-detail-sheet__group ux-stack" data-memory-sheet-settings hidden {
                    legend class="ui-detail-sheet__group-label" { "Runtime settings" }
                    (Input { label: Some("Context window (tokens)".into()), kind: Some("number".into()), min: Some("1".into()), step: Some("1".into()), required: true, compact: true, seats: vec![data("data-memory-setting", "ctx".into())], ..Default::default() })
                    div class="ux-stack" data-memory-setting-role="brain" hidden {
                        (runtime_select("Reasoning", "reasoning", "Default", &modes))
                        (Input { label: Some("Reasoning budget (tokens)".into()), kind: Some("number".into()), min: Some("-1".into()), step: Some("1".into()), placeholder: Some("Default".into()), compact: true, seats: vec![data("data-memory-setting", "reasoning_budget".into())], ..Default::default() })
                        (runtime_select("KV cache", "cache", "Default (f16)", &[("f16", "f16"), ("q8_0", "q8_0"), ("q4_0", "q4_0")]))
                        (runtime_select("Flash attention", "flash_attn", "Default", &modes))
                    }
                    div data-memory-setting-role="embed" hidden {
                        (runtime_select("Pooling", "pooling", "Model default", &[("none", "None"), ("mean", "Mean"), ("cls", "CLS"), ("last", "Last")]))
                    }
                }
                p class="ui-input-error" data-memory-sheet-feedback role="status" hidden {}
            }
        }
        div data-memory-sheet-body {}
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() });
    save_dialog.actions = Some(sheet_actions.render());

    let gpu = state.system.gpu.as_ref();
    let gpu_vram = state.system.gpu_vram.as_ref();
    html! {
        input type="hidden" data-memory-revision data-bind-attr="value:memory.rev" value=[state.memory.rev.map(|rev| rev.to_string())];
        input type="hidden" data-assistant-revision data-bind-attr="value:memory.assistant_rev" value=[state.memory.assistant_rev.map(|rev| rev.to_string())];
        template data-memory-empty { (empty_gpu) }
        template data-memory-card { div class="memory-gauge-frame" data-explain-part="memory-card" { (gauge) } }
        template data-memory-panes {
            div class="memory-panes" data-memory-panes {
                (PaneFrame { tone: PaneTone::Accent, title: Some("Loaded in Memory".into()), head_actions: Some(clear_non_brain.render()),
                    seats: vec![marker("data-memory-slots"), data("data-memory-pane", "on-card".into())],
                    body: html! { (xenia_kit::explain_line!("Model roles", "Each slot runs one job: Text-to-Text writes, Voice-to-Text listens, and Search finds memories.", Limit, "They share GPU blocks, so unload what you aren't using.")) (rows("Model slots", vec![])) div { (roles_open) } }, ..Default::default() })
                (PaneFrame { tone: PaneTone::Info, title: Some("Model shelf".into()),
                    seats: vec![marker("data-memory-shelf"), data("data-memory-pane", "shelf".into())],
                    body: html! { (rows("Model shelf", vec![])) }, ..Default::default() })
            }
        }
        template data-memory-slot { (rows("Model slots", vec![row("Eject")])) }
        template data-memory-shelf-row { (rows("Model shelf", vec![row("Load")])) }
        template data-memory-oversized {
            (CollapsibleBubble { seats: vec![marker("data-memory-shelf-oversized")], body: rows("Oversized models", vec![]).render(), ..Default::default() })
        }
        template data-memory-save-opener { (Button { button_type: true, tone: Some(ButtonTone::Secondary), size: Some(Size::Small), seats: vec![marker("data-memory-save-opener")], ..Button::new("") }) }
        @for (slot, tone, word) in [
            ("brain", ScaleTone::Accent, "Text-to-Text"), ("embed", ScaleTone::Warning, "Search"),
            ("ear", ScaleTone::Success, "Voice-to-Text"), ("rerank", ScaleTone::Muted, "Ranking"),
            ("eye", ScaleTone::Success, "Image-to-Text"), ("mouth", ScaleTone::Warning, "Text-to-Voice"),
        ] {
            template data-memory-role=(slot) { (RoleMark::new(tone, word)) }
        }
        div class="memory-layout" id="pane-memory" {
            div class="memory-panes" {
                (PaneFrame {
                    tone: PaneTone::Accent, title: Some("Hermes Assistant".into()), head_actions: Some(assistant_open.render()),
                    seats: vec![marker("data-memory-assistant"), data("data-memory-pane", "assistant".into())],
                    body: html! {
                        (xenia_kit::explain_line!("Hermes", "Hermes is the assistant you chat with.", Does, "Choose if it thinks on this box or in the cloud, and whether it picks up task board cards on its own."))
                        p { strong { "Thinks with: " } span data-memory-hermes-status aria-live="polite" { (state.memory.assistant_model.as_deref().unwrap_or("Checking…")) } }
                        p { strong { "Task board: " } span data-memory-kanban-status aria-live="polite" { (state.memory.assistant_kanban.as_deref().unwrap_or("Checking…")) } " · " a href="/dashboard/kanban" target="_blank" rel="noopener noreferrer" { "Open task board ↗" } }
                        p data-memory-hermes-feedback role="status" aria-live="polite" {}
                    }, ..Default::default()
                })
                (PaneFrame { tone: PaneTone::Info, title: Some("GPU activity & VRAM".into()),
                    seats: vec![data("data-memory-pane", "gpu".into())], body: html! {
                    div class="memory-gpu-live" data-memory-gpu-live data-bind-show="system.gpu" hidden[gpu.is_none()] {
                        strong { "GPU load" }
                        meter class="memory-gpu-meter" min="0" max="100" high="85" aria-label="GPU load"
                            hidden[gpu.and_then(|g| g.width).is_none()]
                            data-bind-attr="value:system.gpu.width" value=[gpu.and_then(|g| g.width)] {}
                        span data-bind="system.gpu.label" { (gpu.and_then(|g| g.label.as_deref()).unwrap_or_default()) }
                        span data-memory-gpu-sensors {
                            ([&state.system.gpu_temperature, &state.system.gpu_power, &state.system.gpu_fan]
                                .into_iter().filter_map(|sensor| sensor.as_deref()).collect::<Vec<_>>().join(" · "))
                        }
                    }
                    div class="memory-gpu-live" data-memory-vram-live data-bind-show="system.gpu_vram" hidden[gpu_vram.is_none()] {
                        strong { "VRAM" }
                        meter class="memory-gpu-meter" min="0" max="100" high="90" aria-label="VRAM usage"
                            hidden[gpu_vram.and_then(|g| g.width).is_none()]
                            data-bind-attr="value:system.gpu_vram.width" value=[gpu_vram.and_then(|g| g.width)] {}
                        span data-bind="system.gpu_vram.label" { (gpu_vram.and_then(|g| g.label.as_deref()).unwrap_or_default()) }
                        span data-bind="system.gpu_vram.details" { (gpu_vram.and_then(|g| g.details.as_deref()).unwrap_or_default()) }
                    }
                    div data-memory-gauge-host {}
                }, ..Default::default() })
            }
            div {
                div data-memory-content { "Loading…" }
                p data-memory-feedback role="status" aria-live="polite" {}
            }
            (PaneFrame { tone: PaneTone::Accent, title: Some("Memory Max".into()),
                seats: vec![marker("data-memory-longterm"), data("data-memory-pane", "memory-max".into()), marker("data-initial-hidden")],
                head_actions: Some(html! {
                    span class="ui-badge ui-badge--small ui-badge--secondary" data-memory-longterm-state role="status" { "Checking…" }
                    (memory_max_open)
                }), body: html! {
                    p class="memory-copy" data-memory-drive-status role="status" { "Second drive: Checking…" }
                    p class="memory-copy" { "Your assistant's long-term memory. It lives on this box's second drive and uses the Text-to-Text and Search models to save and find things." }
                    p class="memory-copy" data-memory-nap-summary role="status" { "Nap: Checking…" }
                }, ..Default::default() })
        }
        // Keep #memory-max-dialog outside the refreshable memory and gauge hosts.
        (assistant_dialog)
        (max_dialog)
        (save_dialog)
        (roles_explain)
    }
}
fn update_status_card() -> Markup {
    let now = Button { button_type: true, tone: Some(ButtonTone::Secondary), disabled: true, ..Button::new("Update Now") };
    let check = Button { button_type: true, tone: Some(ButtonTone::Primary), ..Button::new("Check for updates") };
    let secondary = |label| Button { button_type: true, tone: Some(ButtonTone::Secondary), ..Button::new(label) };
    let timer = Switch {
        label: "Automatic updates".into(),
        description: Some("Install available updates automatically on schedule.".into()),
        disabled: true, seats: vec![marker("data-update-timer")], ..Default::default()
    };
    let schedule_id = DialogId::new("update-schedule-modal").expect("static dialog id");
    let schedule_button = Button {
        tone: Some(ButtonTone::Secondary), schedule_modal_open: Some(schedule_id.clone()),
        seats: vec![marker("data-update-schedule-button")], ..Button::new("Change schedule")
    };
    let safe_mode = Switch {
        label: "Safe mode".into(),
        description: Some("Hold core appliance updates to verified releases with automatic rollback.".into()),
        disabled: true, seats: vec![marker("data-update-safe-mode")], ..Default::default()
    };
    html! { section class="ui-pane-frame" data-pane-tone="accent" data-update-status-card aria-label="Update status" {
        div class="ui-pane-frame__body" {
            h2 data-update-headline aria-live="polite" { "Update status unavailable" }
            p { small data-update-last {} }
            (UpdateOutcomeStrip {
                label: "Recent update runs".into(),
                pills: vec![],
                seats: vec![marker("data-update-history")],
            })
            @for tone in [UpdateOutcomeTone::Ok, UpdateOutcomeTone::Failed, UpdateOutcomeTone::Unknown] {
                template data-update-outcome-pill=(tone.as_str()) {
                    (UpdateOutcomePill { tone, interactive: true, ..UpdateOutcomePill::default() }.render())
                }
            }
            div data-update-failures {}
            div class="update-actions" {
                span data-update-now { (now) }
                span data-update-check { (check) }
                span data-update-modules-open data-admin-only { (secondary("Modules")) }
                span data-update-history-open data-admin-only { (secondary("History")) }
            }
            p data-update-timer-unavailable { "Automatic updates status unavailable" }
            div data-update-timer-row hidden { (timer) }
            p data-update-schedule-unavailable { "Update schedule unavailable" }
            div data-update-schedule-row class="update-schedule-row" hidden {
                span data-update-schedule-label {}
                (schedule_button)
            }
            p data-update-schedule-feedback role="status" aria-live="polite" {}
            p data-update-safe-mode-unavailable { "Safe mode status unavailable" }
            div data-update-safe-mode-row hidden { (safe_mode) }
            p data-update-status-feedback role="status" aria-live="polite" {}
        }
        (xenia_kit::ScheduleModal::new(schedule_id))
    } }
}
fn update_modals() -> Markup {
    use xenia_kit::composite::{update_other_modules, UpdateModuleBubble, UpdateSafeBreaker, UpdateSafeMode};
    use xenia_kit::ux::{DialogSeats, Select, SelectOption};

    let bubble = UpdateModuleBubble {
        repo: Some(String::new()),
        summary: Some(String::new()),
        input_seats: vec![marker("data-update-module-enabled")],
        ..Default::default()
    };
    let breaker = UpdateSafeBreaker {
        mode: UpdateSafeMode::Unknown,
        summary: "Safe mode status unavailable.".into(),
        breaker_seats: vec![marker("data-update-modules-safe-breaker")],
        info_seats: vec![marker("data-update-mode-delta-open"), marker("data-admin-only")],
        seats: vec![marker("data-update-modules-breaker-frame")],
        ..Default::default()
    };
    let dialog = |id, title, size, hook, body| {
        let modal = Dialog::new(DialogId::new(id).expect("static dialog id"), title, size, body)
            .with_seats(DialogSeats {
                dialog: vec![marker(hook)],
                close: vec![marker("data-noesis-dialog-close")],
                ..Default::default()
            });
        modal
    };
    let modules = dialog("update-modules", "Update modules", DialogSize::Large, "data-update-modules-modal", html! {
        div class="update-modules-content" {
            template data-update-module-row { (bubble) }
            (breaker)
            p data-update-modules-state role="status" {}
            (update_other_modules(&[]))
            p data-update-modules-feedback role="status" {}
        }
    });
    let delta = dialog("update-mode-delta", "Safe mode vs Developer mode", DialogSize::Medium, "data-update-mode-delta-dialog", html! {
        (UpdateModeDelta {
            manual_url: None,
            seats: UpdateModeDeltaSeats {
                guide_wrap: vec![marker("data-update-mode-guide-wrap")],
                guide_link: vec![marker("data-update-mode-guide-link")],
                ..UpdateModeDeltaSeats::default()
            },
        })
    });
    let filter = Select {
        label: "Filter by module".into(),
        choices: vec![SelectOption { label: "All modules".into(), ..Default::default() }],
        disabled: true,
        seats: vec![marker("data-update-history-module")],
        ..Default::default()
    };
    let history = dialog("update-history", "Update history", DialogSize::Large, "data-update-history-modal", html! {
        (filter)
        div data-update-history-body {}
        (update_history_templates())
    });
    html! { (modules) (delta) (history) }
}

fn update_history_templates() -> Markup {
    use xenia_kit::composite::{UpdateHistoryFailure, UpdateHistoryList, UpdateRunItem, UpdateRunItemSeats};

    let run = UpdateRunItem {
        omit_status_pill: true,
        extra_badges: vec!["Selected run".into()],
        seats: UpdateRunItemSeats {
            badges: vec![marker("data-update-run-badges")],
            time: vec![marker("data-update-run-time")],
            meta: vec![marker("data-update-run-meta")],
            failures: vec![marker("data-update-run-failures")],
            ..Default::default()
        },
        ..Default::default()
    };
    let failure = UpdateHistoryFailure {
        module_seats: Some(&[marker("data-update-failure-module")]),
        summary_seats: Some(&[marker("data-update-failure-summary")]),
        details_container_seats: Some(&[marker("data-update-failure-details")]),
        detail_seats: Some(&[marker("data-update-failure-detail")]),
        signal_seats: vec![marker("data-update-failure-signal")],
        copy_seats: vec![marker("data-update-copy")],
        ..Default::default()
    };
    html! {
        @for tone in [UpdateOutcomeTone::Ok, UpdateOutcomeTone::Failed, UpdateOutcomeTone::Unknown] {
            template data-update-history-outcome=(tone.as_str()) {
                (UpdateOutcomePill { tone, ..Default::default() })
            }
        }
        template data-update-run-list { (UpdateHistoryList { ordered: true, ..Default::default() }) }
        template data-update-run-item { (run) }
        template data-update-failure-item { (failure) }
    }
}
fn marker(name: &str) -> DataSeat { DataSeat::new(name, None).expect("static data seat") }
fn portals_gate() -> AdminGate { AdminGate { viewport: "portals".into() } }
fn portal(value: Option<&Portal>) -> Markup {
    let name = value.map(|p| p.entry.name.as_str()).unwrap_or("");
    let delete = PortalDelete {
        gate: Some(portals_gate()), hidden: value.is_some_and(|p| p.entry.native), name: Some(name.into()),
        title: "Delete portal".into(), label: "Delete portal".into(),
        seats: vec![marker("data-portal-remove"), marker("data-portal-delete"),
            data("data-bind-hide", "native".into()), data("data-bind-attr", "data-slug:slug,data-portal-name:name".into()),
            data("data-slug", value.map(|p| p.slug.as_str()).unwrap_or("").into())],
    };
    PortalCard {
        name: name.into(), description: value.map(|p| p.entry.description.as_str()).unwrap_or("").into(),
        image: value.map(|p| p.icon.as_str()).unwrap_or("/api/portals/images/default.png").into(),
        state: PortalState::Unknown, visible: true, show_name: true,
        link: Some(PortalLink {
            url: safe_url(value.map(|p| p.destination.as_str()).unwrap_or("#")).into(),
            services_json: Some(value.map(|p| p.services_json.as_str()).unwrap_or("[]").into()),
        }),
        chrome: delete.render(), controls: html! {},
        seats: PortalSeats {
            article: vec![data("data-bind-attr", "data-portal-name:name,data-portal-url:destination,data-portal-services:services_json".into())],
            icon: vec![data("data-bind-src", "icon".into()), data("data-bind-attr", "alt:name".into())],
            name: vec![data("data-bind", "name".into())],
            description: vec![data("data-bind", "description".into())],
        },
    }.render()
}
fn indicator(value: Option<&Indicator>) -> Markup {
    let label = value.map(|v| v.label.as_str()).unwrap_or("");
    IndicatorChip {
        // The kit adds `indicator`; give frame zero the same class list as the live projector.
        kind_class: value.and_then(|v| v.class_name.strip_prefix("indicator ")).map(str::to_owned),
        title: Some(label.into()), aria_label: label.into(),
        icon: html! {
            svg class="indicator-icon" viewBox="0 0 24 24" aria-hidden="true" { path d=(value.map(|v| v.icon_path.as_str()).unwrap_or("")) data-bind-attr="d:icon_path" {} }
        },
        badge: Some(html! {
            span class="power-value-small" data-bind-show="is_power" hidden[!value.is_some_and(|v| v.is_power)] { span class="power-value-small-number" data-bind="reading" { (value.map(|v| v.reading.as_str()).unwrap_or("")) } span class="power-value-small-unit" { "W" } }
        }),
        seats: vec![
            data("data-indicator", value.map(|v| v.id.clone()).unwrap_or_default()),
            data("data-bind-attr", "class:class_name,title:label,aria-label:label,data-indicator:id".into()),
        ],
        ..IndicatorChip::default()
    }.render()
}

fn notifications_indicator(state: &crate::notifications::Notifications) -> Markup {
    // The same count controls the initial badge and each live projection.
    let mut seats = vec![
        data("data-bind", "notifications.count".into()),
        data("data-bind-show", "notifications.count".into()),
    ];
    if state.empty { seats.push(marker("data-initial-hidden")); }
    let badge = Badge { tone: Some(Tone::Secondary), size: Some(Size::Small), seats,
        ..Badge::new(state.count.to_string()) };
    IndicatorChip {
        kind_class: Some("notifications-indicator".into()),
        title: Some(state.label.clone()), aria_label: state.label.clone(),
        icon: html! { i class="fas fa-bell" aria-hidden="true" {} },
        badge: Some(badge.render()),
        seats: vec![
            marker("data-notifications-open"),
            data("data-bind-attr", "title:notifications.label,aria-label:notifications.label".into()),
        ],
        ..IndicatorChip::default()
    }.render()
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

fn safe_url(url: &str) -> &str {
    if !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '\\')
        && (url.starts_with("https://") || url.starts_with("http://") || url.starts_with('#') || (url.starts_with('/') && !url.starts_with("//"))) { url } else { "#" }
}
