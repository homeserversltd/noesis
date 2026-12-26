use xenia_kit::Render;
use maud::{html, Markup};
use xenia_kit::ux::{Button, ButtonTone, Dialog, DialogId, DialogSize};
use xenia_kit::composite::{
    Switch, UpdateOutcomePill, UpdateOutcomeStrip, UpdateOutcomeTone, UpdateModeDelta,
    UpdateModeDeltaSeats,
};
use super::marker;

pub(super) fn update_status_card() -> Markup {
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

pub(super) fn update_modals() -> Markup {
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
