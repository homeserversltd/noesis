use xenia_kit::Render;
use crate::living::{Document, Meter};
use maud::{html, Markup};
use xenia_kit::ux::{
    ActionRow, Badge, Button, ButtonTone, Checkbox, Dialog, DialogId, DialogSeats, DialogSize,
    Form, Input, Select, Size,
};
use xenia_kit::composite::{
    EmptyState, SettingField, SettingRow, SettingRowSeats, SettingRows, StatTile, StatTileSeats,
    StatTiles, SubTab, SubTabs, Switch, UpdateCard, UpdateCardSeats, UpdateCards, BubbleCard,
    DangerCallout, InlineControlRow, ManagedRow, ManagedRowSeats, ManagedRows,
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
                    div class="noesis-admin-section" data-admin-section="secrets" aria-labelledby="admin-secrets-title" {
                        div class="noesis-place-label ui-pane-frame__head" { span id="admin-secrets-title" { "Secrets & Access" } }
                        div class="noesis-admin-pills" {
                            div class="noesis-secrets-action" data-secrets-open { (Button { button_type: true, tone: Some(ButtonTone::Secondary), seats: vec![marker("data-admin-only")], ..Button::new("Your Keys") }) }
                            div data-admin-password-open {
                                (Button { tone: Some(ButtonTone::Secondary), crown_dialog_open: Some(admin_password_dialog_id()), ..Button::new("Admin Password") })
                            }
                            div data-admin-pin-change-open {
                                (Button { button_type: true, tone: Some(ButtonTone::Secondary), crown_dialog_open: Some(change_admin_pin_dialog_id()), ..Button::new("Change Admin PIN") })
                            }
                            div class="noesis-git-identity-action" data-git-identity-open { (Button { button_type: true, tone: Some(ButtonTone::Secondary), seats: vec![marker("data-admin-only")], ..Button::new("Git Identity") }) }
                        }
                        div {
                            (Switch { label: "Require PIN".into(), description: Some("Ask for the household PIN before opening Admin and for protected actions.".into()), disabled: true, seats: vec![marker("data-pin-switch")], ..Default::default() })
                            p class="noesis-admin-feedback" data-pin-feedback role="status" aria-live="polite" {}
                        }
                        div {
                            (Switch { label: "Passwordless sudo".into(), description: Some("Allow sudo on the owner account without entering your account password.".into()), disabled: true, seats: vec![marker("data-sudo-switch")], ..Default::default() })
                            p class="noesis-admin-feedback" data-sudo-feedback role="status" aria-live="polite" {}
                        }
                    }
                    div class="noesis-admin-section" data-admin-section="ownership" aria-labelledby="admin-ownership-title" {
                        div class="noesis-place-label ui-pane-frame__head" { span id="admin-ownership-title" { "Device Ownership" } }
                        div class="noesis-admin-pills" {
                            (Button { button_type: true, tone: Some(ButtonTone::Danger), crown_dialog_open: Some(flip_breaker_dialog_id()),
                                seats: vec![marker("data-flip-breaker-open")], ..Button::new("Flip the Breaker") })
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
    use xenia_kit::composite::{CollapsibleBubble, PaneFrame};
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

pub(super) fn admin_password_dialog() -> Markup {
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
    let warning = Paragraph { text: "Updates your owner login (device & SSH), Keyman admin key store, Sunshine remote desktop, and Hermes Dashboard (active sessions may reconnect). It also sets or updates your personal vault unlock password (LUKS slot 2). Unless you’ve flipped the breaker, your physical Appliance Skeleton Key sticker (slot 0) still unlocks the vault for recovery. Your Admin PIN and browser keyring stay separate.".into() };
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { disabled: true, tone: Some(ButtonTone::Primary), ..Button::new("Update Password") },
    );
    actions.seats.confirm.push(marker("data-admin-password-update"));
    let form = Form { method_post: true, body: html! {
        div data-dialog-form-fields { (warning) (rows) }
        (actions)
    }, ..Form::default() };
    Dialog::new(admin_password_dialog_id(), "Update Admin Password", DialogSize::Medium, form.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
}

fn flip_breaker_dialog_id() -> DialogId {
    DialogId::new("noesis-flip-breaker").expect("static dialog id")
}

pub(super) fn flip_breaker_dialog() -> Markup {
    let form = Form {
        method_post: true,
        body: html! {
            div data-dialog-form-fields {
                (DangerCallout {
                    title: "Your Appliance Skeleton Key sticker will permanently stop working".into(),
                    body: "HOMESERVER LLC cannot recover your device if you forget your Owner Password. If you use Backblaze disaster recovery, you must update your offline recovery records.".into(),
                    ..DangerCallout::default()
                })
                (Input { label: Some("Current Owner Password".into()), name: Some("owner_password".into()),
                    kind: Some("password".into()), autocomplete: Some("current-password".into()),
                    required: true, ..Input::default() })
                (Checkbox { label: "I understand and confirm permanently disabling the Appliance Skeleton Key.".into(),
                    name: Some("confirm_evict_factory_skeleton_key".into()), ..Checkbox::default() })
                p data-flip-breaker-feedback role="status" aria-live="polite" {}
            }
            (ActionRow::new(Button::dismiss("Cancel"), Button {
                tone: Some(ButtonTone::Danger), disabled: true,
                seats: vec![marker("data-flip-breaker-submit")], ..Button::new("Flip the Breaker")
            }))
        },
        ..Form::default()
    };
    Dialog::new(flip_breaker_dialog_id(), "Flip the Breaker", DialogSize::Medium, form.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
}

fn change_admin_pin_dialog_id() -> DialogId {
    DialogId::new("noesis-change-admin-pin").expect("static dialog id")
}

pub(super) fn change_admin_pin_dialog() -> Markup {
    let row = |label: &str, name: &str| SettingRow {
        label: label.into(),
        field: Some(SettingField { name: name.into(), maxlength: Some(512), new_password: false, ..Default::default() }),
        ..Default::default()
    };
    let mut confirm = row("Confirm New PIN", "confirm_pin");
    confirm.seats = SettingRowSeats {
        status: vec![marker("data-admin-pin-match")],
        feedback: vec![marker("data-admin-pin-feedback")],
    };
    let rows = SettingRows { label: "Change Admin PIN fields".into(), rows: vec![
        row("Current PIN", "current_pin"),
        row("New PIN", "new_pin"),
        confirm,
    ] };
    let note = Paragraph { text: "Changes your household Admin PIN for entering Admin Mode on this HomeSI. This is separate from your Admin Password, encrypted vault unlock passphrase, and the Appliance Skeleton Key sticker on the box.".into() };
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { disabled: true, tone: Some(ButtonTone::Primary), ..Button::new("Change PIN") },
    );
    actions.seats.confirm.push(marker("data-admin-pin-submit"));
    let form = Form { method_post: true, action: Some("/admin-pin".into()), autocomplete: Some("off".into()), body: html! {
        div data-dialog-form-fields { (note) (rows) }
        (actions)
    }, ..Form::default() };
    Dialog::new(change_admin_pin_dialog_id(), "Change Admin PIN", DialogSize::Medium, form.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() }).render()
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
