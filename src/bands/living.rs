use crate::caduceus::{self, Client, Seat};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{sync::{atomic::{AtomicBool, AtomicUsize, Ordering}, Arc}, time::{Duration, Instant}};
use tokio::sync::{watch, Notify, OnceCell};

#[derive(Clone, Serialize, PartialEq)]
pub struct Section<T> {
    pub available: bool,
    pub signal: String,
    pub summary: String,
    pub rows: Vec<T>,
}
impl<T> Section<T> {
    fn unavailable(signal: impl Into<String>) -> Self {
        Self { available: false, signal: signal.into(), summary: "Unavailable".into(), rows: Vec::new() }
    }
}

#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Tile {
    pub slug: String,
    pub title: String,
    pub kind: String,
    pub url: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub health: Option<String>,
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Row { pub name: String, pub value: String, pub detail: String }
#[derive(Clone, Serialize, PartialEq)]
pub struct Alive {
    pub value: Option<u64>,
    pub observed_at: Option<String>,
    pub signal: String,
}
impl Alive {
    fn unavailable(signal: impl Into<String>) -> Self {
        Self { value: None, observed_at: None, signal: signal.into() }
    }
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Si {
    pub card: Section<Row>,
    pub consumers: Section<Row>,
    pub providers: Section<Row>,
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Forge {
    pub token_present: Option<bool>,
    pub reachable: Option<bool>,
    pub summary: String,
}
impl Forge {
    fn unavailable() -> Self {
        Self { token_present: None, reachable: None, summary: "HomeServer Forgejo unavailable".into() }
    }
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Document {
    pub alive: Alive,
    pub portals: Section<Tile>,
    pub si: Si,
    pub forge: Forge,
}
impl Document {
    fn opening() -> Self {
        Self {
            forge: Forge::unavailable(),
            alive: Alive::unavailable("waiting-for-viewer"),
            portals: Section::unavailable("caduceus-observation-pending"),
            si: Si { card: Section::unavailable("caduceus-observation-pending"),
                consumers: Section::unavailable("caduceus-observation-pending"),
                providers: Section::unavailable("caduceus-observation-pending") },
        }
    }
}

pub struct Machine {
    pub client: Client,
    pub current: watch::Sender<Arc<Document>>,
    viewers: AtomicUsize,
    activity: Notify,
    refresh: AtomicBool,
    forge_refresh: AtomicBool,
    forge_token_seat: OnceCell<Seat>,
    poll: Duration,
}
impl Machine {
    pub fn new(client: Client, poll: Duration) -> Arc<Self> {
        let (current, _) = watch::channel(Arc::new(Document::opening()));
        Arc::new(Self { client, current, viewers: AtomicUsize::new(0), activity: Notify::new(),
            refresh: AtomicBool::new(false), forge_refresh: AtomicBool::new(false),
            forge_token_seat: OnceCell::new(), poll })
    }
    pub fn snapshot(&self) -> Arc<Document> { self.current.borrow().clone() }
    pub fn refresh_portals(&self) { self.refresh.store(true, Ordering::SeqCst); self.activity.notify_one(); }
    pub fn refresh_forge(&self) { self.forge_refresh.store(true, Ordering::SeqCst); self.activity.notify_one(); }
    pub async fn forge_token_seat(&self) -> Result<&Seat, String> {
        self.forge_token_seat.get_or_try_init(|| self.client.seat(caduceus::FORGE_TOKEN_SCHEMA)).await
    }
    pub fn viewer(self: &Arc<Self>) -> Option<Viewer> {
        self.viewers.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| (n < 64).then_some(n + 1)).ok()?;
        self.activity.notify_one();
        Some(Viewer(self.clone()))
    }
    fn publish(&self, document: Document) {
        if *self.snapshot() != document { self.current.send_replace(Arc::new(document)); }
    }
}
pub struct Viewer(Arc<Machine>);
impl Drop for Viewer {
    fn drop(&mut self) {
        self.0.viewers.fetch_sub(1, Ordering::SeqCst);
        self.0.activity.notify_one();
    }
}

fn accept(seat: &Result<Seat, String>, value: &Value) -> Result<(), String> {
    seat.as_ref().map_err(Clone::clone)?.accepts(value)
}
async fn alive(client: &Client, seat: &Result<Seat, String>) -> Alive {
    let result = async {
        let value = client.get(caduceus::ALIVE).await?;
        accept(seat, &value)?;
        let count = value.get("alive").and_then(Value::as_u64).ok_or("caduceus-hermes-alive-invalid")?;
        Ok::<_, String>(Alive { value: Some(count), signal: String::new(),
            observed_at: value.get("observed_at").and_then(Value::as_str).map(str::to_owned) })
    }.await;
    result.unwrap_or_else(Alive::unavailable)
}
async fn portals(client: &Client, seat: &Result<Seat, String>) -> Section<Tile> {
    let result = async {
        let value = client.get(caduceus::PORTALS).await?;
        accept(seat, &value)?;
        let rows: Vec<Tile> = serde_json::from_value(value.get("tiles").cloned().unwrap_or(Value::Null))
            .map_err(|_| "caduceus-portals-tiles-invalid")?;
        Ok::<_, String>(Section { available: true, signal: String::new(), summary: "Your portals".into(), rows })
    }.await;
    result.unwrap_or_else(Section::unavailable)
}
fn field(value: &Value, name: &str) -> String {
    match value.get(name) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(v)) => v.to_string(),
        _ => "—".into(),
    }
}
async fn card(client: &Client) -> Section<Row> {
    let result = async {
        let value = client.get(caduceus::CARD).await?;
        let slots = value.get("slots").and_then(Value::as_object).ok_or("caduceus-card-slots-unavailable")?;
        let rows = slots.iter().map(|(name, slot)| Row {
            name: name.clone(),
            value: if slot.get("model").is_some_and(Value::is_null) { "Empty".into() } else { field(slot, "model") },
            detail: format!("{} · {} blocks", field(slot, "role"), field(slot, "blocks")),
        }).collect();
        Ok::<_, String>(Section { available: true, signal: String::new(),
            summary: format!("{} free / {} blocks", field(&value, "free_blocks"), field(&value, "total_blocks")), rows })
    }.await;
    result.unwrap_or_else(Section::unavailable)
}
async fn siman_absence(client: &Client, seat: &Result<Seat, String>) -> (Section<Row>, Section<Row>) {
    match client.get(caduceus::DOORS).await {
        // Current main has no siman leaf. Never invent its future URL or return a fake list.
        Ok(value) => {
            if let Err(signal) = accept(seat, &value) {
                return (Section::unavailable(signal.clone()), Section::unavailable(signal));
            }
            let Some(routes) = value.get("routes").and_then(Value::as_array) else {
                return (Section::unavailable("caduceus-doors-routes-unavailable"),
                        Section::unavailable("caduceus-doors-routes-unavailable"));
            };
            if routes.iter().filter_map(Value::as_str).any(|path| path.split('/').any(|part| part == "siman")) {
                return (Section::unavailable("noesis-siman-consumers-projection-unseated"),
                        Section::unavailable("noesis-siman-providers-projection-unseated"));
            }
            (Section::unavailable("caduceus-siman-consumers-door-absent"),
             Section::unavailable("caduceus-siman-providers-door-absent"))
        },
        Err(signal) => (Section::unavailable(signal.clone()), Section::unavailable(signal)),
    }
}

async fn forge(client: &Client, seat: &Result<Seat, String>) -> Forge {
    let result = async {
        let value = client.get(caduceus::FORGE).await?;
        seat.as_ref().map_err(Clone::clone)?.accepts_payload(&value)?;
        // This household's forge is fixed by Thyrsus law. Never project an
        // arbitrary upstream string (or any other reply field) into the face.
        if value.get("forge").and_then(Value::as_str) != Some("git.home.arpa") {
            return Err("caduceus-forge-unavailable".to_owned());
        }
        let token_present = value.get("token_present").and_then(Value::as_bool).ok_or("caduceus-forge-invalid")?;
        let reachable = value.get("reachable").and_then(Value::as_bool).ok_or("caduceus-forge-invalid")?;
        let summary = match (token_present, reachable) {
            (true, true) => "Connected to git.home.arpa",
            (true, false) => "Token saved; git.home.arpa is unreachable",
            (false, true) => "git.home.arpa is reachable; no token saved",
            (false, false) => "No token saved; git.home.arpa is unreachable",
        };
        Ok::<_, String>(Forge { token_present: Some(token_present), reachable: Some(reachable), summary: summary.into() })
    }.await;
    // A read projects posture only, never a raw response or diagnostic body.
    result.unwrap_or_else(|_| Forge::unavailable())
}

pub async fn collect(machine: Arc<Machine>) {
    let mut doors_seat = machine.client.seat(caduceus::DOORS_SCHEMA).await;
    let mut alive_seat = machine.client.seat(caduceus::ALIVE_SCHEMA).await;
    let mut portals_seat = machine.client.seat(caduceus::PORTALS_SCHEMA).await;
    let _ = machine.forge_token_seat().await;
    let mut forge_seat = machine.client.seat(caduceus::FORGE_SCHEMA).await;
    let mut last_alive: Option<Instant> = None;
    let mut last_common: Option<Instant> = None;
    let mut last_card: Option<Instant> = None;
    let mut last_seats = Instant::now();
    loop {
        // Demand only: page load and completed submission. Neither viewer
        // membership, SSE renewal, nor a timed collection tick asks this door.
        // Keep this outside the cancellable polling work: a poke must not
        // cancel an issued GET and accidentally retry it.
        if machine.forge_refresh.swap(false, Ordering::SeqCst) {
            if forge_seat.is_err() { forge_seat = machine.client.seat(caduceus::FORGE_SCHEMA).await; }
            let posture = forge(&machine.client, &forge_seat).await;
            let mut next = (*machine.snapshot()).clone();
            next.forge = posture;
            machine.publish(next);
        }
        let active = machine.viewers.load(Ordering::SeqCst) > 0;
        let forced = machine.refresh.swap(false, Ordering::SeqCst);
        let common_due = last_common.is_none() || (active && last_common.is_some_and(|t| t.elapsed() >= Duration::from_secs(15))) || forced;
        let card_due = last_card.is_none() || (active && last_card.is_some_and(|t| t.elapsed() >= Duration::from_secs(30)));
        let alive_due = active && last_alive.is_none_or(|t| t.elapsed() >= machine.poll);
        if last_seats.elapsed() >= Duration::from_secs(30) && active {
            if doors_seat.is_err() { doors_seat = machine.client.seat(caduceus::DOORS_SCHEMA).await; }
            if alive_seat.is_err() { alive_seat = machine.client.seat(caduceus::ALIVE_SCHEMA).await; }
            if portals_seat.is_err() { portals_seat = machine.client.seat(caduceus::PORTALS_SCHEMA).await; }
            last_seats = Instant::now();
        }
        let mut next = (*machine.snapshot()).clone();
        if !active {
            next.alive = Alive::unavailable("waiting-for-viewer");
            last_alive = None;
        }
        // One collector, no queued pulses. Dropping the last stream cancels an in-flight read.
        // The SSE beat is independent and never waits for this request/response work.
        let work = async {
            if common_due { next.portals = portals(&machine.client, &portals_seat).await; }
            if card_due {
                next.si.card = card(&machine.client).await;
                (next.si.consumers, next.si.providers) = siman_absence(&machine.client, &doors_seat).await;
            }
            if alive_due { next.alive = alive(&machine.client, &alive_seat).await; }
            next
        };
        tokio::select! {
            document = work => {
                if !alive_due || machine.viewers.load(Ordering::SeqCst) > 0 { machine.publish(document); }
                if common_due { last_common = Some(Instant::now()); }
                if card_due { last_card = Some(Instant::now()); }
                if alive_due { last_alive = Some(Instant::now()); }
            }
            _ = machine.activity.notified() => {
                if forced { machine.refresh.store(true, Ordering::SeqCst); }
                continue;
            }
        }
        tokio::select! {
            _ = machine.activity.notified() => {}
            _ = tokio::time::sleep(Duration::from_millis(250)) => {}
        }
    }
}
