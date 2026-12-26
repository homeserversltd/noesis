use xenia_kit::Render;
use maud::{html, Markup};
use xenia_kit::ux::{
    ActionRow, ActionRowSeats, Badge, Button, ButtonTone, Checkbox, Dialog, DialogId, DialogSize,
    Form, Input, Size,
};
use xenia_kit::composite::{
    MarkTone, StatusMark, PaneFrame, PaneTone, DangerCallout, DriveChiplet, DriveChipletSeats,
    DriveOverviewCard, DriveOverviewCardSeats, ExplainedActionList, ExplainedActionListSeats,
    ExplainedActionRow, ExplainedActionRowSeats, DetailSheet, StepStrip, StepStripSeats,
    StepItem, StepState, UsageBar, UsageBarSeats, UsageBars,
};
use super::{modal_seats, data, marker};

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

pub(super) fn admin_drives() -> Markup {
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

pub(super) fn backups_pane() -> Markup {
    html! {
        section class="pane" id="pane-backups" data-pane-panel="backups" role="tabpanel" aria-labelledby="tab-backups" data-admin-only {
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
    }
}
