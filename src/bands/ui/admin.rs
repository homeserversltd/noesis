use xenia_kit::Render;
use crate::living::{Document, Meter};
use maud::{html, Markup};
use xenia_kit::ux::{
    ActionRow, Badge, Button, ButtonTone, Checkbox, Dialog, DialogId, DialogSeats, DialogSize,
    Form, Input, Select, Size,
};
use xenia_kit::composite::{
    CollapsibleBubble, EmptyState, ExplainedActionList, ExplainedActionRow, ExplainedActionRowSeats,
    StatTile, StatTileSeats,
    StatTiles, SubTab, SubTabs, Switch, UpdateCard, UpdateCardSeats, UpdateCards, BubbleCard,
    InlineControlRow, ManagedRow, ManagedRowSeats, ManagedRows,
};
use xenia_kit::present::Paragraph;
use super::hermes_matrix_dot;
use super::{modal_seats, data, marker};
use super::backups::admin_drives;
use super::dialogs::{power_shutdown_dialog_id, power_reboot_dialog_id};
use super::updates::update_status_card;

pub(super) fn git_identity_dialog() -> Markup {
    let form = Form {
        method_post: true,
        action: Some("/git-identity".into()),
        autocomplete: Some("off".into()),
        seats: vec![marker("data-git-identity-form")],
        body: html! {
            div data-dialog-form-fields {
                (Paragraph { text: "Optional — choose the name and email shown in Forgejo history when Hermes or Git saves changes on this HomeSI, including custom tabs. If you leave this unset, Hermes automatically uses HomeServer <owner@home.arpa> for custom-tab changes. Use the email from your git.home.arpa account so commits link to your profile.".into() })
                @for (name, label, kind, example) in [("name", "Name", "text", "Jane Doe"), ("email", "Email", "email", "owner@home.arpa")] {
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

fn credential_sections() -> Markup {
    let action = |title: &str, description: &str, label: &str, wrapper, dialog| ExplainedActionRow {
        title: title.into(), description: description.into(),
        seats: ExplainedActionRowSeats { control: vec![marker(wrapper)], ..Default::default() },
        control: Some(Button { button_type: true, tone: Some(ButtonTone::Secondary),
            crown_dialog_open: dialog, ..Button::new(label) }.render()),
        ..Default::default()
    };
    let actions = |rows| ExplainedActionList { rows, ..Default::default() };
    let switch = |label: &str, description: &str, hook| Switch {
        label: label.into(), description: Some(description.into()), disabled: true,
        seats: vec![marker(hook)], ..Default::default()
    };
    let sign_in = BubbleCard {
        title: "Sign-in & Access".into(), body: html! {
            (actions(vec![
                action("Owner Password", "Change the password you use to sign in as owner.", "Change…", "data-admin-password-open", Some(admin_password_dialog_id())),
                action("Appliance PIN", "Change the PIN used to confirm admin actions.", "Change…", "data-admin-pin-change-open", Some(change_admin_pin_dialog_id())),
            ]))
            (switch("Require Appliance PIN", "Ask for your PIN before sensitive settings changes.", "data-pin-switch"))
            p class="noesis-admin-feedback" data-pin-feedback role="status" {}
        }, ..Default::default()
    };
    let vault = BubbleCard {
        title: "Encrypted Vault".into(), body: html! {
            (actions(vec![ExplainedActionRow {
                title: "Vault status".into(), description: "Vault Status Unavailable".into(),
                seats: ExplainedActionRowSeats { description: vec![marker("data-vault-status")], ..Default::default() },
                ..Default::default()
            }]))
            (switch("Auto-unlock vault on boot", "Open the vault automatically when this HomeSI starts.", "data-vault-auto-unlock-switch"))
            p class="noesis-admin-feedback" data-vault-auto-unlock-feedback role="status" {}
            (actions(vec![action("Your Keys", "Manage saved keys and passwords for your apps and services.", "Manage…", "data-secrets-open", None)]))
        }, ..Default::default()
    };
    let advanced = CollapsibleBubble {
        title: "Advanced".into(), open: false, body: html! {
            (switch("Skip password for admin commands", "Run sudo commands without entering the Owner Password.", "data-sudo-switch"))
            p class="noesis-admin-feedback" data-sudo-feedback role="status" {}
            (switch("SSH Service", "Turns remote terminal access (SSH) on or off.", "data-ssh-service-switch"))
            p class="noesis-admin-feedback" data-ssh-service-feedback role="status" {}
            (switch("SSH Password Auth", "Lets you sign in over SSH with a password instead of a key.", "data-ssh-password-switch"))
            p class="noesis-admin-feedback" data-ssh-password-feedback role="status" {}
            (actions(vec![action("Git Identity", "Choose the name and email used when saving changes with Git.", "Change…", "data-git-identity-open", None)]))
        }, ..Default::default()
    };
    html! { (sign_in) (vault) (advanced) }
}

pub(super) fn admin_tabs(state: &Document) -> SubTabs {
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
                    (credential_sections())
                    div class="noesis-admin-section" data-admin-section="connections" aria-labelledby="admin-connections-title" {
                        div class="noesis-place-label ui-pane-frame__head" { span id="admin-connections-title" { "Connections" } }
                        div class="noesis-admin-connections-row" {
                            div data-admin-only data-hermes-matrix-open {
                                (Button { tone: Some(ButtonTone::Secondary), crown_dialog_open: Some(hermes_matrix_dialog_id()), ..Button::new("Matrix") })
                            }
                            div data-wifi-open hidden {
                                (Button { tone: Some(ButtonTone::Secondary), crown_dialog_open: Some(wifi_dialog_id()), ..Button::new("Wi-Fi") })
                            }
                            (Button { button_type: true, tone: Some(ButtonTone::Secondary),
                                crown_dialog_open: Some(sunshine_dialog_id()), seats: vec![marker("data-sunshine-open")],
                                ..Button::new("Remote Desktop") })
                            div class="noesis-bluetooth-controls" data-bluetooth-controls hidden {
                                template data-bluetooth-row { (bluetooth) }
                                div data-bluetooth-rows {}
                                p class="noesis-admin-feedback" data-bluetooth-feedback role="status" aria-live="polite" {}
                            }
                        }
                    }
                }
            }
        }), tab("drives", "Drives", admin_drives()), updates, tab("activity", "Activity", activity_pane()),
    ], ..Default::default() }
}

fn activity_pane() -> Markup {
    use xenia_kit::composite::PaneFrame;
    use xenia_kit::ux::{Cell, Table, Toast, ToastKind};
    let button = |title: &str, seat| Button { button_type: true, tone: Some(ButtonTone::Secondary), seats: vec![marker(seat)], ..Button::new(title) };
    let detail = CollapsibleBubble { title: "Technical details".into(), body: html! {
        pre data-activity-technical {}
        (button("Copy", "data-activity-copy"))
    }, ..Default::default() };
    let table = Table { headers: ["When", "By", "What happened", "Result"].map(str::to_owned).into(), ruled: true, stack_list: true,
        unsortable_columns: vec![0, 1, 2, 3], tbody_seats: vec![marker("data-activity-rows")], ..Default::default() };
    let row = Table { rows: vec![vec![
        Cell::Markup(html! { time data-activity-time {} }),
        Cell::Markup(html! { span data-activity-actor {} }),
        Cell::Markup(html! {
            (Badge { pill: true, seats: vec![marker("data-activity-kind")], ..Badge::new("") })
            p data-activity-story {}
            span data-activity-duration {}
            (detail)
        }),
        Cell::Markup(html! { span data-activity-result {} }),
    ]], tbody_seats: vec![], ..table.clone() };
    html! {
        (PaneFrame { seats: vec![marker("data-admin-only")], body_seats: vec![marker("data-activity-pane")], body: html! {
            (InlineControlRow { items: html! {
                span data-activity-level-label { "Recording detail: unavailable" }
                (button("Change…", "data-activity-change"))
                (button("Clear log…", "data-activity-clear-open"))
            }, ..Default::default() })
            (InlineControlRow { items: html! {
                @for (kind, title) in [("", "All"), ("fault", "Problems"), ("change", "Changes"), ("access", "Access"), ("run", "Updates & tasks"), ("state", "Status")] {
                    (Button { button_type: true, tone: Some(ButtonTone::Secondary), aria_pressed: Some(kind.is_empty()),
                        seats: vec![data("data-activity-filter", kind.into())], ..Button::new(title) })
                }
            }, ..Default::default() })
            (InlineControlRow { items: html! {
                span data-activity-summary role="status" {}
                span hidden data-activity-drift-seat { (button("Show new entries", "data-activity-drift")) }
                (button("Refresh", "data-activity-refresh"))
            }, ..Default::default() })
            template data-activity-row-template { (row) }
            div data-activity-table hidden { (table) }
            div data-activity-empty hidden {
                (EmptyState { title: "No entries to show".into(), action: Some(button("Change detail…", "data-activity-change")), ..Default::default() })
                p data-activity-empty-note {}
            }
            footer data-activity-footer {
                div { (button("‹ Newer", "data-activity-newer")) (button("Older ›", "data-activity-older")) }
                (button("Copy for support", "data-activity-support"))
            }
            template data-activity-saved { (Toast::new(ToastKind::Success, "Recording detail saved.")) }
            template data-activity-cleared { (Toast::new(ToastKind::Success, "Activity log cleared.")) }
            template data-activity-copied { (Toast::new(ToastKind::Success, "Copied for support.")) }
        }, ..Default::default() })
    }
}

fn admin_password_dialog_id() -> DialogId {
    DialogId::new("noesis-admin-password").expect("static dialog id")
}

fn password_input(label: &str, name: &str, autocomplete: &str, maxlength: Option<usize>) -> Input {
    Input { label: Some(label.into()), name: Some(name.into()), kind: Some("password".into()),
        autocomplete: Some(autocomplete.into()), required: true, maxlength, ..Default::default() }
}

pub(super) fn admin_password_dialog() -> Markup {
    let warning = Paragraph { text: "This updates your owner sign-in on this HomeSI and over SSH, as well as Sunshine remote desktop and Hermes Dashboard. Active sessions may need to reconnect. It also sets or updates your personal vault unlock password. If sticker recovery is still enabled, the physical Appliance Skeleton Key sticker can still unlock the vault. Your Appliance PIN and browser keyring stay separate.".into() };
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { disabled: true, tone: Some(ButtonTone::Primary), ..Button::new("Update Password") },
    );
    actions.seats.confirm.push(marker("data-admin-password-update"));
    let form = Form { method_post: true, action: Some("/admin-password".into()), body: html! {
        div data-dialog-form-fields {
            (warning)
            (password_input("Current Owner Password", "old_password", "current-password", None))
            (password_input("New Owner Password", "new_password", "new-password", None))
            (password_input("Confirm New Password", "confirm_password", "new-password", None))
            p class="noesis-admin-feedback" data-admin-password-match role="status" {}
            p class="noesis-admin-feedback" data-admin-password-feedback role="status" {}
        }
        (actions)
    }, ..Form::default() };
    Dialog::new(admin_password_dialog_id(), "Change Owner Password", DialogSize::Medium, form.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
}

fn change_admin_pin_dialog_id() -> DialogId {
    DialogId::new("noesis-change-admin-pin").expect("static dialog id")
}

pub(super) fn change_admin_pin_dialog() -> Markup {
    let note = Paragraph { text: "Change the PIN for entering Admin Mode and confirming sensitive settings changes on this HomeSI. This does not change your Owner Password or how you unlock the vault.".into() };
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { disabled: true, tone: Some(ButtonTone::Primary), ..Button::new("Change PIN") },
    );
    actions.seats.confirm.push(marker("data-admin-pin-submit"));
    let form = Form { method_post: true, action: Some("/admin-pin".into()), autocomplete: Some("off".into()), body: html! {
        div data-dialog-form-fields {
            (note)
            (password_input("Current PIN", "current_pin", "off", Some(512)))
            (password_input("New PIN", "new_pin", "off", Some(512)))
            (password_input("Confirm New PIN", "confirm_pin", "off", Some(512)))
            p class="noesis-admin-feedback" data-admin-pin-match role="status" {}
            p class="noesis-admin-feedback" data-admin-pin-feedback role="status" {}
        }
        (actions)
    }, ..Form::default() };
    Dialog::new(change_admin_pin_dialog_id(), "Change Appliance PIN", DialogSize::Medium, form.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
}

pub(super) fn vault_auto_unlock_dialog() -> Markup {
    let mut actions = ActionRow::new(Button::dismiss("Cancel"), Button {
        tone: Some(ButtonTone::Primary), disabled: true, ..Button::new("Turn Off Auto-unlock")
    });
    actions.seats.confirm.push(marker("data-vault-auto-unlock-confirm"));
    let form = Form { method_post: true, action: Some("/secrets/vault-auto-unlock".into()), body: html! {
        div data-dialog-form-fields {
            (Paragraph { text: "After you turn this off, you’ll need to unlock the vault yourself when this HomeSI starts.".into() })
            (password_input("Current Vault Password", "passphrase", "off", None))
        }
        (actions)
    }, ..Default::default() };
    Dialog::new(DialogId::new("noesis-vault-auto-unlock").expect("static dialog id"),
        "Turn Off Vault Auto-unlock", DialogSize::Small, form.render())
        .with_seats(modal_seats("data-vault-auto-unlock-dialog")).render()
}

fn wifi_dialog_id() -> DialogId {
    DialogId::new("noesis-wifi-dialog").expect("static dialog id")
}

pub(super) fn wifi_dialog() -> Markup {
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

fn sunshine_dialog_id() -> DialogId {
    DialogId::new("noesis-sunshine-dialog").expect("static dialog id")
}

pub(super) fn sunshine_dialog() -> Markup {
    let pin = Input {
        label: Some("Moonlight PIN".into()), kind: Some("text".into()),
        maxlength: Some(4), autocomplete: Some("off".into()), placeholder: Some("1234".into()),
        compact: true, seats: vec![marker("data-sunshine-pin")], ..Input::default()
    };
    let name = Input {
        label: Some("Device Name".into()), value: Some("HomeTV".into()),
        seats: vec![marker("data-sunshine-name")], ..Input::default()
    };
    let password = Form {
        method_post: true, autocomplete: Some("off".into()),
        seats: vec![marker("data-sunshine-password-form")], body: html! {
            (InlineControlRow { items: html! {
                (Input { label: Some("Appliance Password".into()), kind: Some("password".into()),
                    autocomplete: Some("off".into()), seats: vec![marker("data-sunshine-password")], ..Input::default() })
                (Button::new("Show Devices"))
            }, ..Default::default() })
        }, ..Form::default()
    };
    let pair = Form {
        method_post: true, autocomplete: Some("off".into()),
        seats: vec![marker("data-sunshine-pair-form")], body: html! {
            div data-sunshine-choices hidden {
                (Select { label: "Pairing request".into(), seats: vec![marker("data-sunshine-select")], ..Default::default() })
            }
            (InlineControlRow { items: html! { (pin) (name) }, ..Default::default() })
            (ActionRow::new(Button::dismiss("Close"), Button {
                disabled: true, seats: vec![marker("data-sunshine-pair")], ..Button::new("Pair")
            }))
        }, ..Form::default()
    };
    let connection = BubbleCard { title: "Sunshine".into(), body: html! {
        div data-sunshine-state { (Paragraph { text: "Checking Sunshine…".into() }) }
        div data-sunshine-waiting { (Paragraph { text: "Checking for Moonlight requests…".into() }) }
        div data-sunshine-unlock hidden { (password) }
        (pair)
    }, ..Default::default() };
    let row = ManagedRow {
        name: String::new(), source: None, source_links: vec![],
        action: Button { button_type: true, tone: Some(ButtonTone::Danger), size: Some(Size::Small),
            seats: vec![marker("data-sunshine-unpair")], ..Button::new("Unpair") },
        seats: ManagedRowSeats { name: vec![marker("data-sunshine-client-name")], ..Default::default() },
    };
    let devices = BubbleCard { title: "Paired Devices".into(), body: html! {
        template data-sunshine-client { (row) }
        (ManagedRows { label: "Paired Devices".into(), rows: vec![], seats: vec![marker("data-sunshine-devices")] })
        div data-sunshine-empty hidden { (Paragraph { text: "No devices are paired yet.".into() }) }
    }, ..Default::default() };
    Dialog::new(sunshine_dialog_id(), "Remote Desktop", DialogSize::Medium, html! {
        (connection) (devices)
        div role="status" aria-live="polite" {
            (Paragraph { text: String::new() })
        }
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
}

fn hermes_matrix_dialog_id() -> DialogId {
    DialogId::new("noesis-hermes-matrix-dialog").expect("static dialog id")
}

pub(super) fn hermes_matrix_dialog() -> Markup {
    let mut actions = ActionRow::new(Button::dismiss("Cancel"), Button { disabled: true, ..Button::new("Connect") });
    actions.seats.confirm.push(marker("data-hermes-matrix-save"));
    let form = Form {
        method_post: true,
        action: Some("/hermes-matrix".into()),
        autocomplete: Some("off".into()),
        seats: vec![marker("data-hermes-matrix-form")],
        body: html! {
            div data-dialog-form-fields {
                (Paragraph { text: "Message your assistant from Agora or any Matrix chat app, at home or away when remote access is enabled. In a one-to-one chat it always replies. In a group room, mention Hermes by name to get a reply. HomeSI signs in once as its own device, so signing out of Agora in a browser never disconnects Hermes.".into() })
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
                    label: Some("Bot username".into()),
                    name: Some("bot_username".into()),
                    autocomplete: Some("off".into()),
                    placeholder: Some("hermes".into()),
                    spellcheck: Some(false),
                    ..Input::default()
                })
                (Input {
                    label: Some("Bot password".into()),
                    name: Some("bot_password".into()),
                    kind: Some("password".into()),
                    autocomplete: Some("new-password".into()),
                    placeholder: Some("Leave blank to keep the saved sign-in".into()),
                    ..Input::default()
                })
                (Input {
                    label: Some("Access token (advanced / optional)".into()),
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
