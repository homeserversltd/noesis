mod assets;
use crate::living::{Document, Indicator, Meter, Portal};
use maud::{html, Markup, DOCTYPE};
use xenia_kit::ux::Button;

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
            @for sheet in LIBRARY { link rel="stylesheet" href=(format!("/static/crown/library/{sheet}")); }
            link rel="stylesheet" href="/static/crown/packs/portals.css";
            link rel="stylesheet" href="/static/crown/packs/stats.css";
            link rel="stylesheet" href="/static/crown/shell/document-2-css.css";
            link rel="stylesheet" href="/static/crown/vendor/fontawesome/css/all.min.css";
            link rel="stylesheet" href="/static/app.css";
            script src="/static/app.js" defer {}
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
                    div class="header-right" { button type="button" class="admin-button" data-admin-button data-admin-state="logged-out" { "Enter Admin Mode" } }
                } }
                section class="content noesis-content" {
                    nav class="tab-bar hidden" aria-label="HomeSI views" role="tablist" {
                        div class="tab active" role="tab" tabindex="0" aria-controls="pane-portals" aria-selected="true" data-pane="portals" { span class="tab-name" { "Portals" } }
                        div class="tab" role="tab" tabindex="0" aria-controls="pane-admin" aria-selected="false" data-pane="admin" data-admin-only { span class="tab-name" { "Admin" } }
                    }
                    section class="pane active" id="pane-portals" data-pane-panel="portals" data-view-panel="portals" aria-label="Portals" {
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
                            p id="action-status" class="noesis-feedback" role="status" aria-live="polite" {}
                        }
                    }
                    section class="pane" id="pane-admin" data-pane-panel="admin" aria-label="Admin" data-admin-only {
                        div class="admin-subheader" {
                            button type="button" data-secrets-open { "Secrets" }
                            button type="button" data-updates-open { "Updates · " span data-updates-count { "—" } }
                            button type="button" data-memory-open { "Memory" }
                            button type="button" data-wifi-open hidden { "Wi-Fi" }
                        }
                        div class="stat-element" {
                            div class="stat-header" { h3 class="stat-title" { "System" } }
                            div class="stat-content" { div class="memory-stats" {
                                (system_meter("CPU", "cpu", Some(&state.system.cpu)))
                                (system_meter("RAM", "ram", Some(&state.system.ram)))
                                (system_meter("Disk /", "disk", Some(&state.system.disk)))
                                div data-bind-show="system.gpu" hidden[state.system.gpu.is_none()] { (system_meter("GPU", "gpu", state.system.gpu.as_ref())) }
                                div class="memory-details" { span { "Temperature" } span data-bind="system.temperature" { (state.system.temperature.as_deref().unwrap_or("—")) } }
                                div class="memory-details" { span { "Uptime" } span data-bind="system.uptime" { (state.system.uptime.as_deref().unwrap_or("—")) } }
                            } }
                        }
                    }
                }
                div class="modal-backdrop" data-secrets-modal aria-hidden="true" {
                    section class="modal" role="dialog" aria-modal="true" aria-label="Secrets" {
                        h2 { "Secrets" }
                        div class="modal-body" {
                            form data-forge-token method="post" action="/thyrsus/forge-token" autocomplete="off" {
                                label { "Your HomeServer's Forgejo token" input class="ui-input" name="token" type="password" autocomplete="off" required; }
                                (Button::new("Set"))
                                p data-bind="forge.summary" role="status" aria-live="polite" { (&state.forge.summary) }
                                p data-forge-feedback role="status" aria-live="polite" {}
                            }
                            form data-dashboard-login method="post" action="/hermes/dashboard-login" {
                                label { "Hermes dashboard password" input class="ui-input" name="password" type="password" minlength="12" maxlength="256" autocomplete="new-password" required; }
                                (Button::new("Set"))
                                p data-dashboard-feedback role="status" aria-live="polite" {}
                            }
                            form data-woodpecker-token method="post" action="/woodpecker/agent-token" autocomplete="off" {
                                label { "Woodpecker agent token" input class="ui-input" name="token" type="password" maxlength="256" autocomplete="off" required; }
                                (Button::new("Set"))
                                p data-bind="woodpecker.summary" role="status" aria-live="polite" { (&state.woodpecker.summary) }
                                p data-woodpecker-feedback role="status" aria-live="polite" {}
                            }
                        }
                        div class="modal-actions" { button type="button" class="secondary" data-secrets-close { "Close" } }
                    }
                }
                div class="modal-backdrop" data-updates-modal aria-hidden="true" {
                    section class="modal" role="dialog" aria-modal="true" aria-label="Updates" {
                        h2 { "Updates" }
                        div class="modal-body" { div data-updates-list { "Nothing waiting" } }
                        div class="modal-actions" { button type="button" class="secondary" data-updates-close { "Close" } }
                    }
                }
                div class="modal-backdrop" data-memory-modal aria-hidden="true" {
                    section class="modal" role="dialog" aria-modal="true" aria-label="Memory" {
                        h2 { "Memory" }
                        div class="modal-body" { div data-memory-content { "Loading…" } p data-memory-feedback role="status" aria-live="polite" {} }
                        div class="modal-actions" { button type="button" class="secondary" data-memory-close { "Close" } }
                    }
                }
                div class="modal-backdrop" data-wifi-modal aria-hidden="true" {
                    section class="modal" role="dialog" aria-modal="true" aria-label="Wi-Fi" {
                        h2 { "Wi-Fi" }
                        div class="modal-body" {
                            label { input type="checkbox" role="switch" data-wifi-switch disabled; " Wi-Fi radio" }
                            p data-wifi-feedback role="status" aria-live="polite" {}
                        }
                        div class="modal-actions" { button type="button" class="secondary" data-wifi-close { "Close" } }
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
                        div class="modal-actions" { button type="button" class="secondary" data-admin-close { "Cancel" } }
                    }
                }

                (crate::notifications::modal(&state.notifications))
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
fn system_meter(title: &str, path: &str, meter: Option<&Meter>) -> Markup {
    html! { div class="memory-current" {
        div class="memory-label" { (title) }
        div class="memory-bar ui-progress-bar__container" {
            div class="memory-bar-fill ui-progress-bar__fill ui-progress-bar__fill--memory" data-bind-width=(format!("system.{path}.width")) {
                span class="memory-text ui-progress-bar__text" data-bind=(format!("system.{path}.label")) { (meter.and_then(|m| m.label.as_deref()).unwrap_or("—")) }
            }
        }
        div class="memory-details" data-bind=(format!("system.{path}.details")) { (meter.and_then(|m| m.details.as_deref()).unwrap_or("—")) }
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
