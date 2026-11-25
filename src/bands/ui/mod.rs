mod assets;
use crate::living::{Document, Indicator, Meter, Portal};
use maud::{html, Markup, DOCTYPE};
use xenia_kit::ux::{Button, ButtonTone, Card, CardBody};
use xenia_kit::composite::{Choice, ChoiceOption, CollapsibleBubble, EmptyState, SettingField, SettingForm, SettingRow, SettingRowSeats, SettingRows, SettingState, StatTile, StatTileSeats, StatTiles, SubTab, SubTabs, Switch, UpdateCard, UpdateCardSeats, UpdateCards, UsageBar, UsageBars, UsageBarState};
use xenia_kit::fragment::DataSeat;
use xenia_kit::layout::{AddPortalCard, AddPortalOpener, AdminGate, PortalCard, PortalDelete, PortalGrid, PortalLink, PortalSeats, PortalState};
use xenia_kit::Render;

pub fn asset(path: &str) -> Option<(&'static str, &'static [u8])> { assets::get(path) }
pub fn portal_image(filename: &str) -> (&'static str, &'static [u8]) {
    asset(&format!("portals/{filename}")).unwrap_or_else(|| asset("portals/default.png").expect("embedded fallback"))
}
pub fn vault_document() -> Markup {
    html! { (DOCTYPE) html lang="en" data-theme="dark" {
        head { meta charset="utf-8"; meta name="viewport" content="width=device-width, initial-scale=1";
            title { "HomeSI" }
            link rel="stylesheet" href="/static/crown/theme.css";
            link rel="stylesheet" href="/static/crown/library/_input.css";
            link rel="stylesheet" href="/static/crown/library/_button.css";
            script src="/static/crown/theme.js" defer {}
            script src="/static/vault.js" defer {}
        }
        body { main data-face-stage="vault" {
            form data-vault-form method="post" autocomplete="off" {
                label for="vault-password" { "Vault password" }
                input id="vault-password" class="ui-input" type="password" autocomplete="current-password" required;
                button type="submit" { "Unlock Vault" }
            }
            p data-vault-result role="status" aria-live="polite" {}
        } }
    } }
}
pub fn document(state: &Document, gate_unavailable: bool) -> Markup {
    html! { (DOCTYPE) html lang="en" data-theme="dark" data-immortal-floor-state="Seated" {
        head {
            meta charset="utf-8"; meta name="viewport" content="width=device-width, initial-scale=1";
            title { "HomeSI" }
            link rel="stylesheet" href="/static/crown/theme.css";
            link rel="stylesheet" href="/static/crown/shell/base-and-chrome.css";
            link rel="stylesheet" href="/static/crown/shell/explain.css";
            @for sheet in LIBRARY { link rel="stylesheet" href=(format!("/static/crown/library/{sheet}")); }
            link rel="stylesheet" href="/static/crown/packs/portals.css";
            link rel="stylesheet" href="/static/crown/packs/stats.css";
            link rel="stylesheet" href="/static/crown/shell/document-2-css.css";
            link rel="stylesheet" href="/static/crown/vendor/fontawesome/css/all.min.css";
            link rel="stylesheet" href="/static/app.css";
            script src="/static/crown/theme.js" defer {}
            script src="/static/crown/explain.js" defer {}
            script src="/static/crown/choice.js" defer {}
            script src="/static/app.js" defer {}
            script src="/static/restart.js" defer {}
        }
        body {
            main class="app" data-product="HomeSI" data-admin-mode="false" {
                @if gate_unavailable { p role="status" { "Caduceus is unavailable; vault status is unknown." } }
                header class="top-bar header" data-flask-react-quarry="Header" { div class="header-top-row" {
                    div class="header-left" {
                        // Crown's host-local uptime has no corresponding Caduceus door.
                        span class="uptime" aria-live="polite" { "Hermes alive: "
                            span data-bind="alive.value" data-bind-attr="title:alive.observed_at" {
                                (state.alive.value.map(|v| v.to_string()).unwrap_or_else(|| "—".into()))
                            }
                        }
                    }
                    div class="header-center" { div class="status-indicators" aria-label="Status indicators" data-bind-each="indicators" {
                        template { (indicator(None)) } @for row in &state.indicators { (indicator(Some(row))) }
                    }

                        button type="button" class="indicator notifications-indicator" data-notifications-open data-bind-attr="title:notifications.label,aria-label:notifications.label" title=(state.notifications.label) aria-label=(state.notifications.label) {
                            i class="fas fa-bell" aria-hidden="true" {}
                            span class="ui-badge ui-badge--small ui-badge--secondary" data-bind="notifications.count" data-bind-hide="notifications.empty" hidden[state.notifications.empty] { (state.notifications.count) }
                        }
                    }
                    div class="header-right" {
                        button type="button" class="theme-button" data-theme-button data-admin-only title="Current theme: dark. Click to switch theme." { span { "dark" } }
                        button type="button" class="admin-button" data-admin-button data-admin-state="logged-out" { "Enter Admin Mode" }
                    }
                } }
                nav class="tab-bar hidden" aria-label="HomeSI views" role="tablist" {
                    div class="tab active" role="tab" tabindex="0" aria-controls="pane-portals" aria-selected="true" data-pane="portals" { span class="tab-name" { "Portals" } }
                    div class="tab" role="tab" tabindex="0" aria-controls="pane-admin" aria-selected="false" data-pane="admin" data-admin-only { span class="tab-name" { "Admin" } }
                }
                section class="content" {
                    section class="pane active" id="pane-portals" data-pane-panel="portals" data-view-panel="portals" aria-label="Portals" {
                        div class="portals-tablet" data-portals-viewport data-react-quarry="PortalsTablet" {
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
                    section class="pane" id="pane-admin" data-pane-panel="admin" aria-label="Admin" data-admin-only {
                        (admin_tabs(state))
                    }
                }
                div class="modal-backdrop" data-admin-modal-backdrop aria-hidden="true" {
                    section class="modal" role="dialog" aria-modal="true" aria-labelledby="admin-modal-title" {
                        h2 id="admin-modal-title" { "Enter Admin Mode" }
                        div class="modal-body" {
                            form data-admin-form autocomplete="off" {
                                label { "Household PIN" input class="ui-input" name="pin" type="password" autocomplete="off" required; }
                                button type="submit" { "Enter" }
                                p data-admin-feedback role="status" aria-live="polite" {}
                            }
                        }
                        div class="modal-actions" { button type="button" class="secondary" data-admin-close data-modal-close { "Cancel" } }
                    }
                }

                (crate::notifications::modal(&state.notifications))
                div class="modal-backdrop" data-indicator-modal-backdrop aria-hidden="true" {
                    section class="modal" role="dialog" aria-modal="true" aria-labelledby="indicator-modal-title" {
                        h2 id="indicator-modal-title" data-indicator-title {}
                        div class="modal-body modal-content" data-indicator-content role="status" aria-live="polite" {}
                        div class="modal-actions" { button type="button" class="secondary" data-indicator-close data-modal-close { "Close" } }
                    }
                }
                div class="modal-backdrop" data-restart-modal-backdrop aria-hidden="true" {
                    section class="modal" data-admin-only role="dialog" aria-modal="true" aria-labelledby="restart-modal-title" {
                        h2 id="restart-modal-title" { "Restart" }
                        div class="modal-body modal-content" {
                            template data-restart-row {
                                li class="noesis-restart-row" {
                                    span { span data-restart-label {} small data-restart-here hidden { "this page" } }
                                    (Button { button_type: true, ..Button::new("Restart") })
                                }
                            }
                            ul class="noesis-restart-rows" data-restart-rows aria-label="Restartable services" hidden {}
                            p data-restart-feedback role="status" aria-live="polite" {}
                        }
                        div class="modal-actions" { button type="button" class="secondary" data-modal-close { "Close" } }
                    }
                }
                footer class="noesis-connection" { span id="connection-status" role="status" { "Connecting…" } }
                div class="portal-modal-overlay" data-add-portal-modal hidden {
                    section class="portal-modal-content add-portal-modal" role="dialog" aria-modal="true" aria-labelledby="add-portal-title" {
                        div class="modal-header" { h2 id="add-portal-title" { "Add Portal" } button type="button" class="close-button" data-add-portal-close data-modal-close aria-label="Close" { "×" } }
                        form class="portal-form" data-portal-add novalidate {
                            @for (name, label, hint) in [
                                ("name", "Name", "The name on the tile. Two portals can't share a name."),
                                ("description", "Description", "One short line under the name, so everyone knows what it's for."),
                                ("localURL", "Address on your home network", "Where the tile takes you at home, like https://jellyfin.home.arpa, or a page on this box like /manual/.")
                            ] {
                                div class="form-group" {
                                    label for=(format!("portal-{name}")) { (label) button type="button" data-explain-dot data-explain-hint=(hint) aria-label=(format!("About {label}")) aria-expanded="false" { "ⓘ" } }
                                    input id=(format!("portal-{name}")) name=(name) maxlength="2048";
                                    @if name == "name" { p class="error-text" data-portal-name-error role="alert" hidden {} }
                                }
                            }
                            div class="form-group" {
                                label { "Kind" button type="button" data-explain-dot data-explain-hint="What sits behind the tile. Open the list: each choice says what it means." aria-label="About Kind" aria-expanded="false" { "ⓘ" } }
                                (Choice { name: "type".into(), label: "Kind".into(), options: vec![
                                    ChoiceOption { value: "link".into(), icon: "fa-link".into(), title: "Just a link".into(), line: "Opens a page. Nothing on this box to watch.".into(), checked: true },
                                    ChoiceOption { value: "systemd".into(), icon: "fa-cog".into(), title: "App on this box".into(), line: "Runs here all the time. The box keeps an eye on it.".into(), checked: false },
                                    ChoiceOption { value: "script".into(), icon: "fa-scroll".into(), title: "Script-started".into(), line: "Runs here, started by a script. Changes need a restart.".into(), checked: false },
                                ], seats: vec![] })
                            }
                            (CollapsibleBubble { title: "More options".into(), line: "Programs, port and outside address".into(), open: false, seats: vec![marker("data-portal-more")], body: html! {
                                div class="form-group" data-portal-service-fields { label for="portal-services" { "Programs that run it" button type="button" data-explain-dot data-explain-hint="The background programs behind this app, like jellyfin. Separate several with commas. The box watches whether they're running." aria-label="About Programs that run it" aria-expanded="false" { "ⓘ" } } input id="portal-services" name="services"; }
                                div class="form-group" data-portal-service-fields { label for="portal-port" { "Port" button type="button" data-explain-dot data-explain-hint="The number the app listens on, like 8096." aria-label="About Port" aria-expanded="false" { "ⓘ" } } input id="portal-port" name="port" type="number" min="1" max="65535"; }
                                div class="form-group" { label for="portal-remote" { "Address from outside your home" button type="button" data-explain-dot data-explain-hint="Only used when the home address is empty. Leave it blank if you're not sure." aria-label="About Address from outside your home" aria-expanded="false" { "ⓘ" } } input id="portal-remote" name="remoteURL"; }
                            } })
                            p class="error-text" data-portal-add-error role="alert" hidden {}
                            div class="form-actions" { (Button::new("Add Portal")) }
                        }
                    }
                }
                noscript { p { "This page shows the current state. Live updates and changes need JavaScript." } }
            }
        }
    } }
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
        meter: vec![data("data-bind-attr", format!("value:system.{path}.width"))],
        detail: vec![data("data-bind", format!("system.{path}.details")), data("data-bind-show", format!("system.{path}.details"))],
    };
    if meter.and_then(|m| m.width).is_none() { tile.seats.meter.push(data("data-initial-hidden", "true".into())); }
    tile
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
        system_tile("Disk /", "⌂", "disk", Some(&state.system.disk), false), temperature, uptime, gpu,
    ] };
    let marker = |name: &str| DataSeat::new(name, None).expect("static data seat");
    let row = |label: &str, action: &str, name: &str, min, max, new_password, form_seats, status, status_seats, feedback, good| SettingRow {
        label: label.into(), status, state: if good { SettingState::Ok } else { SettingState::Unset },
        field: Some(SettingField { name: name.into(), minlength: min, maxlength: max, new_password }),
        action: Some(Button::new("Set")), form: Some(SettingForm { action: action.into(), seats: form_seats }),
        seats: SettingRowSeats { status: status_seats, feedback: vec![marker(feedback)] },
    };
    let secrets = SettingRows { label: "Secrets".into(), rows: vec![
        row("Your HomeServer's Forgejo token", "/thyrsus/forge-token", "token", None, None, false,
            vec![marker("data-forge-token"), data("data-bind-attr", "data-token-present:forge.token_present,data-reachable:forge.reachable".into())],
            Some(state.forge.summary.clone()), vec![data("data-bind", "forge.summary".into())], "data-forge-feedback",
            state.forge.token_present == Some(true) && state.forge.reachable == Some(true)),
        row("Hermes dashboard password", "/hermes/dashboard-login", "password", Some(12), Some(256), true,
            vec![marker("data-dashboard-login")], None, vec![], "data-dashboard-feedback", false),
        row("Woodpecker agent token", "/woodpecker/agent-token", "token", None, Some(256), false,
            vec![marker("data-woodpecker-token"), data("data-bind-attr", "data-token-present:woodpecker.token_present,data-unit-active:woodpecker.unit_active".into())],
            Some(state.woodpecker.summary.clone()), vec![data("data-bind", "woodpecker.summary".into())], "data-woodpecker-feedback",
            state.woodpecker.token_present == Some(true) && state.woodpecker.unit_active == Some(true)),
    ] };
    let empty_updates = EmptyState { title: "Nothing waiting".into(), why: Some("There are no updates waiting for your decision.".into()), next: Some("Check back later for updates.".into()), ..Default::default() };
    let update_card = |silenced, diff| UpdateCard { silenced, diff, sentence: Some(String::new()), seats: UpdateCardSeats { feedback: vec![marker("data-update-feedback")], ..Default::default() }, ..Default::default() };
    let waiting = update_card(false, Some(String::new()));
    let silenced = update_card(true, Some(String::new()));
    let no_diff = update_card(false, None);
    let silenced_no_diff = update_card(true, None);
    let update_frame = UpdateCards { label: "Updates".into(), cards: vec![] };
    let silenced_frame = UpdateCards { label: "Updates".into(), cards: vec![silenced.clone()] };
    let bars = UsageBars { label: "GPU memory".into(), bars: vec![] };
    let slot_bar = UsageBar { detail: Some(String::new()), action: Some(Button::new("Eject")), ..Default::default() };
    let used_bar = UsageBar { state: UsageBarState::Total, ..Default::default() };
    let shelf = SettingRows { label: "Model shelf".into(), rows: vec![] };
    let shelf_row = SettingRow { label: String::new(), status: Some(String::new()), state: SettingState::Unset, field: None, action: Some(Button::new("Slot in")), form: None, seats: SettingRowSeats::default() };
    let empty_gpu = EmptyState { title: "No GPU on this box".into(), why: Some("Local models load into a graphics card's own memory.".into()), next: Some("Add a graphics card to load models.".into()), ..Default::default() };
    let switch = Switch { label: "Wi-Fi radio".into(), disabled: true, seats: vec![DataSeat::new("data-wifi-switch", None).expect("static data seat")], ..Default::default() };
    let tab = |id: &str, label: &str, content: Markup| SubTab { id: id.into(), label: label.into(), content, ..Default::default() };
    let mut updates = tab("updates", "Updates", html! {
        (update_status_card())
        template data-updates-empty { (empty_updates.clone()) } template data-updates-frame { (update_frame) } template data-updates-silenced-frame { (silenced_frame) } template data-update-waiting { (waiting) } template data-update-silenced { (silenced) } template data-update-no-diff { (no_diff) } template data-update-silenced-no-diff { (silenced_no_diff) } div data-updates-list { (empty_updates) }
    });
    updates.count = Some("—".into());
    let mut wifi = tab("wifi", "Wi-Fi", html! { template data-wifi-row { (switch) } div data-wifi-rows {} p data-wifi-feedback role="status" aria-live="polite" {} });
    wifi.hidden = true;
    SubTabs { scope: "admin".into(), label: "Admin sections".into(), depth: 1, selected: Some("system".into()), tabs: vec![
        tab("system", "System", html! {
            (system)
            div class="noesis-restart-action" data-restart-open data-admin-only {
                (Button { button_type: true, ..Button::new("Restart") })
            }
        }), tab("secrets", "Secrets", html! { (secrets) }), updates,
        tab("memory", "Memory", html! { template data-memory-empty { (empty_gpu) } template data-memory-bars { (bars) } template data-memory-slot { (slot_bar) } template data-memory-used { (used_bar) } template data-memory-shelf { (shelf) } template data-memory-shelf-row { (shelf_row) } div data-memory-content { "Loading…" } p data-memory-feedback role="status" aria-live="polite" {} }), wifi,
    ] }
}
fn update_status_card() -> Markup {
    let now = Button { button_type: true, tone: Some(ButtonTone::Primary), disabled: true, ..Button::new("Update Now (?)") };
    let timer = Switch {
        label: "Automatic updates".into(),
        description: Some("Install available updates automatically on schedule.".into()),
        disabled: true, seats: vec![marker("data-update-timer")], ..Default::default()
    };
    html! { section data-update-status-card aria-label="Update status" {
        (Card { body_wrapper: true, body: CardBody::Markup(html! {
            h2 data-update-headline aria-live="polite" { "Update status unavailable" }
            p { small data-update-last { "Last update time unavailable" } }
            p data-update-history aria-label="Recent update runs" { "History unavailable" }
            div data-update-failures {}
            p data-update-now { (now) }
            p data-update-timer-unavailable { "Automatic updates status unavailable" }
            div data-update-timer-row hidden { (timer) }
            p data-update-status-feedback role="status" aria-live="polite" {}
        }), ..Default::default() })
    } }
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
    html! { button type="button" class=(value.map(|v| v.class_name.as_str()).unwrap_or("indicator")) data-indicator=(value.map(|v| v.id.as_str()).unwrap_or("")) data-bind-attr="class:class_name,title:label,aria-label:label,data-indicator:id" title=(value.map(|v| v.label.as_str()).unwrap_or("")) aria-label=(value.map(|v| v.label.as_str()).unwrap_or("")) {
        svg class="indicator-icon" viewBox="0 0 24 24" aria-hidden="true" { path d=(value.map(|v| v.icon_path.as_str()).unwrap_or("")) data-bind-attr="d:icon_path" {} }
        span class="power-value-small" data-bind-show="is_power" hidden[!value.is_some_and(|v| v.is_power)] { span class="power-value-small-number" data-bind="reading" { (value.map(|v| v.reading.as_str()).unwrap_or("")) } span class="power-value-small-unit" { "W" } }
    } }
}

const LIBRARY: &[&str] = &[
    "_stat-tile.css", "_sub-tabs.css", "_switch.css", "_empty-state.css", "_setting-row.css", "_update-card.css", "_usage-bar.css",
    "_notification-tile.css",
    "_badge.css",
    "_breadcrumbs.css",
    "_button.css",
    "_calendar.css",
    "_card.css",
    "_checkbox.css",
    "_collapsible.css",
    "_choice.css",
    "_editable-field.css",
    "_file-input.css",
    "_icon-button.css",
    "_input.css",
    "_ip-calendar.css",
    "_loading-spinner.css",
    "_modal.css",
    "_nested-button.css",
    "_plus-button.css",
    "_progress-bar.css",
    "_row-info-tile.css",
    "_select.css",
    "_skeleton.css",
    "_slider.css",
    "_slot.css",
    "_table.css",
    "_tabs.css",
    "_text-box.css",
    "_time-picker.css",
    "_toast.css",
    "_toggle.css",
    "_visibility-toggle.css",
];

fn safe_url(url: &str) -> &str {
    if !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '\\')
        && (url.starts_with("https://") || url.starts_with("http://") || url.starts_with('#') || (url.starts_with('/') && !url.starts_with("//"))) { url } else { "#" }
}
