use maud::{html, Markup};
use xenia_kit::explain::{Dot, ExplainId, Pointer};
use xenia_kit::ux::{ButtonTone, LinkButton, Size};
use super::marker;

pub fn hermes_matrix_dot(url: Option<Option<&str>>) -> Dot {
    let dot = xenia_kit::explain_dot!(
        "Matrix Connection",
        "Connects Hermes to your household Matrix chat server.",
        Put,
        "Paste the access key for your Hermes account, or leave it blank to keep the saved one."
    );
    match url {
        Some(url) => dot.pointer(Pointer { id: ExplainId::new("hermes-matrix").expect("literal explain id"), page: "homesi/matrix.md", about: "connecting Hermes to Matrix", url }),
        None => dot,
    }
}

pub fn hermes_matrix_explain_fragment(url: Option<Option<&str>>) -> Markup {
    html! {
        (hermes_matrix_dot(url))
        @if let Some(Some(href)) = url {
            (LinkButton {
                href: href.into(),
                text: "Matrix guide".into(),
                tone: Some(ButtonTone::Secondary),
                size: Some(Size::Small),
                target: Some("_blank".into()),
                rel: Some("noopener noreferrer".into()),
                aria_label: Some("Open the Matrix guide in a new tab".into()),
                seats: vec![marker("data-hermes-matrix-guide-link")],
                ..LinkButton::default()
            })
        }
    }
}
