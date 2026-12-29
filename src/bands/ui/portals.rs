use xenia_kit::Render;
use crate::living::Portal;
use maud::{html, Markup};
use xenia_kit::ux::{ActionRow, Button, Dialog, DialogId, DialogSize, Form, Input};
use xenia_kit::composite::{Choice, ChoiceOption, CollapsibleBubble};
use xenia_kit::layout::{AdminGate, PortalCard, PortalDelete, PortalLink, PortalSeats, PortalState};
use xenia_kit::explain::{Dot, ExplainId, Pointer, Second};
use super::{modal_seats, data, marker, safe_url};

pub fn portal_kind_dot(url: Option<Option<&str>>) -> Dot {
    let dot = Dot::new("Kind", "What the tile opens and how the box controls it.", Second::Does("A link only opens a page; an app on this HomeSI starts and stops cleanly on its own; a script-started one runs once and needs a box reboot to reset."));
    match url {
        Some(url) => dot.pointer(Pointer { id: ExplainId::new("portal-kind").expect("literal explain id"), page: "admin/portals.md", about: "adding or removing a portal", url }),
        None => dot,
    }
}

pub(super) fn add_portal_dialog() -> Markup {
    let form = Form {
        method_post: true,
        seats: vec![marker("data-portal-add")],
        body: html! {
            div class="portal-form" data-dialog-form-fields {
                @for (name, label, dot, example) in [
                    ("name", "Name", xenia_kit::explain_dot!("Name", "The name on the tile.", Limit, "Two portals can't share a name."), "Jellyfin"),
                    ("description", "Description", xenia_kit::explain_dot!("Description", "One short line under the name.", Does, "It tells everyone in the house what the tile is for."), "Family movies and shows"),
                    ("localURL", "Address", xenia_kit::explain_dot!("Address", "Where the tile takes you, on your home network or anywhere on the web, like https://jellyfin.home.arpa.", Put, "A page on this HomeSI works too, like /manual/."), "https://jellyfin.home.arpa")
                ] {
                    div {
                        div class="ui-inline-explain-head" { label for=(format!("portal-{name}")) { (label) } (dot) }
                        (Input { id: Some(format!("portal-{name}")), name: Some(name.into()), maxlength: Some(2048),
                            placeholder: Some(example.into()), autofocus: name == "name", ..Input::default() })
                        @if name == "name" { p class="error-text" data-portal-name-error role="alert" hidden {} }
                    }
                }
                div {
                    div class="ui-inline-explain-head" { span class="ui-inline-explain-head__title" { "Kind" } span data-portal-kind-dot { (portal_kind_dot(None)) } }
                    (Choice { name: "type".into(), label: "Kind".into(), options: vec![
                        ChoiceOption { value: "link".into(), icon: "fa-link".into(), title: "Just a link".into(), line: "Opens a page. Nothing on this HomeSI to watch.".into(), checked: true, ..ChoiceOption::default() },
                        ChoiceOption { value: "systemd".into(), icon: "fa-cog".into(), title: "App on this HomeSI".into(), line: "Runs here all the time. Starts, stops, and restarts cleanly on its own.".into(), checked: false, ..ChoiceOption::default() },
                        ChoiceOption { value: "script".into(), icon: "fa-scroll".into(), title: "Script-started".into(), line: "One-shot setup script. State isn't reversible, so you restart the box to reset it.".into(), checked: false, ..ChoiceOption::default() },
                    ], seats: vec![], ..Default::default() })
                }
                (CollapsibleBubble { title: "More options".into(), line: "Programs and port".into(), open: false, seats: vec![marker("data-portal-more"), marker("data-portal-service-fields")], body: html! {
                    div {
                        div class="ui-inline-explain-head" { label for="portal-services" { "Programs that run it" } (xenia_kit::explain_dot!("Programs that run it", "The background programs behind this app, like jellyfin.", Put, "Separate several with commas.", Limit, "The box watches whether they're running.")) }
                        (Input { id: Some("portal-services".into()), name: Some("services".into()), placeholder: Some("jellyfin".into()), ..Input::default() })
                    }
                    div {
                        div class="ui-inline-explain-head" { label for="portal-port" { "Port" } (xenia_kit::explain_dot!("Port", "The number the app listens on, like 8096.", Put, "Use a number from 1 to 65535.")) }
                        (Input { id: Some("portal-port".into()), name: Some("port".into()), kind: Some("number".into()),
                            min: Some("1".into()), max: Some("65535".into()), placeholder: Some("8096".into()), ..Input::default() })
                    }
                }, ..Default::default() })
                p class="error-text" data-portal-add-error role="alert" hidden {}
            }
            (ActionRow::new(Button::dismiss("Cancel"), Button::new("Add Portal")))
        },
        ..Default::default()
    };
    Dialog::new(DialogId::new("add-portal").expect("static dialog id"),
        "Add Portal", DialogSize::Medium, form.render())
        .with_seats(modal_seats("data-add-portal-modal")).render()
}

pub(super) fn portals_gate() -> AdminGate { AdminGate { viewport: "portals".into() } }
pub(super) fn portal(value: Option<&Portal>) -> Markup {
    let name = value.map(|p| p.entry.name.as_str()).unwrap_or("");
    let delete = PortalDelete {
        gate: Some(portals_gate()), hidden: value.is_some_and(|p| p.entry.native), name: Some(name.into()),
        title: "Delete portal".into(), label: "Delete portal".into(),
        seats: vec![marker("data-portal-remove"), marker("data-portal-delete"),
            data("data-bind-hide", "native".into()), data("data-bind-attr", "data-slug:slug,data-portal-name:name".into()),
            data("data-slug", value.map(|p| p.slug.as_str()).unwrap_or("").into())],
    };
    let mut card = PortalCard {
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
    }.render();
    // The kit's article seats apply inside its grid-item wrapper, but the
    // projector keys the wrapper itself so its chrome moves with the card.
    if let Some(row) = value {
        let start = card.0.find('>').expect("portal card root tag");
        let slug = html! { (&row.slug) };
        card.0.insert_str(start, &format!(" data-bind-item=\"{}\"", slug.0));
    }
    card
}
