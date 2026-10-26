use crate::{caduceus::{self, Client, Seat}, living::Machine};
use axum::{body::Bytes, extract::{Path, State}, http::{header, HeaderMap, Method, StatusCode}, response::{IntoResponse, Response}, Json};
use maud::{html, Markup};
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Arc;
use xenia_kit::ux::Button;

#[derive(Clone, Serialize, PartialEq)]
pub struct Name { pub name: String }
#[derive(Clone, Serialize, PartialEq)]
pub struct Notification {
    pub id: String,
    pub title: String,
    pub hostname: String,
    pub names: String,
    pub name_fields: Vec<Name>,
    pub status: String,
    pub actionable: bool,
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Notifications {
    pub count: usize,
    pub empty: bool,
    pub label: String,
    pub rows: Vec<Notification>,
}
impl Default for Notifications {
    fn default() -> Self { Self { count: 0, empty: true, label: "Notifications".into(), rows: Vec::new() } }
}

pub async fn read(client: &Client, seat: &Result<Seat, String>) -> Notifications {
    let result = async {
        let value = client.get(caduceus::NOTIFICATIONS).await?;
        seat.as_ref().map_err(Clone::clone)?.accepts(&value)?;
        // A projection, not a second schema seat or a saved response body.
        // Missing optional fields take the primitive path; unknown kinds remain readable.
        let rows: Vec<_> = value.get("notifications").and_then(Value::as_array).into_iter().flatten()
            .filter(|row| row.is_object()).map(|row| {
                let text = |key| row.get(key).and_then(Value::as_str).unwrap_or("").to_owned();
                let id = text("id");
                let kind = text("kind");
                let state = text("state");
                let name_fields: Vec<_> = row.get("names").and_then(Value::as_array).into_iter().flatten()
                    .filter_map(Value::as_str).map(|name| Name { name: name.to_owned() }).collect();
                let names = name_fields.iter().map(|field| field.name.as_str()).collect::<Vec<_>>().join(", ");
                let status = match state.as_str() {
                    "pending" => "Waiting for the owner", "accepted" => "Accepted", "dismissed" => "Dismissed", _ => "Notification",
                }.to_owned();
                let actionable = kind == "house-link-up" && state == "pending" && !id.is_empty();
                let title = row.get("title").and_then(Value::as_str).unwrap_or("Household notification").to_owned();
                let hostname = row.pointer("/from/hostname").and_then(Value::as_str).unwrap_or("").to_owned();
                Notification { id, title, hostname, names, name_fields, status, actionable }
            }).collect();
        let count = rows.len();
        Ok::<_, String>(Notifications { count, empty: rows.is_empty(), label: if count == 0 { "Notifications".into() } else { format!("Notifications: {count}") }, rows })
    }.await;
    // An absent door is the quiet appliance state, never a printed signal.
    result.unwrap_or_default()
}

pub fn modal(state: &Notifications) -> Markup {
    html! { div class="modal-backdrop" data-notifications-modal-backdrop aria-hidden="true" {
        section class="modal" role="dialog" aria-modal="true" aria-labelledby="notifications-modal-title" {
            h2 id="notifications-modal-title" { "Notifications" }
            div class="modal-body modal-content" {
                div data-notifications-list data-bind-each="notifications.rows" {
                    template { (notification(None)) }
                    p data-bind-keep data-bind-show="notifications.empty" hidden[!state.empty] { "No notifications." }
                    @for row in &state.rows { (notification(Some(row))) }
                }
                details data-admin-only { summary { "PIN, if required" }
                    label { "Household PIN" input class="ui-input" name="pin" type="password" autocomplete="off"; }
                }
            }
            div class="modal-actions" { button type="button" class="secondary" data-notifications-modal-close { "Close" } }
        }
    } }
}
fn notification(value: Option<&Notification>) -> Markup {
    html! { article class="modal-section" data-notification data-id=(value.map(|v| v.id.as_str()).unwrap_or("")) data-bind-attr="data-id:id" {
        h3 data-bind="title" { (value.map(|v| v.title.as_str()).unwrap_or("")) }
        p data-bind="hostname" { (value.map(|v| v.hostname.as_str()).unwrap_or("")) }
        p data-bind="names" { (value.map(|v| v.names.as_str()).unwrap_or("")) }
        p data-bind="status" { (value.map(|v| v.status.as_str()).unwrap_or("")) }
        div data-bind-show="actionable" hidden[!value.is_some_and(|v| v.actionable)] {
            p data-notification-guest { "The owner can accept this in Admin Mode" }
            form data-admin-only data-notification-accept {
                p { "The first name is the portal; the rest are aliases." }
                div data-bind-each="name_fields" {
                    template { (name_field(None)) }
                    @if let Some(value) = value { @for field in &value.name_fields { (name_field(Some(field))) } }
                }
                div class="modal-actions" {
                    (Button::new("Accept"))
                    button type="button" class="secondary" data-notification-dismiss { "Dismiss" }
                }
            }
        }
        p data-notification-feedback role="status" aria-live="polite" {}
    } }
}
fn name_field(value: Option<&Name>) -> Markup {
    html! { label { "Name" input class="ui-input" name="names" value=(value.map(|v| v.name.as_str()).unwrap_or("")) data-bind-attr="value:name" autocomplete="off" required; } }
}

fn refusal(status: StatusCode, signal: &str) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":signal}))).into_response()
}
pub async fn accept(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    action(machine, id, "accept", headers, body).await
}
pub async fn dismiss(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    action(machine, id, "dismiss", headers, body).await
}
async fn action(machine: Arc<Machine>, id: String, action: &str, headers: HeaderMap, body: Bytes) -> Response {
    // This is explicit face intent, not a credential. Caduceus alone admits
    // the administrative act using its existing attendance/PIN mechanism.
    if !crate::routes::mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return refusal(StatusCode::FORBIDDEN, "link-up-admin-required");
    }
    if id.is_empty() || id.len() > 256 || matches!(id.as_str(), "." | "..") {
        return refusal(StatusCode::BAD_REQUEST, "link-up-request-unavailable");
    }
    if !serde_json::from_slice::<Value>(&body).is_ok_and(|value| value.is_object()) {
        return refusal(StatusCode::BAD_REQUEST, "link-up-request-invalid");
    }
    let mut url = reqwest::Url::parse("http://noesis.invalid/api/v1/notifications/").expect("static notification route");
    url.path_segments_mut().expect("hierarchical notification route").pop_if_empty().push(&id).push(action);
    let started = std::time::Instant::now();
    let result = machine.client.request(Method::POST, url.path(), Some(body.to_vec()), &headers).await;
    match result {
        Ok(reply) => {
            let accepted = reply.json().is_ok_and(|value| value.get("ok").and_then(Value::as_bool) == Some(true));
            // One bounded deed, no request/reply body, name, id or diagnostic.
            eprintln!("noesis who=owner verb={} target=notifications outcome={} accepted={} duration_ms={} signal={}", action, reply.status.as_u16(), accepted, started.elapsed().as_millis(), if accepted { "none" } else { "notification-refused" });
            machine.refresh_notifications();
            // Preserve the caller-owned receipt and all additive fields on its round trip.
            (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
        }
        Err(_) => {
            eprintln!("noesis who=owner verb={} target=notifications outcome=unavailable duration_ms={} signal=notification-unavailable", action, started.elapsed().as_millis());
            refusal(StatusCode::SERVICE_UNAVAILABLE, "link-up-unavailable")
        }
    }
}
