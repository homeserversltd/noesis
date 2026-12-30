use xenia_kit::Render;
use maud::{html, Markup};
use xenia_kit::ux::{
    ActionRow, Button, ButtonTone, Dialog, DialogId, DialogSeats, DialogSize, Form, Input,
};
use xenia_kit::composite::{ManagedRow, ManagedRowSeats, ManagedRows};
use xenia_kit::present::Paragraph;
use super::{modal_seats, marker};

pub(super) fn activity_level_dialog() -> Markup {
    use xenia_kit::composite::{Choice, ChoiceOption};
    let options = [
        ("Basic (Recommended)", "Keep important changes, sign-ins, and problems."),
        ("Standard", "Also keep sign-outs, standalone problems, and scheduled starts."),
        ("Detailed", "Also keep successful tasks, full routine update history, and normal status changes."),
        ("Verbose", "Also keep individual steps that made changes and more administrative activity."),
        ("Everything", "Also keep routine steps and diagnostic reads."),
    ];
    let choice = Choice { name: "activity-level".into(), label: "Recording detail".into(), inline: true,
        options: options.into_iter().enumerate().map(|(i, (title, line))| ChoiceOption {
            value: (i + 1).to_string(), title: title.into(), line: line.into(), ..Default::default()
        }).collect(), ..Default::default() };
    Dialog::new(DialogId::new("noesis-activity-level").expect("static dialog id"), "Recording detail", DialogSize::Medium, html! {
        (choice)
        p data-activity-level-warning hidden { "Higher detail fills the log faster and makes problems harder to spot. Applies from now on; past entries do not change. Set back to Basic when done." }
        p role="status" data-activity-dialog-feedback {}
    }).with_action_row(ActionRow::new(Button::dismiss("Cancel"), Button { button_type: true, disabled: true,
        seats: vec![marker("data-activity-save")], ..Button::new("Save") })).render()
}

pub(super) fn activity_clear_dialog() -> Markup {
    Dialog::new(DialogId::new("noesis-activity-clear").expect("static dialog id"), "Clear the activity log?", DialogSize::Small, html! {
        p data-activity-clear-count { "Checking the number of entries…" }
        p { "One entry recording that you cleared the log will remain." }
        p role="status" data-activity-dialog-feedback {}
    }).with_action_row(ActionRow::new(Button { seats: vec![marker("data-activity-cancel-clear")], ..Button::dismiss("Cancel") }, Button { button_type: true, disabled: true,
        tone: Some(ButtonTone::Danger), seats: vec![marker("data-activity-confirm-clear")], ..Button::new("Clear log") })).render()
}

pub(super) fn confirm_dialog() -> Markup {
    Dialog::new(DialogId::new("noesis-confirm").expect("static dialog id"),
        "Confirm action", DialogSize::Small, html! { p id="noesis-confirm-message" data-confirm-message {} })
        .with_seats(modal_seats("data-confirm-dialog"))
        .with_action_row(ActionRow::new(Button::dismiss("Cancel"), Button {
            button_type: true, tone: Some(ButtonTone::Danger), seats: vec![marker("data-confirm-accept")],
            ..Button::new("Confirm")
        })).render()
}

pub(super) fn admin_pin_dialog() -> Markup {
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

pub(super) fn restart_dialog() -> Markup {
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

pub(super) fn power_shutdown_dialog_id() -> DialogId {
    DialogId::new("noesis-power-shutdown-dialog").expect("static dialog id")
}

pub(super) fn power_shutdown_dialog() -> Markup {
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { button_type: true, tone: Some(ButtonTone::Danger), ..Button::new("Shut Down") },
    );
    actions.seats.confirm.push(marker("data-power-shutdown-confirm"));
    Dialog::new(power_shutdown_dialog_id(), "Shut down this HomeSI?", DialogSize::Small, html! {
        (Paragraph { text: "This HomeSI and its services will be unavailable until you turn it back on.".into() })
        p data-power-shutdown-feedback role="status" aria-live="polite" {}
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() })
        .with_action_row(actions).render()
}

pub(super) fn power_reboot_dialog_id() -> DialogId {
    DialogId::new("noesis-power-reboot-dialog").expect("static dialog id")
}

pub(super) fn power_reboot_dialog() -> Markup {
    let mut actions = ActionRow::new(
        Button { tone: Some(ButtonTone::Secondary), ..Button::dismiss("Cancel") },
        Button { button_type: true, ..Button::new("Reboot") },
    );
    actions.seats.confirm.push(marker("data-power-reboot-confirm"));
    Dialog::new(power_reboot_dialog_id(), "Reboot this HomeSI?", DialogSize::Small, html! {
        (Paragraph { text: "This HomeSI and its services will be temporarily unavailable while it restarts.".into() })
        p data-power-reboot-feedback role="status" aria-live="polite" {}
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() })
        .with_action_row(actions).render()
}
