mod assets;
use crate::living::{Document, Indicator, Portal, Row, Section};
use maud::{html, Markup, PreEscaped, DOCTYPE};
use pulldown_cmark::{html::push_html, CowStr, Event, Options, Parser, Tag, TagEnd};
use xenia_kit::ux::{Button, Card, CardBody};
type Manual<'a> = Option<(&'a str, Result<&'a str, &'a str>)>;
pub fn asset(path: &str) -> Option<(&'static str, &'static [u8])> { assets::get(path) }
pub fn portal_image(filename: &str) -> (&'static str, &'static [u8]) {
    asset(&format!("portals/{filename}")).unwrap_or_else(|| asset("portals/default.png").expect("embedded fallback"))
}
pub fn document(state: &Document, manual: Manual<'_>, tab: &str) -> Markup {
    let selected = if manual.is_some() { "manual" } else if tab == "si" { "si" } else { "portals" };
    html! { (DOCTYPE) html lang="en" data-theme="dark" data-immortal-floor-state="Seated" {
        head {
            meta charset="utf-8"; meta name="viewport" content="width=device-width, initial-scale=1";
            title { "HomeSI" }
            link rel="stylesheet" href="/static/crown/theme.css";
            link rel="stylesheet" href="/static/crown/shell/base-and-chrome.css";
            @for sheet in LIBRARY { link rel="stylesheet" href=(format!("/static/crown/library/{sheet}")); }
            link rel="stylesheet" href="/static/crown/packs/portals.css";
            link rel="stylesheet" href="/static/crown/shell/document-2-css.css";
            link rel="stylesheet" href="/static/crown/vendor/fontawesome/css/all.min.css";
            link rel="stylesheet" href="/static/app.css";
            script src="/static/app.js" defer {}
        }
        body data-manual-loaded=(manual.is_some().to_string()) {
            main class="app" data-product="HomeSI" data-admin-mode="false" {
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
                    } }
                    div class="header-right" { button type="button" class="admin-button" data-admin-button data-admin-state="logged-out" { "Enter Admin Mode" } }
                } }
                nav class="tab-bar" role="tablist" aria-label="HomeSI primary tabs" data-admin-mode="false" data-hidden="false" {
                    @for (id, title) in [("portals", "Portals"), ("manual", "Manual"), ("si", "SI")] {
                        div class=(if selected == id {"tab active"} else {"tab"}) role="tab" tabindex="0" aria-controls=(format!("pane-{id}")) aria-selected=((selected == id).to_string()) data-pane=(id) data-tab-id=(id) data-visibility="visible" {
                            div class="tab-visibility-column" aria-hidden="true" {}
                            span class="tab-name" { (title) }
                            div class="tab-star-column" { button type="button" class=(if id == "portals" {"star-button fas fa-star"} else {"star-button far fa-star"}) aria-pressed=((id == "portals").to_string()) aria-label=(format!("{title} tab")) {} }
                        }
                    }
                }
                section class="content noesis-content" {
                    section class=(if selected == "portals" {"pane active"} else {"pane"}) id="pane-portals" data-pane-panel="portals" data-view-panel="portals" role="tabpanel" aria-label="Portals" hidden[selected != "portals"] {
                        div class="portals-tablet" data-portals-viewport data-react-quarry="PortalsTablet" {
                            div class="portals-grid" data-portals-grid data-bind-each="portals.rows" {
                                template { (portal(None)) }
                                article class="portal-card portal-empty" data-bind-keep data-bind-show="portals.empty" hidden[!state.portals.empty] { h2 { "Your portals belong here" } p { "Add a portal in Admin Mode to get started." } }
                                article class="portal-card portal-empty" data-bind-keep data-bind-hide="portals.available" hidden[state.portals.available] { p { "Your portals are not available yet." } }
                                @for row in &state.portals.rows { (portal(Some(row))) }
                                div class="portal-card add-portal-card" data-bind-keep data-bind-tail data-admin-only data-admin-viewport="portals" data-add-portal-open role="button" tabindex="0" aria-label="Add new portal" {
                                    div class="portal-card-face" { div class="add-portal-content" {
                                        div class="add-portal-icon" { i class="fas fa-plus" {} }
                                        h3 class="add-portal-title" { "Add Portal" } p class="add-portal-description" { "Create a new portal for your services" }
                                    } }
                                }
                            }
                            details class="noesis-authorization" data-admin-only {
                                summary { "PIN, if required" } label { "Household PIN" input class="ui-input" name="pin" type="password" autocomplete="off"; }
                            }
                            p id="action-status" class="noesis-feedback" role="status" aria-live="polite" {}
                        }
                    }
                    section class=(if selected == "manual" {"pane active"} else {"pane"}) id="pane-manual" data-pane-panel="manual" data-view-panel="manual" role="tabpanel" aria-label="Manual" hidden[selected != "manual"] {
                        div class="noesis-manual" {
                            @match manual {
                                Some((path, Ok(text))) => { a href="/manual/" { "Contents" } article class="prose" { (PreEscaped(markdown(text, path))) } },
                                Some((_, Err(_))) => p { "Your manual is not available yet." },
                                None => a href="/manual/" { "Read your manual" },
                            }
                        }
                    }
                    section class=(if selected == "si" {"pane active"} else {"pane"}) id="pane-si" data-pane-panel="si" data-view-panel="si" role="tabpanel" aria-label="SI" hidden[selected != "si"] {
                        div class="noesis-si" { div class="noesis-si-grid" {
                            (rows_panel("Memory card", "si.card", &state.si.card))
                            (rows_panel("Who burns what", "si.consumers", &state.si.consumers))
                            (rows_panel("Providers", "si.providers", &state.si.providers))
                        }
                        (Card { header: Some("Your HomeServer".into()), body: CardBody::Markup(html! {
                            form data-forge-token method="post" action="/thyrsus/forge-token" autocomplete="off" {
                                label { "Your HomeServer's Forgejo token" input class="ui-input" name="token" type="password" autocomplete="off" required; }
                                (Button::new("Save"))
                                p data-bind="forge.summary" role="status" aria-live="polite" { (&state.forge.summary) }
                                p data-forge-feedback role="status" aria-live="polite" {}
                            }
                        }), ..Card::default() }) }
                    }
                }
                footer class="noesis-connection" { span id="connection-status" role="status" { "Connecting…" } }
                div class="portal-modal-overlay" data-add-portal-modal hidden {
                    section class="portal-modal-content add-portal-modal" role="dialog" aria-modal="true" aria-labelledby="add-portal-title" {
                        div class="modal-header" { h2 id="add-portal-title" { "Add Portal" } button type="button" class="close-button" data-add-portal-close aria-label="Close" { "×" } }
                        form class="portal-form" data-portal-add {
                            @for (name, label) in [("name", "Name"), ("description", "Description"), ("localURL", "Local URL")] {
                                div class="form-group" { label for=(format!("portal-{name}")) { (label) } input id=(format!("portal-{name}")) name=(name) required[name == "name"] maxlength="2048"; }
                            }
                            details { summary { "More options" }
                                div class="form-group" { label for="portal-services" { "Services (comma-separated)" } input id="portal-services" name="services"; }
                                div class="form-group" { label for="portal-type" { "Type" } input id="portal-type" name="type" value="systemd"; }
                                div class="form-group" { label for="portal-port" { "Port" } input id="portal-port" name="port" type="number" min="1" max="65535"; }
                                div class="form-group" { label for="portal-remote" { "Remote URL" } input id="portal-remote" name="remoteURL"; }
                            }
                            div class="form-actions" { (Button::new("Add Portal")) }
                        }
                    }
                }
                noscript { p { "This page shows the current state. Live updates and changes need JavaScript." } }
            }
        }
    } }
}
fn portal(value: Option<&Portal>) -> Markup {
    let name = value.map(|p| p.entry.name.as_str()).unwrap_or("");
    html! { div class="portal-element" data-portal-element data-visible="true" {
        button type="button" class="delete-portal-button" data-admin-only data-admin-viewport="portals" data-portal-remove data-portal-delete data-bind-attr="data-slug:slug,data-portal-name:name" data-slug=(value.map(|p| p.slug.as_str()).unwrap_or("")) data-portal-name=(name) aria-label="Delete portal" title="Delete portal" { i class="fas fa-trash" aria-hidden="true" {} }
        article class="portal-card unknown" data-portal-card data-portal-name=(name) data-portal-url=(safe_url(value.map(|p| p.destination.as_str()).unwrap_or("#"))) data-portal-services=(value.map(|p| p.services_json.as_str()).unwrap_or("[]")) data-bind-attr="data-portal-name:name,data-portal-url:destination,data-portal-services:services_json" role="link" tabindex="0" {
            div class="portal-card-face" { div class="portal-card-header" {
                img src=(value.map(|p| p.icon.as_str()).unwrap_or("/api/portals/images/default.png")) data-bind-src="icon" alt=(format!("{name} icon")) data-bind-attr="alt:name" class="portal-icon";
                h2 class="portal-name" data-bind="name" { (name) }
                p class="portal-description" data-bind="description" { (value.map(|p| p.entry.description.as_str()).unwrap_or("")) }
            } div class="portal-meta" {} }
        }
    } }
}
fn indicator(value: Option<&Indicator>) -> Markup {
    html! { button type="button" class=(value.map(|v| v.class_name.as_str()).unwrap_or("indicator")) data-indicator=(value.map(|v| v.id.as_str()).unwrap_or("")) data-bind-attr="class:class_name,title:label,aria-label:label,data-indicator:id" title=(value.map(|v| v.label.as_str()).unwrap_or("")) aria-label=(value.map(|v| v.label.as_str()).unwrap_or("")) {
        svg class="indicator-icon" viewBox="0 0 24 24" aria-hidden="true" { path d=(value.map(|v| v.icon_path.as_str()).unwrap_or("")) data-bind-attr="d:icon_path" {} }
        span class="power-value-small" data-bind-show="is_power" hidden[!value.is_some_and(|v| v.is_power)] { span class="power-value-small-number" data-bind="reading" { (value.map(|v| v.reading.as_str()).unwrap_or("")) } span class="power-value-small-unit" { "W" } }
    } }
}
fn rows_panel(title: &str, path: &str, section: &Section<Row>) -> Markup {
    html! { (Card { header: Some(title.into()), body: CardBody::Markup(html! {
        p data-bind=(format!("{path}.summary")) { (&section.summary) }
        dl data-bind-each=(format!("{path}.rows")) { template { (row(None)) } @for value in &section.rows { (row(Some(value))) } }
    }), ..Card::default() }) }
}
fn row(value: Option<&Row>) -> Markup {
    html! { div class="noesis-row" {
        dt data-bind="name" { (value.map(|r| r.name.as_str()).unwrap_or("")) }
        dd { strong data-bind="value" { (value.map(|r| r.value.as_str()).unwrap_or("")) } small data-bind="detail" { (value.map(|r| r.detail.as_str()).unwrap_or("")) } }
    } }
}

const LIBRARY: &[&str] = &[
    "_badge.css",
    "_breadcrumbs.css",
    "_button.css",
    "_calendar.css",
    "_card.css",
    "_checkbox.css",
    "_collapsible.css",
    "_editable-field.css",
    "_file-input.css",
    "_icon-button.css",
    "_input.css",
    "_ip-calendar.css",
    "_loading-spinner.css",
    "_modal.css",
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
fn manual_url(current: &str, destination: &str) -> String {
    let (path, fragment) = destination.split_once('#').unwrap_or((destination, ""));
    if path.is_empty() { return format!("#{fragment}"); }
    let absolute = reqwest::Url::parse(path).ok();
    let path = absolute.as_ref().map(|u| u.path()).unwrap_or(path);
    let document = path.ends_with(".md") || path.trim_start_matches('/') == "llms.txt";
    if !document { return safe_url(destination).to_owned(); }
    let mut parts = if path.starts_with('/') || absolute.is_some() { Vec::new() }
        else { current.rsplit_once('/').map(|(parent, _)| parent.split('/').collect()).unwrap_or_default() };
    for part in path.split('/') {
        match part { "" | "." => {}, ".." => { if parts.pop().is_none() { return "#".into(); } }, part => parts.push(part) }
    }
    if parts.iter().any(|part| !part.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))) { return "#".into(); }
    format!("/manual/{}{}{}", parts.join("/"), if fragment.is_empty() { "" } else { "#" }, fragment)
}
fn markdown(text: &str, current: &str) -> String {
    let parser = Parser::new_ext(text, Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH).map(|event| match event {
        // The manual is content, never a second script or renderer.
        Event::Html(text) | Event::InlineHtml(text) => Event::Text(text),
        Event::Start(Tag::Link { link_type, dest_url, title, id }) => Event::Start(Tag::Link {
            link_type, dest_url: CowStr::from(manual_url(current, &dest_url)), title, id }),
        Event::Start(Tag::Image { .. }) | Event::End(TagEnd::Image) => Event::Text(CowStr::from("")),
        event => event,
    });
    let mut output = String::new();
    push_html(&mut output, parser);
    output
}
