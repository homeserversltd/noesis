use crate::{caduceus::{self, Client}, living::Machine};
use axum::{body::Bytes, extract::{Path, State}, http::{header, HeaderMap, Method, StatusCode}, response::{IntoResponse, Response}, Json};
use maud::{html, Markup};
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Arc;
use xenia_kit::{composite::{DangerCallout, DangerCalloutSeats, NotificationTile, NotificationTileSeats, NoticeTone}, fragment::DataSeat, ux::{Button, ButtonTone, Checkbox, Dialog, DialogId, DialogSeats, DialogSize, Size}, Render};

#[derive(Clone, Serialize, PartialEq)]
pub struct Name { pub name: String }
#[derive(Clone, Serialize, PartialEq)]
pub struct Notification {
    pub id: String,
    pub title: String,
    pub names: String,
    pub name_fields: Vec<Name>,
    pub tag: String,
    pub tone: String,
    pub word: String,
    pub body: String,
    pub hidden: bool,
    pub act_verb: String,
    pub act_label: String,
    pub act_pin: String,
    #[serde(skip_serializing)] pub act_target: String,
    #[serde(skip_serializing)] pub homeserver_mac: String,
    #[serde(skip_serializing)] pub main_size_bytes: u64,
    pub has_mark: bool,
    pub has_body: bool,
    pub has_act: bool,
    pub has_names: bool,
    pub hide_name: String,
    pub unhide_name: String,
    pub act_name: String,
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Notifications {
    pub count: usize,
    pub empty: bool,
    pub label: String,
    pub rows: Vec<Notification>,
    pub hidden_rows: Vec<Notification>,
    pub hidden_empty: bool,
    pub hidden_label: String,
}
impl Default for Notifications {
    fn default() -> Self { Self { count: 0, empty: true, label: "Notifications".into(), rows: Vec::new(), hidden_rows: Vec::new(), hidden_empty: true, hidden_label: "Hidden (0)".into() } }
}

fn lower_mac(mac: &str) -> bool {
    let bytes = mac.as_bytes();
    bytes.len() == 17 && bytes.iter().enumerate().all(|(i, b)| {
        if i % 3 == 2 { *b == b':' } else { b.is_ascii_digit() || (b'a'..=b'f').contains(b) }
    })
}

async fn own_mac(client: &Client) -> Option<String> {
    let reply = client.request(Method::GET, caduceus::RUYI_SEAT, None, &HeaderMap::new()).await.ok()?;
    if reply.status != StatusCode::OK { return None; }
    let value = reply.json().ok()?;
    if value.get("ok").and_then(Value::as_bool) != Some(true) || value.get("service").and_then(Value::as_str) != Some("caduceus") { return None; }
    value.pointer("/seat/mac").and_then(Value::as_str).filter(|mac| lower_mac(mac)).map(str::to_owned)
}

pub async fn read(client: &Client) -> Notifications {
    let result = async {
        let value = client.post_read(caduceus::NOTIFICATIONS, Some(json!({}))).await?;
        if !caduceus::reply_schema_matches(&value, caduceus::NOTIFICATIONS) {
            return Err("caduceus-schema-foreign:caduceus.notifications.v1".to_owned());
        }
        let has_pair = value.get("notifications").and_then(Value::as_array).into_iter().flatten().any(|row| row.pointer("/act/verb").and_then(Value::as_str) == Some("pair-yes"));
        let own = if has_pair { own_mac(client).await } else { None };
        // A projection, not a second schema seat or a saved response body.
        let projected = value.get("notifications").and_then(Value::as_array).into_iter().flatten()
            .filter(|row| row.is_object()).map(|row| {
                let text = |key| row.get(key).and_then(Value::as_str).unwrap_or("").to_owned();
                let id = text("id");
                let house_link_up = row.get("kind").and_then(Value::as_str) == Some("house-link-up");
                let title = row.get("title").and_then(Value::as_str).unwrap_or("Household notification").to_owned();
                let name_fields: Vec<_> = row.get("names").and_then(Value::as_array).into_iter().flatten()
                    .filter_map(Value::as_str).map(|name| Name { name: name.to_owned() }).collect();
                let names = name_fields.iter().map(|field| field.name.as_str()).collect::<Vec<_>>().join(", ");
                let tag = row.pointer("/from/hostname").and_then(Value::as_str)
                    .or_else(|| row.pointer("/from/body").and_then(Value::as_str)).unwrap_or("").to_owned();
                let tone = NoticeTone::from_color(&text("color"));
                let (body, name_fields) = if house_link_up {
                    let body = if names.is_empty() { "Accept on your HomeServer.".into() }
                        else { format!("{names} — accept on your HomeServer.") };
                    (body, Vec::new())
                } else {
                    (row.get("body").and_then(Value::as_str).unwrap_or(&names).to_owned(), name_fields)
                };
                let hidden = row.get("hidden").and_then(Value::as_bool).unwrap_or(false);
                let declared = row.get("act").filter(|act| {
                    if house_link_up { return false; }
                    let target = act.pointer("/target/mac").and_then(Value::as_str).unwrap_or("");
                    let from = row.pointer("/from/mac").and_then(Value::as_str).unwrap_or("");
                    let label = act.get("label").and_then(Value::as_str).is_some_and(|label| !label.is_empty());
                    label && match act.get("verb").and_then(Value::as_str) {
                        Some("update-now") => !target.is_empty() && target.eq_ignore_ascii_case(from),
                        Some("pair-yes") => own.as_deref() == Some(target) &&
                            act.pointer("/fields/homeserver_mac").and_then(Value::as_str).is_some_and(lower_mac) &&
                            act.pointer("/fields/main_size_bytes").and_then(Value::as_u64).is_some_and(|size| size >= 1),
                        _ => false,
                    }
                });
                let act = declared.or_else(|| (!house_link_up && row.pointer("/act/verb").and_then(Value::as_str) != Some("pair-yes")).then(|| row.get("actions").and_then(Value::as_array).into_iter().flatten().find(|action| {
                    action.get("verb").and_then(Value::as_str) == Some("accept") &&
                    action.get("label").and_then(Value::as_str).is_some_and(|label| !label.is_empty())
                })).flatten());
                let act_verb = act.and_then(|action| action.get("verb")).and_then(Value::as_str).unwrap_or("").to_owned();
                let act_label = act.and_then(|action| action.get("label")).and_then(Value::as_str).unwrap_or("").to_owned();
                let act_target = declared.and_then(|action| action.pointer("/target/mac")).and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
                let homeserver_mac = declared.and_then(|action| action.pointer("/fields/homeserver_mac")).and_then(Value::as_str).unwrap_or("").to_owned();
                let main_size_bytes = declared.and_then(|action| action.pointer("/fields/main_size_bytes")).and_then(Value::as_u64).unwrap_or(0);
                let act_pin = if act_verb == "update-now" { act.and_then(|action| action.get("pin_required")).and_then(Value::as_bool).map(|pin| pin.to_string()).unwrap_or_default() } else { String::new() };
                let hide_name = NotificationTile::button_name("Hide", &title, &tag).unwrap_or_default();
                let unhide_name = NotificationTile::button_name("Unhide", &title, &tag).unwrap_or_default();
                let act_name = NotificationTile::button_name(&act_label, &title, &tag).unwrap_or_default();
                Notification { id, title, has_names: !name_fields.is_empty(), names, name_fields, tag,
                    tone: tone.as_str().into(), word: tone.word().unwrap_or("").into(),
                    has_mark: tone != NoticeTone::None, has_body: !body.is_empty(), body, hidden,
                    has_act: !act_verb.is_empty() && !act_label.is_empty() && (act_verb != "update-now" || !act_pin.is_empty()), act_verb, act_label, act_pin, act_target, homeserver_mac, main_size_bytes, hide_name, unhide_name, act_name }
            });
        let (hidden_rows, rows): (Vec<_>, Vec<_>) = projected.partition(|row| row.hidden);
        let count = rows.len();
        let hidden_count = hidden_rows.len();
        Ok::<_, String>(Notifications { count, empty: rows.is_empty(), label: if count == 0 { "Notifications".into() } else { format!("Notifications: {count}") }, rows,
            hidden_empty: hidden_rows.is_empty(), hidden_label: format!("Hidden ({hidden_count})"), hidden_rows })
    }.await;
    // An absent door is the quiet appliance state, never a printed signal.
    result.unwrap_or_default()
}

pub fn modal(state: &Notifications) -> Markup {
    let button = |text: &str| Button { button_type: true, tone: Some(ButtonTone::Secondary), size: Some(Size::Small), ..Button::new(text) };
    let marker = |name: &str| DataSeat::new(name, None).expect("static notification seat");
    let dialog = Dialog::new(DialogId::new("notifications-modal").expect("static dialog id"),
        "Notifications", DialogSize::Small, html! {
        p class="notifications-result" data-notification-result role="status" hidden {}
        div class="ui-notification-tiles" data-notifications-view="main" {
            div class="ui-notification-tiles__list" data-notifications-list data-bind-each="notifications.rows" data-bind-key="id" {
                template { (notification(None, false)) }
                p data-bind-keep data-bind-show="notifications.empty" hidden[!state.empty] { "No notifications." }
                @for row in &state.rows { (notification(Some(row), false)) }
            }
            div data-notifications-hidden-open data-bind-hide="notifications.hidden_empty" hidden[state.hidden_empty] data-admin-only { (button(&state.hidden_label)) }
            span hidden data-notifications-hidden-label data-bind="notifications.hidden_label" { (&state.hidden_label) }
        }
        div class="ui-notification-tiles" data-notifications-view="hidden" hidden {
            div data-notifications-back data-admin-only { (button("Back")) }
            div class="ui-notification-tiles__list" data-notifications-hidden-list data-bind-each="notifications.hidden_rows" data-bind-key="id" {
                template { (notification(None, true)) }
                p data-bind-keep data-bind-show="notifications.hidden_empty" hidden[!state.hidden_empty] { "Nothing is hidden." }
                @for row in &state.hidden_rows { (notification(Some(row), true)) }
            }
        }
        div class="ui-notification-tiles" data-notifications-view="update" hidden {
            div data-notifications-back-update data-admin-only { (button("Back")) }
            div class="ui-notification-tiles__list" { (update_tile()) }
        }
    }).with_seats(DialogSeats {
        dialog: vec![marker("data-notifications-modal-backdrop")],
        close: vec![marker("data-noesis-dialog-close")],
        ..Default::default()
    });
    dialog.render()
}
fn update_tile() -> Markup {
    let marker = |name: &str| DataSeat::new(name, None).expect("static notification seat");
    let seats = NotificationTileSeats {
        tile: vec![marker("data-notification-update-tile")],
        tag: vec![marker("data-notification-update-tag")],
        title: vec![marker("data-notification-update-title")],
        body: vec![marker("data-notification-update-body")],
        act: vec![marker("data-notification-pin-confirm"), marker("data-admin-only")],
        hide: vec![marker("data-initial-hidden")],
        feedback: vec![marker("data-notification-feedback")],
        ..Default::default()
    };
    let fields = html! {
        (DangerCallout { title: "ALL DATA WILL BE PERMANENTLY LOST".into(),
            body: "Formatting erases EVERYTHING on this drive and cannot be undone. Back up anything you want to keep before continuing.".into(),
            meta: vec![html! { p data-notification-pair-drive {} }, html! { p data-notification-pair-state {} }],
            hidden: true, seats: DangerCalloutSeats { root: vec![marker("data-notification-pair-danger")], ..Default::default() } })
        div data-notification-pair-ack-wrap hidden {
            (Checkbox { label: "I understand everything on this drive will be permanently erased.".into(),
                name: Some("confirm-erase".into()), seats: vec![marker("data-notification-pair-ack")], ..Checkbox::default() })
        }
        form data-notification-pin data-admin-only method="post" {
            label class="ui-input-label" {
                span data-notification-pin-label {}
                input class="ui-input" name="pin" type="password" autocomplete="off";
            }
            button type="submit" hidden {}
        }
    };
    NotificationTile { tag: String::new(), tone: NoticeTone::Blue, title: String::new(),
        body: Some(String::new()), fields: Some(fields), act: Some("Update now".into()), hidden: false, seats }.render()
}
fn notification(value: Option<&Notification>, hidden: bool) -> Markup {
    let marker = |name: &str| DataSeat::new(name, None).unwrap_or_else(|error| panic!("notification seat {name}: {error}"));
    let data = |name: &str, value: &str| DataSeat::new(name, Some(value.into())).unwrap_or_else(|error| panic!("notification seat {name}: {error}"));
    let mut seats = NotificationTileSeats {
        tile: vec![marker("data-notification"), data("data-bind-attr", "data-id:id,data-tone:tone,data-pin:act_pin")],
        tag: vec![data("data-bind", "tag")],
        mark: vec![data("data-bind-show", "has_mark")],
        word: vec![data("data-bind", "word")],
        title: vec![data("data-bind", "title")],
        body: vec![data("data-bind", "body"), data("data-bind-show", "has_body")],
        fields: vec![data("data-bind-show", "has_names"), marker("data-admin-only")],
        foot: vec![marker("data-notification-foot"), marker("data-admin-only")],
        act: vec![marker("data-notification-act"), data("data-bind", "act_label"), data("data-bind-attr", "data-verb:act_verb,aria-label:act_name"), data("data-bind-show", "has_act"), marker("data-admin-only")],
        hide: vec![marker("data-notification-hide"), data("data-bind-attr", if hidden { "aria-label:unhide_name" } else { "aria-label:hide_name" }), marker("data-admin-only")],
        feedback: vec![marker("data-notification-feedback")],
    };
    if let Some(row) = value {
        seats.tile.push(data("data-bind-item", &row.id));
        seats.tile.push(data("data-id", &row.id));
        seats.tile.push(data("data-pin", &row.act_pin));
        seats.act.push(data("data-verb", &row.act_verb));
        if !row.has_mark { seats.mark.push(marker("data-initial-hidden")); }
        if !row.has_body { seats.body.push(marker("data-initial-hidden")); }
        if !row.has_names { seats.fields.push(marker("data-initial-hidden")); }
        if !row.has_act { seats.act.push(marker("data-initial-hidden")); }
    }
    let fields = html! {
        form data-admin-only data-notification-accept data-bind-show="has_names" hidden[value.is_some_and(|row| !row.has_names)] {
            p class="ui-notification-tile__hint" { "The first name is the portal; the rest are aliases." }
            div data-bind-each="name_fields" {
                template { (name_field(None)) }
                @if let Some(row) = value { @for field in &row.name_fields { (name_field(Some(field))) } }
            }
        }
    };
    let mut tile = NotificationTile {
        tag: value.map(|row| row.tag.clone()).unwrap_or_default(),
        tone: value.map(|row| NoticeTone::from_color(&row.tone)).unwrap_or(NoticeTone::Blue),
        title: value.map(|row| row.title.clone()).unwrap_or_default(),
        body: Some(value.map(|row| row.body.clone()).unwrap_or_default()), fields: Some(fields),
        act: value.filter(|row| row.has_act).map(|row| row.act_label.clone()), hidden, seats,
    }.render();
    if value.is_some_and(|row| !row.has_mark) {
        // The kit omits the dot for an unmarked tone. Keep the hidden frame
        // zero mark structurally identical to the mold for later tone changes.
        let word = "<span class=\"ui-notification-tile__word\"";
        let at = tile.0.find(word).expect("bound notification mark word");
        tile.0.insert_str(at, "<span class=\"ui-notification-tile__dot\" aria-hidden=\"true\"></span>");
    }
    tile
}
fn name_field(value: Option<&Name>) -> Markup {
    html! { label class="ui-input-label" { "Name" input class="ui-input" name="names" value=(value.map(|v| v.name.as_str()).unwrap_or("")) data-bind-attr="value:name" autocomplete="off" required; } }
}

fn refusal(status: StatusCode, signal: &str) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":false,"signal":signal}))).into_response()
}
fn update_answer(status: StatusCode, ok: bool, signal: &str, state: &str, line: &str) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"ok":ok,"signal":signal,"state":state,"line":line}))).into_response()
}
pub async fn pair_yes(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    let started = std::time::Instant::now();
    let response = async {
        if !crate::routes::mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
            return refusal(StatusCode::FORBIDDEN, "link-up-admin-required");
        }
        let input: Value = match serde_json::from_slice(&body) {
            Ok(Value::Object(map)) if map.keys().all(|key| key == "flash" || key == "device")
                && map.get("flash").is_none_or(|v| v == &Value::Bool(true))
                && map.get("device").is_none_or(|v| v.as_str().is_some_and(|device| {
                    device.strip_prefix("/dev/").is_some_and(|name| !name.is_empty() && name.len() <= 128
                        && name != "." && name != ".."
                        && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')))
                })) => Value::Object(map),
            _ => return refusal(StatusCode::BAD_REQUEST, "pair-yes-request-invalid"),
        };
        let snapshot = machine.snapshot();
        let Some(row) = snapshot.notifications.rows.iter().chain(&snapshot.notifications.hidden_rows)
            .find(|row| row.id == id && row.act_verb == "pair-yes" && row.has_act) else {
            return refusal(StatusCode::NOT_FOUND, "notification-absent");
        };
        let mut request = json!({"homeserver_mac": row.homeserver_mac, "main_size_bytes": row.main_size_bytes});
        if input.get("flash") == Some(&Value::Bool(true)) { request["flash"] = Value::Bool(true); }
        if let Some(device) = input.get("device") { request["device"] = device.clone(); }
        let payload = serde_json::to_vec(&request).expect("JSON pairing request");
        match machine.client.request(Method::POST, caduceus::PAIR_YES, Some(payload), &headers).await {
            Ok(reply) => {
                machine.refresh_notifications();
                (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
            }
            Err(_) => refusal(StatusCode::SERVICE_UNAVAILABLE, "notification-unavailable"),
        }
    }.await;
    eprintln!("noesis who=owner verb=pair-yes target=notifications outcome={} duration_ms={}", response.status().as_u16(), started.elapsed().as_millis());
    response
}

pub async fn verify(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    let answer = |status, verified| (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"verified": verified}))).into_response();
    if !crate::routes::mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return answer(StatusCode::FORBIDDEN, false);
    }
    let mut input: Value = match serde_json::from_slice(&body) {
        Ok(Value::Object(map)) if map.len() == 1 && map.get("pin").and_then(Value::as_str).is_some_and(|pin| pin.len() <= 512) => Value::Object(map),
        _ => return answer(StatusCode::BAD_REQUEST, false),
    };
    drop(body);
    let pin = input.as_object_mut().and_then(|map| map.remove("pin")).unwrap();
    drop(input);
    let payload = caduceus::Secret(serde_json::to_vec(&json!({"pin": pin})).expect("JSON PIN request"));
    match machine.client.post_secret(caduceus::EXOUSIA_VERIFY, payload, &headers).await {
        Ok(reply) => {
            let verified = reply.status.is_success() && reply.json().ok().and_then(|value| value.get("verified").and_then(Value::as_bool)) == Some(true);
            let status = if reply.status.is_success() && serde_json::from_slice::<Value>(&reply.bytes).ok().and_then(|v| v.get("verified").and_then(Value::as_bool)).is_none() { StatusCode::BAD_GATEWAY } else { reply.status };
            answer(status, verified)
        }
        Err(_) => answer(StatusCode::SERVICE_UNAVAILABLE, false),
    }
}
pub async fn update_now(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    if !crate::routes::mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return update_answer(StatusCode::FORBIDDEN, false, "update-now-admin-required", "", "Enter Admin Mode to manage this request");
    }
    #[derive(serde::Deserialize)]
    struct Input {
        #[serde(default, deserialize_with = "caduceus::Secret::present_string")]
        pin: Option<caduceus::Secret>,
    }
    let invalid = || update_answer(StatusCode::BAD_REQUEST, false, "update-now-request-invalid", "", "This request could not be completed. Please try again.");
    let input = caduceus::Secret::from_json_object::<Input>(&body);
    drop(body);
    let Some(input) = input else { return invalid(); };
    let pin = input.pin.as_ref().map(caduceus::Secret::as_str).filter(|pin| !pin.is_empty());
    if id.len() > 256 || id.chars().any(char::is_control) || pin.is_some_and(|pin| pin.len() > 512) {
        return invalid();
    }
    let started = std::time::Instant::now();
    let (status, ok, signal, state, line, outcome) = async {
        let snapshot = machine.snapshot();
        let Some(row) = snapshot.notifications.rows.iter().chain(&snapshot.notifications.hidden_rows)
            .find(|row| row.id == id && row.act_verb == "update-now" && row.has_act) else {
            return (StatusCode::NOT_FOUND, false, "notification-absent".to_owned(), String::new(), "That notification is already gone".to_owned(), "404".to_owned());
        };
        #[derive(Serialize)]
        struct RoadRequest<'a> {
            target: &'a str,
            #[serde(skip_serializing_if = "Option::is_none")]
            flags: Option<Flags<'a>>,
        }
        #[derive(Serialize)]
        struct Flags<'a> { exousia: Exousia<'a> }
        #[derive(Serialize)]
        struct Exousia<'a> { pin: &'a str }
        let target = row.act_target.as_str();
        let request = RoadRequest { target, flags: pin.map(|pin| Flags { exousia: Exousia { pin } }) };
        let payload = caduceus::Secret::json(&request, 6 * (target.len() + pin.map_or(0, str::len)) + 64);
        let reply = match machine.client.post_secret(caduceus::RUYI_ROAD, payload, &headers).await {
            Ok(reply) => reply,
            Err(_) => return (StatusCode::SERVICE_UNAVAILABLE, false, "update-now-unavailable".to_owned(), String::new(), "This could not be reached. Please try again.".to_owned(), "unavailable".to_owned()),
        };
        let value: Value = serde_json::from_slice(&reply.bytes).unwrap_or(Value::Null);
        let Some(line) = value.get("line").and_then(Value::as_str) else {
            if reply.status == StatusCode::FORBIDDEN || reply.status == StatusCode::UNAUTHORIZED {
                return (StatusCode::FORBIDDEN, false, "update-now-admin-required".to_owned(), String::new(), "Enter Admin Mode to manage this request".to_owned(), reply.status.as_u16().to_string());
            }
            return (StatusCode::SERVICE_UNAVAILABLE, false, "update-now-unavailable".to_owned(), String::new(), "This could not be reached. Please try again.".to_owned(), reply.status.as_u16().to_string());
        };
        let safe = |text: &&str| pin.is_none_or(|pin| !text.contains(pin));
        let signal = value.get("signal").and_then(Value::as_str).filter(safe).unwrap_or("none");
        let state = value.pointer("/update/state").and_then(Value::as_str).filter(safe).unwrap_or("");
        let line = Some(line).filter(safe).unwrap_or("The update response could not be displayed.");
        let ok = value.get("success").and_then(Value::as_bool) == Some(true);
        machine.refresh_notifications();
        (StatusCode::OK, ok, signal.to_owned(), state.to_owned(), line.to_owned(), reply.status.as_u16().to_string())
    }.await;
    eprintln!("noesis who=owner verb=update-now target=notifications outcome={} accepted={} duration_ms={} signal={}", outcome, ok, started.elapsed().as_millis(), signal);
    update_answer(status, ok, &signal, &state, &line)
}
pub async fn accept(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap, body: Bytes) -> Response {
    action(machine, id, headers, body).await
}
pub async fn hide(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap) -> Response {
    visibility(machine, id, "hide", headers).await
}
pub async fn unhide(State(machine): State<Arc<Machine>>, Path(id): Path<String>, headers: HeaderMap) -> Response {
    visibility(machine, id, "unhide", headers).await
}
pub(crate) fn visibility_refusal(headers: &HeaderMap) -> Option<Response> {
    if !crate::routes::mutation_allowed(headers) {
        return Some(refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"));
    }
    if headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return Some(refusal(StatusCode::FORBIDDEN, "notification-visibility-admin-required"));
    }
    None
}
async fn visibility(machine: Arc<Machine>, id: String, action: &str, headers: HeaderMap) -> Response {
    if let Some(response) = visibility_refusal(&headers) { return response; }
    if id.is_empty() || id.len() > 256 || matches!(id.as_str(), "." | "..") || id.bytes().any(|byte| byte < 0x20 || byte == 0x7f) { return refusal(StatusCode::BAD_REQUEST, "notification-id-invalid"); }
    let path = match action {
        "hide" => caduceus::NOTIFICATION_HIDE,
        "unhide" => caduceus::NOTIFICATION_UNHIDE,
        _ => unreachable!("notification visibility action"),
    };
    let payload = serde_json::to_vec(&json!({"id": id})).expect("JSON notification request");
    let started = std::time::Instant::now();
    match machine.client.request(Method::POST, path, Some(payload), &headers).await {
        Ok(reply) => {
            let accepted = reply.json().is_ok_and(|value| value.get("ok").and_then(Value::as_bool) == Some(true));
            crate::faults::observe_service(if action == "hide" { "notice-hide" } else { "notice-unhide" }, reply.status, accepted);
            eprintln!("noesis who=owner verb={} target=notifications outcome={} accepted={} duration_ms={} signal={}", action, reply.status.as_u16(), accepted, started.elapsed().as_millis(), if accepted { "none" } else { "notification-refused" });
            machine.refresh_notifications();
            (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
        }
        Err(_) => {
            eprintln!("noesis who=owner verb={} target=notifications outcome=unavailable duration_ms={} signal=notification-unavailable", action, started.elapsed().as_millis());
            refusal(StatusCode::SERVICE_UNAVAILABLE, "notification-unavailable")
        }
    }
}
async fn action(machine: Arc<Machine>, id: String, headers: HeaderMap, body: Bytes) -> Response {
    // This is explicit face intent, not a credential. Caduceus alone admits
    // the administrative act using its existing attendance/PIN mechanism.
    if !crate::routes::mutation_allowed(&headers) || headers.get("x-noesis-admin-mode").is_none_or(|value| value != "1") {
        return refusal(StatusCode::FORBIDDEN, "link-up-admin-required");
    }
    if id.is_empty() || id.len() > 256 || matches!(id.as_str(), "." | "..") {
        return refusal(StatusCode::BAD_REQUEST, "link-up-request-unavailable");
    }
    let mut input: Value = match serde_json::from_slice(&body) {
        Ok(value) if Value::is_object(&value) => value,
        _ => return refusal(StatusCode::BAD_REQUEST, "link-up-request-invalid"),
    };
    input.as_object_mut().expect("validated object").insert("id".into(), Value::String(id));
    let path = caduceus::NOTIFICATION_ACCEPT;
    let payload = serde_json::to_vec(&input).expect("JSON notification request");
    let started = std::time::Instant::now();
    let result = machine.client.request(Method::POST, path, Some(payload), &headers).await;
    match result {
        Ok(reply) => {
            let accepted = reply.json().is_ok_and(|value| value.get("ok").and_then(Value::as_bool) == Some(true));
            // One bounded deed, no request/reply body, name, id or diagnostic.
            eprintln!("noesis who=owner verb=accept target=notifications outcome={} accepted={} duration_ms={} signal={}", reply.status.as_u16(), accepted, started.elapsed().as_millis(), if accepted { "none" } else { "notification-refused" });
            machine.refresh_notifications();
            // Preserve the caller-owned receipt and all additive fields on its round trip.
            (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
        }
        Err(_) => {
            eprintln!("noesis who=owner verb=accept target=notifications outcome=unavailable duration_ms={} signal=notification-unavailable", started.elapsed().as_millis());
            refusal(StatusCode::SERVICE_UNAVAILABLE, "link-up-unavailable")
        }
    }
}
