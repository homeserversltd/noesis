use crate::living::{Document, Row, Section, Tile};
use maud::{html, Markup, PreEscaped, DOCTYPE};
use pulldown_cmark::{html::push_html, CowStr, Event, Options, Parser, Tag, TagEnd};

type Manual<'a> = Option<(&'a str, Result<&'a str, &'a str>)>;

pub fn document(state: &Document, manual: Manual<'_>) -> Markup {
    html! {
        (DOCTYPE)
        html lang="en" {
            head {
                meta charset="utf-8";
                meta name="viewport" content="width=device-width, initial-scale=1";
                title { "HomeSI · noesis" }
                link rel="stylesheet" href="/static/app.css";
                script src="/static/app.js" defer {}
            }
            body {
                header class="topbar" {
                    a class="brand" href="/" { "HomeSI" }
                    nav aria-label="HomeSI" { a href="/#portals" { "Portals" } a href="/manual/" { "Manual" } a href="/#si" { "SI" } }
                    div class="alive" aria-live="polite" {
                        strong { "Hermes alive: " span data-bind="alive.value" data-bind-attr="title:alive.observed_at" { (state.alive.value.map(|v| v.to_string()).unwrap_or_else(|| "—".into())) } }
                        small data-bind="alive.signal" { (&state.alive.signal) }
                    }
                }
                main {
                    @if let Some((path, content)) = manual {
                        section class="panel manual" {
                            div class="section-heading" { h1 { "Manual" } a href="/manual/" { "Contents" } }
                            p class="muted" { (path) }
                            @match content {
                                Ok(text) => article class="prose" { (PreEscaped(markdown(text, path))) },
                                Err(signal) => p class="unavailable" { "Unavailable — " code { (signal) } },
                            }
                        }
                    } @else {
                        section id="portals" class="panel" {
                            div class="section-heading" { h1 { "Your portals" } span class="muted" { "This box, one place" } }
                            p class="unavailable" data-bind="portals.signal" { (&state.portals.signal) }
                            div class="tiles" data-bind-each="portals.rows" {
                                template { (tile(None)) }
                                @for item in &state.portals.rows { (tile(Some(item))) }
                            }
                            details class="add-portal" {
                                summary { "Add a portal" }
                                form data-portal-add {
                                    label { "Slug" input name="slug" required pattern="[a-z0-9][a-z0-9-]{0,63}" maxlength="64"; }
                                    label { "Title" input name="title" required maxlength="128"; }
                                    label { "Kind" select name="kind" { option value="link" { "Link" } option value="subsite" { "Subsite" } option value="hybrid" { "Hybrid" } } }
                                    label class="wide" { "URL" input name="url" required maxlength="2048" placeholder="https://… or /manual/"; }
                                    label { "Port (optional)" input name="port" type="number" min="1" max="65535"; }
                                    label { "Health URL (optional)" input name="health" maxlength="2048"; }
                                    button type="submit" { "Add portal" }
                                }
                            }
                            details class="authorization" {
                                summary { "PIN for portal changes, if required" }
                                label { "Household PIN" input name="pin" type="password" autocomplete="off" maxlength="512"; }
                                p class="muted" { "Sent only to Caduceus with your next change, then cleared. Nothing is stored here." }
                            }
                            p id="action-status" role="status" aria-live="polite" {}
                            noscript { p { "The current page is shown above. Live updates and portal changes need JavaScript." } }
                        }
                        section id="si" class="panel" {
                            h1 { "SI" }
                            p class="muted" { "The memory card, who burns what, and providers. Caduceus remains the only hand." }
                            div class="si-grid" {
                                (rows_panel("Memory card", "si.card", &state.si.card))
                                (rows_panel("Who burns what", "si.consumers", &state.si.consumers))
                                (rows_panel("Providers", "si.providers", &state.si.providers))
                            }
                            p class="muted" { "The current card door still has its pre-siman name. Missing siman doors are unavailable, not empty lists." }
                            form data-forge-token method="post" action="/thyrsus/forge-token" autocomplete="off" {
                                label { "Your HomeServer's Forgejo token"
                                    input name="token" type="password" autocomplete="off" required;
                                }
                                button type="submit" { "Save" }
                                p data-bind="forge.summary" role="status" aria-live="polite" { (&state.forge.summary) }
                                p data-forge-feedback role="status" aria-live="polite" {}
                            }
                            noscript { p { "Saving a Forgejo token needs JavaScript." } }
                        }
                    }
                }
                footer { "noesis · " span id="connection-status" role="status" { "Connecting…" } }
            }
        }
    }
}

fn tile(value: Option<&Tile>) -> Markup {
    html! {
        article class="tile" {
            a data-bind-url="url" href=(safe_url(value.map(|t| t.url.as_str()).unwrap_or("#"))) {
                strong data-bind="title" { (value.map(|t| t.title.as_str()).unwrap_or("")) }
                span class="muted" data-bind="kind" { (value.map(|t| t.kind.as_str()).unwrap_or("")) }
            }
            button type="button" class="remove" data-portal-remove data-bind-attr="data-slug:slug" data-slug=(value.map(|t| t.slug.as_str()).unwrap_or("")) aria-label="Remove this portal" { "Remove" }
        }
    }
}
fn rows_panel(title: &str, path: &str, section: &Section<Row>) -> Markup {
    html! {
        section class="si-card" {
            h2 { (title) }
            p data-bind=(format!("{path}.summary")) { (&section.summary) }
            p class="unavailable" data-bind=(format!("{path}.signal")) { (&section.signal) }
            dl data-bind-each=(format!("{path}.rows")) {
                template { (row(None)) }
                @for item in &section.rows { (row(Some(item))) }
            }
        }
    }
}
fn row(value: Option<&Row>) -> Markup {
    html! {
        div class="row" {
            dt data-bind="name" { (value.map(|r| r.name.as_str()).unwrap_or("")) }
            dd { strong data-bind="value" { (value.map(|r| r.value.as_str()).unwrap_or("")) }
                small data-bind="detail" { (value.map(|r| r.detail.as_str()).unwrap_or("")) } }
        }
    }
}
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
