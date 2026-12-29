use xenia_kit::Render;
use crate::living::Indicator;
use maud::{html, Markup};
use xenia_kit::ux::{
    ActionRow, Badge, Button, ButtonTone, Dialog, DialogId, DialogSize, IndicatorChip, Input,
    Size, Tone,
};
use xenia_kit::composite::{
    MarkTone, StatTile, StatTileSeats, StatTiles, StatusMark, BubbleCard, DrillDown,
    DrillDownSeats, DrillDownView, DrillDownViewSeats, InlineControlRow, LineChart,
    LineChartSeats, ManagedRow, ManagedRowSeats, ManagedRows,
};
use xenia_kit::review::{ResultLine, ResultLineSeats};
use super::{modal_seats, data, marker};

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

pub(super) fn indicator_dialog() -> Markup {
    let mut seats = modal_seats("data-indicator-modal-backdrop");
    seats.title.push(marker("data-indicator-title"));
    let dialog = Dialog::new(DialogId::new("indicator-modal").expect("static dialog id"),
        "Indicator details", DialogSize::Medium, html! {
            div data-indicator-content {}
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
                    p data-services-empty hidden { "No services on this HomeSI." }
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

pub(super) fn indicator(value: Option<&Indicator>) -> Markup {
    let label = value.map(|v| v.label.as_str()).unwrap_or("");
    let mut seats = vec![
        data("data-indicator", value.map(|v| v.id.clone()).unwrap_or_default()),
        data("data-bind-attr", "class:class_name,title:label,aria-label:label,data-indicator:id".into()),
    ];
    if let Some(row) = value { seats.push(data("data-bind-item", row.id.clone())); }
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
        seats,
        ..IndicatorChip::default()
    }.render()
}

pub(super) fn notifications_indicator(state: &crate::notifications::Notifications) -> Markup {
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
