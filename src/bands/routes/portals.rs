use xenia_kit::Render;
use crate::{caduceus, ui, living::Machine};
use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
};
use std::sync::Arc;
use serde_json::json;
use super::shell::page;
use super::common::{mutation_allowed, refusal};

pub(super) async fn manual_page_url(machine: &Machine, key: &str) -> Option<String> {
    let reply = machine.client.post_read(caduceus::MANUAL_PAGES, None).await.ok()?;
    if reply.get("ok")?.as_bool() != Some(true) { return None; }
    reply.get("pages")?.as_array()?.iter().find_map(|row| {
        if row.get("page")?.as_str()? != key { return None; }
        row.get("url")?.as_str().filter(|url| !url.is_empty()).map(str::to_owned)
    })
}

pub(super) async fn portal_kind_explain(State(machine): State<Arc<Machine>>) -> Response {
    let url = manual_page_url(&machine, "admin/portals.md").await;
    page(ui::portal_kind_dot(Some(url.as_deref())).render(), StatusCode::OK)
}

pub(super) async fn portal_add(State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes) -> Response {
    portal_mutation(machine, headers, Method::POST, caduceus::PORTAL_ADD, body.to_vec()).await
}

pub(super) async fn portal_delete(State(machine): State<Arc<Machine>>, Path(slug): Path<String>, headers: HeaderMap) -> Response {
    portal_mutation(machine, headers, Method::DELETE, caduceus::PORTAL_REMOVE, json!({"slug": slug}).to_string().into_bytes()).await
}

async fn portal_mutation(machine: Arc<Machine>, headers: HeaderMap, method: Method, path: &str, payload: Vec<u8>) -> Response {
    if !mutation_allowed(&headers) { return refusal(StatusCode::FORBIDDEN, "noesis-same-origin-action-required"); }
    let started = std::time::Instant::now();
    let reply = machine.client.request(Method::POST, path, Some(payload), &headers).await;
    match reply {
        Ok(reply) => {
            let accepted = reply.json().is_ok();
            crate::faults::observe_service(if method == Method::POST { "portal-add" } else { "portal-remove" }, reply.status, accepted);
            let signal = reply.json().err().unwrap_or_else(|| "none".into());
            eprintln!("noesis who=owner verb={} target=portals outcome={} duration_ms={} signal={}", method, reply.status.as_u16(), started.elapsed().as_millis(), signal.replace(['\n','\r',' '], "-"));
            if accepted { machine.refresh_portals(); }
            // Opaque caller-owned receipt: never saved in the living document or a log.
            (reply.status, [(header::CONTENT_TYPE, reply.content_type), (header::CACHE_CONTROL, "no-store".into())], reply.bytes).into_response()
        }
        Err(signal) => {
            eprintln!("noesis who=owner verb={} target=portals outcome=unavailable duration_ms={} signal={}", method, started.elapsed().as_millis(), signal);
            refusal(StatusCode::SERVICE_UNAVAILABLE, &signal)
        }
    }
}
