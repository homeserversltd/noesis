use crate::caduceus::Client;
use axum::{http::header, Json};
use serde::Serialize;
use serde_json::{json, Value};
use std::{collections::{HashMap, VecDeque}, sync::{Mutex, OnceLock}, time::{SystemTime, UNIX_EPOCH}};
use tokio::{sync::mpsc, task::JoinHandle};

const CAPACITY: usize = 32;
const QUEUE: usize = 128;

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum FaultKind {
    CaduceusTransport,
    ExplainWithheld,
    DoorUnavailable,
    DoorRefused,
    InternalFault,
}

#[derive(Clone, Serialize)]
pub(crate) struct NoesisFaultReceipt {
    at: u64, // Unix epoch milliseconds.
    kind: FaultKind,
    verb: &'static str,
    target: &'static str,
    outcome: &'static str,
    signal: &'static str,
    suppressed: u64,
}

#[derive(Default)]
struct Ledger {
    rows: VecDeque<(u64, NoesisFaultReceipt)>,
    // Only source-owned sites are keys; never a route, error string or user input.
    active: HashMap<&'static str, (u64, NoesisFaultReceipt)>,
    sequence: u64,
}

impl Ledger {
    fn push(&mut self, id: u64, deed: NoesisFaultReceipt) {
        if self.rows.len() == CAPACITY { self.rows.pop_front(); }
        self.rows.push_back((id, deed));
    }
}

static LEDGER: Mutex<Option<Ledger>> = Mutex::new(None);
static OFFER: OnceLock<mpsc::Sender<NoesisFaultReceipt>> = OnceLock::new();

pub(crate) fn start(client: Client) -> JoinHandle<()> {
    let (tx, mut rx) = mpsc::channel::<NoesisFaultReceipt>(QUEUE);
    assert!(OFFER.set(tx).is_ok(), "fault reflector already started");
    tokio::spawn(async move {
        while let Some(deed) = rx.recv().await {
            let body = json!({
                "organ": "noesis",
                "ok": false,
                "level": if deed.kind == FaultKind::ExplainWithheld { "warn" } else { "error" },
                "kind": deed.kind,
                "message": "fault recorded",
                "attributes_redacted": {"verb":deed.verb,"target":deed.target,"outcome":deed.outcome,"signal":deed.signal},
            });
            client.reflect_hyalos_best_effort(body).await;
        }
    })
}

pub(crate) fn admit(site: &'static str, kind: FaultKind, verb: &'static str, target: &'static str, outcome: &'static str, signal: &'static str) {
    let mut state = LEDGER.lock().unwrap_or_else(|err| err.into_inner());
    let ledger = state.get_or_insert_with(Ledger::default);
    if let Some((id, active)) = ledger.active.get_mut(site) {
        if (kind, verb, signal) == (active.kind, active.verb, active.signal) {
            active.suppressed = active.suppressed.saturating_add(1);
            let id = *id;
            if let Some((_, row)) = ledger.rows.iter_mut().find(|(row_id, _)| *row_id == id) {
                row.suppressed = active.suppressed;
            } else {
                // Renew local visibility, not the reflection offer: this is still the same episode.
                let deed = active.clone();
                ledger.push(id, deed);
            }
            return;
        }
    }
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let deed = NoesisFaultReceipt { at, kind, verb, target, outcome, signal, suppressed: 0 };
    ledger.sequence += 1;
    let id = ledger.sequence;
    ledger.active.insert(site, (id, deed.clone()));
    ledger.push(id, deed.clone());
    if let Some(tx) = OFFER.get() { let _ = tx.try_send(deed); }
}

pub(crate) fn recovered(site: &'static str) {
    let mut state = LEDGER.lock().unwrap_or_else(|err| err.into_inner());
    if let Some(ledger) = state.as_mut() { ledger.active.remove(site); }
}

// Called only after a transport reply; the transport boundary already owns send/read errors.
pub(crate) fn observe_service(site: &'static str, status: axum::http::StatusCode, accepted: bool) {
    if status.is_success() && accepted {
        recovered(site);
    } else if status.is_server_error() {
        admit(site, FaultKind::DoorUnavailable, "relay", site, "failed", "upstream-door-unavailable");
    }
}

pub(crate) async fn snapshot() -> ([(header::HeaderName, &'static str); 1], Json<Value>) {
    let faults: Vec<_> = LEDGER.lock().unwrap_or_else(|err| err.into_inner()).as_ref()
        .map(|ledger| ledger.rows.iter().rev().map(|(_, row)| row.clone()).collect()).unwrap_or_default();
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({"schema":"noesis.faults.v1","capacity":CAPACITY,"faults":faults})))
}
