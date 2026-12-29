use crate::caduceus::{self, Client, Seat};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::{sync::{atomic::{AtomicBool, AtomicUsize, Ordering}, Arc}, time::{Duration, Instant}};
use tokio::sync::{watch, Mutex, Notify, OnceCell};

#[derive(Clone, Serialize, PartialEq)]
pub struct Section<T> {
    pub available: bool,
    pub empty: bool,
    pub signal: String,
    pub summary: String,
    pub rows: Vec<T>,
}
impl<T> Section<T> {
    fn unavailable(signal: impl Into<String>) -> Self {
        Self { available: false, empty: false, signal: signal.into(), summary: "Not available yet".into(), rows: Vec::new() }
    }
}

#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct PortalEntry {
    pub name: String,
    #[serde(default, skip_serializing)] pub slug: String,
    #[serde(default)] pub description: String,
    #[serde(default)] pub native: bool,
    #[serde(default)] pub services: Vec<String>,
    #[serde(default = "default_portal_type", rename = "type")] pub portal_type: String,
    #[serde(default)] pub port: Option<u16>,
    #[serde(default, rename = "localURL")] pub local_url: String,
    #[serde(default, rename = "remoteURL")] pub remote_url: Option<String>,
}
fn default_portal_type() -> String { "systemd".into() }
#[derive(Clone, Serialize, PartialEq)]
pub struct Portal {
    #[serde(flatten)] pub entry: PortalEntry,
    pub slug: String,
    pub destination: String,
    pub icon: String,
    pub services_json: String,
}
impl Portal {
    fn from_entry(entry: PortalEntry) -> Self {
        // localURL is optional in the public seat. A remote-only or unlinked
        // entry still has a card; no private presence gate filters it away.
        let mut destination = if entry.local_url.is_empty() {
            entry.remote_url.clone().unwrap_or_else(|| "#".into())
        } else { entry.local_url.clone() };
        if let (Some(port), Ok(mut url)) = (entry.port, reqwest::Url::parse(&destination)) {
            if matches!(url.scheme(), "http" | "https") && url.port().is_none() {
                let _ = url.set_port(Some(port)); destination = url.to_string();
            }
        }
        let mut url = reqwest::Url::parse("http://noesis.invalid/api/portals/images/")
            .expect("static portal image URL");
        url.path_segments_mut().expect("hierarchical portal image URL")
            .pop_if_empty().push(&format!("{}.png", entry.name));
        let icon = url.path().to_owned();
        Self { slug: entry.slug.clone(), icon,
            services_json: serde_json::to_string(&entry.services).unwrap_or_else(|_| "[]".into()), entry, destination }
    }
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Indicator {
    pub id: String, pub class_name: String, pub label: String,
    pub icon_path: String, pub is_power: bool, pub reading: String,
}
#[derive(Clone, Serialize, PartialEq)]
pub struct InternetObservation {
    pub status: String,
    pub signal: Option<String>,
}
impl InternetObservation {
    fn from_sample(sample: &Value) -> Result<Self, String> {
        let internet = sample.get("internet").filter(|v| v.is_object()).ok_or("internet unavailable")?;
        Ok(Self {
            status: internet.get("status").and_then(Value::as_str).unwrap_or("Unavailable").into(),
            signal: internet.get("firstMissingSignal").and_then(Value::as_str)
                .filter(|s| !s.is_empty() && *s != "none").map(str::to_owned),
        })
    }
    fn indicator(&self) -> Indicator {
        let (class, word) = match self.status.as_str() {
            "Running" | "running" | "up" | "connected" | "online" => ("ok ", "connected"),
            "partial" | "needs-login" => ("warn ", "partial"),
            "non-sovereign" => ("ok ", "Direct connection"),
            "Stopped" | "stopped" | "down" | "disconnected" | "offline" => ("error ", "disconnected"),
            _ => ("", "no reading"),
        };
        Indicator { id: "internet".into(), class_name: format!("indicator {class}internet-indicator"),
            label: format!("Internet: {word}"),
            icon_path: "M7 2h2v5h2V2h2v5h2V2h2v7a5 5 0 0 1-4 4.9V17h3v2h-3v3h-2v-3H8v-2h3v-3.1A5 5 0 0 1 7 9V2z".into(),
            is_power: false, reading: String::new() }
    }
}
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
pub struct Woodpecker {
    pub token_present: Option<bool>,
    pub unit_active: Option<bool>,
    pub summary: String,
}
impl Woodpecker {
    fn unavailable() -> Self { Self { token_present: None, unit_active: None, summary: String::new() } }
}
#[derive(Clone, Serialize, PartialEq)]
pub struct Meter {
    pub label: Option<String>,
    pub width: Option<f64>,
    pub details: Option<String>,
}
impl Meter {
    fn unavailable() -> Self { Self { label: None, width: None, details: None } }
    fn percent(value: Option<f64>, details: Option<String>) -> Self {
        let value = value.filter(|v| v.is_finite());
        Self { label: value.map(|v| format!("{v:.0}%")), width: value.map(|v| v.clamp(0.0, 100.0)), details }
    }
}
#[derive(Clone, Serialize, PartialEq)]
pub struct System {
    pub available: bool,
    pub cpu: Meter,
    pub ram: Meter,
    pub disk: Meter,
    pub temperature: Option<String>,
    pub uptime: Option<String>,
    pub gpu: Option<Meter>,
    pub gpu_vram: Option<Meter>,
    pub gpu_temperature: Option<String>,
    pub gpu_power: Option<String>,
    pub gpu_fan: Option<String>,
}
fn bytes_label(bytes: u64) -> String {
    let mut value = bytes as f64;
    let mut unit = "B";
    for next in ["KiB", "MiB", "GiB", "TiB"] {
        if value < 1024.0 { break; }
        value /= 1024.0; unit = next;
    }
    format!("{value:.1} {unit}")
}
fn sized_meter(used: Option<u64>, total: Option<u64>, percent: Option<f64>) -> Meter {
    let details = used.zip(total).map(|(u, t)| format!("{} / {}", bytes_label(u), bytes_label(t)));
    let percent = percent.or_else(|| used.zip(total).filter(|(_, t)| *t > 0).map(|(u, t)| u as f64 * 100.0 / t as f64));
    Meter::percent(percent, details)
}
impl System {
    fn unavailable() -> Self {
        Self { available: false, cpu: Meter::unavailable(), ram: Meter::unavailable(), disk: Meter::unavailable(), temperature: None, uptime: None, gpu: None, gpu_vram: None, gpu_temperature: None, gpu_power: None, gpu_fan: None }
    }
    fn from_sample(value: &Value) -> Self {
        let memory = &value["memory"];
        let disk = value["disk"]["usage"].as_array().and_then(|rows| rows.iter().find(|row| row["path"].as_str() == Some("/")));
        let disk_percent = disk.and_then(|d| d["usePercent"].as_f64().or_else(|| d["usePercent"].as_str().and_then(|s| s.trim_end_matches('%').parse().ok())));
        let uptime = value["uptime"]["seconds"].as_f64().filter(|s| s.is_finite() && *s >= 0.0).map(|s| {
            let s = s.trunc() as u64;
            format!("{}d {}h {}m", s / 86400, s % 86400 / 3600, s % 3600 / 60)
        });
        let gpu_sample = value.get("gpu").filter(|v| !v.is_null());
        let gpu_temperature = gpu_sample.and_then(|g| g["temperatureCelsius"].as_f64()).filter(|v| v.is_finite()).map(|v| format!("{v:.1} °C"));
        let gpu_power = gpu_sample.and_then(|g| g["powerWatts"].as_f64()).filter(|v| v.is_finite() && *v >= 0.0).map(|v| format!("{v:.1} W"));
        let gpu_fan = gpu_sample.and_then(|g| g["fanPercent"].as_f64()).filter(|v| v.is_finite() && *v >= 0.0).map(|v| format!("Fan {v:.0}%"));
        let gpu_vram = gpu_sample.and_then(|g| g["memoryUsedBytes"].as_u64().zip(g["memoryTotalBytes"].as_u64()))
            .filter(|(_, total)| *total > 0).map(|(used, total)| sized_meter(Some(used), Some(total), None));
        let details = [gpu_temperature.clone(), gpu_vram.as_ref().and_then(|v| v.details.clone()), gpu_power.clone()]
            .into_iter().flatten().collect::<Vec<_>>().join(" · ");
        let gpu = gpu_sample.map(|g| Meter::percent(g["utilizationPercent"].as_f64(), (!details.is_empty()).then_some(details)));
        Self { available: true, cpu: Meter::percent(value["cpu"]["usagePercent"].as_f64(), None),
            ram: sized_meter(memory["usedBytes"].as_u64(), memory["MemTotal"].as_u64(), None),
            disk: sized_meter(disk.and_then(|d| d["usedBytes"].as_u64()), disk.and_then(|d| d["totalBytes"].as_u64()), disk_percent),
            temperature: value["temperature"]["celsius"].as_f64().map(|v| format!("{v:.1} °C")), uptime, gpu, gpu_vram, gpu_temperature, gpu_power, gpu_fan }
    }
}
// Project only names and display text. Door and field metadata stay in Rust;
// no copy of the register's schema or unknown fields goes into the Document.
#[derive(Clone, Serialize, PartialEq, Hash)]
pub struct SecretLabel {
    pub name: Option<String>,
    pub label: Option<String>,
    pub about: Option<String>,
}

#[derive(Clone, Serialize, PartialEq, Hash)]
pub struct BuiltinSecret {
    #[serde(flatten)]
    pub display: SecretLabel,
    #[serde(skip)] pub door: Option<String>,
    #[serde(skip)] pub field: Option<String>,
    #[serde(skip)] pub min: Option<u16>,
    #[serde(skip)] pub max: Option<u16>,
    #[serde(skip)] pub new_password: Option<bool>,
    #[serde(skip)] pub posture: Option<String>,
}

impl BuiltinSecret {
    pub fn declared_door(&self) -> Option<&'static str> {
        self.door.as_deref().and_then(caduceus::declared_secret_door)
    }

    pub fn write_field(&self, door: &str) -> Option<&str> {
        self.field.as_deref().filter(|field| !field.is_empty() && !(door == caduceus::FORGE_TOKEN && *field == "schema"))
    }
}

#[derive(Clone, Deserialize, PartialEq)]
pub struct GuidedSecret {
    pub name: String,
    pub label: String,
    pub about: String,
    pub prompt: String,
    pub kind: String,
    pub username_name: String,
    pub username_label: String,
    pub password_label: String,
    pub submit_label: String,
}

#[derive(Clone, Default, Serialize, PartialEq)]
pub struct Secrets {
    pub builtin: Vec<BuiltinSecret>,
    pub named: Vec<SecretLabel>,
    #[serde(skip)] pub guided: Vec<GuidedSecret>,
    pub reading: bool,
    pub builtin_version: Option<String>,
}

pub fn secret_name_valid(name: &str) -> bool {
    (1..=64).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

async fn secrets(client: &Client) -> Result<Secrets, String> {
    let value = match client.post_read(caduceus::SECRETS_REGISTER, Some(serde_json::json!({"path":"secrets"}))).await {
        Ok(value) => value,
        Err(signal) if signal == "caduceus-household-config-key-missing" => return Ok(Secrets::default()),
        Err(signal) => return Err(signal),
    };
    let entries = value["value"]["entries"].as_array().ok_or("noesis-secret-register-invalid")?;
    let mut register = Secrets::default();
    for entry in entries {
        let text = |key: &str| entry.get(key).and_then(Value::as_str).map(str::to_owned);
        let size = |key: &str| entry.get(key).and_then(Value::as_u64).and_then(|n| u16::try_from(n).ok());
        let display = SecretLabel { name: text("name").filter(|name| secret_name_valid(name)), label: text("label"), about: text("about") };
        match entry.get("builtin").and_then(Value::as_bool) {
            Some(true) => register.builtin.push(BuiltinSecret {
                display, door: text("door"), field: text("field"), min: size("min"), max: size("max"),
                new_password: entry.get("new_password").and_then(Value::as_bool), posture: text("posture"),
            }),
            Some(false) => register.named.push(display),
            None => {}
        }
    }
    if let Some(guided) = value["value"]["guided"].as_array() {
        for row in guided {
            let Ok(entry) = GuidedSecret::deserialize(row) else { continue };
            if entry.kind != "credentials" || !secret_name_valid(&entry.name) || !secret_name_valid(&entry.username_name)
                || matches!(entry.username_name.as_str(), "value" | "value_verify")
                || register.builtin.iter().any(|key| key.display.name.as_deref().is_some_and(|name| name.eq_ignore_ascii_case(&entry.name)))
                || register.guided.iter().any(|key| key.name.eq_ignore_ascii_case(&entry.name)) {
                continue;
            }
            register.guided.push(entry);
        }
    }
    if !register.builtin.is_empty() {
        // A fragment version tracks only the built-in form definitions, not
        // the live posture or named entries that the page already projects.
        let mut hash = DefaultHasher::new();
        register.builtin.hash(&mut hash);
        register.builtin_version = Some(format!("{:016x}", hash.finish()));
    }
    Ok(register)
}

#[derive(Clone, Default, Serialize, PartialEq)]
pub struct Memory {
    pub rev: Option<u64>,
    pub refreshing: bool,
    pub assistant_rev: Option<u64>,
    pub assistant_refreshing: bool,
    pub assistant_model: Option<String>,
    pub assistant_needs_local_model: bool,
    pub assistant_kanban: Option<String>,
    pub assistant_checkin: Option<String>,
}

fn checkin_description(checkin: &Value) -> Option<String> {
    if checkin["ok"].as_bool() != Some(true) { return None; }
    if !checkin["enabled"].as_bool()? { return Some("Off".into()); }

    let time = checkin["time"].as_str()?;
    let [h1, h2, b':', m1, m2] = time.as_bytes() else { return None; };
    if ![h1, h2, m1, m2].into_iter().all(u8::is_ascii_digit) { return None; }
    let hour = (h1 - b'0') * 10 + (h2 - b'0');
    let minute = (m1 - b'0') * 10 + (m2 - b'0');
    if hour > 23 || minute > 59 { return None; }
    let meridiem = if hour < 12 { "AM" } else { "PM" };
    let clock = format!("{}:{minute:02} {meridiem}", (hour + 11) % 12 + 1);
    let cadence = match checkin["frequency"].as_str()? {
        "daily" => "Daily".into(),
        "weekdays" => "Weekdays".into(),
        "weekly" => {
            let days = checkin["days"].as_array()?;
            let names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
            let mut selected = [false; 7];
            for day in days {
                let day = usize::try_from(day.as_u64()?).ok()?;
                *selected.get_mut(day)? = true;
            }
            if days.is_empty() { return None; }
            names.into_iter().zip(selected).filter_map(|(name, on)| on.then_some(name))
                .collect::<Vec<_>>().join(", ")
        }
        "monthly" => {
            let day = checkin["day_of_month"].as_u64().filter(|day| (1..=28).contains(day))?;
            format!("Day {day} of each month")
        }
        _ => return None,
    };
    Some(format!("{cadence} at {clock}"))
}

impl Memory {
    fn from_sample(value: &Value) -> Self {
        let library = &value["local_ai_library"];
        let assistant = &value["hermes_assistant"];
        let model = &assistant["model"];
        let kanban = &assistant["kanban"];
        let model_read = model["ok"].as_bool() == Some(true);
        let assistant_needs_local_model = model_read && model["use_local_brain"].as_bool() == Some(true)
            && model["brain_slot_model"].as_str().unwrap_or_default().trim().is_empty()
            && model["model"].as_str().unwrap_or_default().trim().is_empty();
        let assistant_model = if model_read {
            model["use_local_brain"].as_bool().map(|local| {
                let provider = model["provider"].as_str().unwrap_or("");
                let name = model["model"].as_str().filter(|s| !s.is_empty()).unwrap_or("");
                if local {
                    let slot = model["brain_slot_model"].as_str().unwrap_or("").trim_end_matches(".gguf");
                    let name = if name.is_empty() { slot } else { name };
                    if name.is_empty() { "This HomeSI (Text-to-Text)".into() } else { format!("This HomeSI (Text-to-Text) · {name}") }
                } else {
                    let configured = [provider, name].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
                    if configured.is_empty() { "Cloud service".into() } else { format!("Cloud service · {configured}") }
                }
            })
        } else if model.is_object() { Some("Can't read the assistant's status right now.".into()) } else { None };
        let assistant_kanban = if kanban["ok"].as_bool() == Some(true) {
            kanban["position"].as_str().and_then(|position| match position {
                "ours" => Some("HomeSI Orchestrator · one assistant, checked on change"), "theirs" => Some("Hermes Built-in · multi-agent team, 60s schedule"),
                "none" => Some("Off · manual only"), "mixed" => Some("These settings disagree. Open Settings and pick one mode to fix it."), _ => None,
            }).map(str::to_owned)
        } else if kanban.is_object() { Some("Can't read task board status right now.".into()) } else { None };
        let checkin = &assistant["checkin"];
        let assistant_checkin = checkin.is_object().then(|| checkin_description(checkin)
            .unwrap_or_else(|| "Can't read check-in status right now.".into()));
        Self {
            rev: library.get("rev").and_then(Value::as_u64),
            refreshing: library.get("refreshing").and_then(Value::as_bool).unwrap_or(false),
            assistant_rev: assistant.get("rev").and_then(Value::as_u64),
            assistant_refreshing: assistant.get("refreshing").and_then(Value::as_bool).unwrap_or(false),
            assistant_model, assistant_needs_local_model, assistant_kanban, assistant_checkin,
        }
    }
}

#[derive(Clone, Serialize, PartialEq)]
pub struct Document {
    pub alive: Alive,
    pub portals: Section<Portal>,
    pub indicators: Vec<Indicator>,
    pub internet: Option<InternetObservation>,
    pub system: System,
    pub memory: Memory,
    pub forge: Forge,
    pub woodpecker: Woodpecker,
    pub secrets: Secrets,
    pub notifications: crate::notifications::Notifications,
}
impl Document {
    fn opening() -> Self {
        Self {
            indicators: Vec::new(),
            internet: None,
            system: System::unavailable(),
            memory: Memory::default(),
            forge: Forge::unavailable(),
            woodpecker: Woodpecker::unavailable(),
            secrets: Secrets { reading: true, ..Secrets::default() },
            notifications: crate::notifications::Notifications::default(),
            alive: Alive::unavailable("waiting-for-viewer"),
            portals: Section::unavailable("caduceus-observation-pending"),
        }
    }
    fn set_internet(&mut self, observation: Option<InternetObservation>) {
        self.indicators.retain(|row| row.id != "internet");
        if let Some(internet) = &observation {
            let index = usize::from(self.indicators.first().is_some_and(|row| row.id == "tailscale"));
            self.indicators.insert(index, internet.indicator());
        }
        self.internet = observation;
    }
}

const POSTURE_TIMEOUT: Duration = Duration::from_secs(4);

#[derive(Default)]
struct PostureReads {
    demand: Mutex<()>,
    requested: AtomicUsize,
    published: AtomicUsize,
}

impl PostureReads {
    fn next(&self) -> usize { self.requested.fetch_add(1, Ordering::SeqCst) + 1 }

    // Call only inside the watch sender's write lock. Even an unchanged
    // reading advances the generation and fences older collector replies.
    fn admit(&self, read: usize) -> bool {
        if read <= self.published.load(Ordering::SeqCst) { return false; }
        self.published.store(read, Ordering::SeqCst);
        true
    }

    async fn read_now<T>(&self, observe: impl std::future::Future<Output = T>, unavailable: fn() -> T) -> (usize, T) {
        let read = self.next();
        let posture = tokio::time::timeout(POSTURE_TIMEOUT, async {
            let _demand = self.demand.lock().await;
            observe.await
        }).await.unwrap_or_else(|_| unavailable());
        (read, posture)
    }
}

pub struct Machine {
    pub client: Client,
    pub current: watch::Sender<Arc<Document>>,
    viewers: AtomicUsize,
    activity: Notify,
    refresh: AtomicBool,
    indicators_refresh: AtomicBool,
    forge_refresh: AtomicBool,
    woodpecker_refresh: AtomicBool,
    notifications_refresh: AtomicBool,
    forge_token_seat: OnceCell<Seat>,
    forge_seat: OnceCell<Seat>,
    forge_reads: PostureReads,
    woodpecker_reads: PostureReads,
    secrets_read: Mutex<()>,
    internet_read: Mutex<()>,
    internet_requested: AtomicUsize,
    internet_published: AtomicUsize,
    poll: Duration,
}
impl Machine {
    pub fn new(client: Client, poll: Duration) -> Arc<Self> {
        let (current, _) = watch::channel(Arc::new(Document::opening()));
        Arc::new(Self { client, current, viewers: AtomicUsize::new(0), activity: Notify::new(),
            refresh: AtomicBool::new(false), indicators_refresh: AtomicBool::new(false), forge_refresh: AtomicBool::new(false),
            notifications_refresh: AtomicBool::new(false), woodpecker_refresh: AtomicBool::new(false),
            forge_seat: OnceCell::new(), forge_reads: PostureReads::default(), woodpecker_reads: PostureReads::default(),
            forge_token_seat: OnceCell::new(), secrets_read: Mutex::new(()), internet_read: Mutex::new(()),
            internet_requested: AtomicUsize::new(0), internet_published: AtomicUsize::new(0), poll })
    }
    pub fn snapshot(&self) -> Arc<Document> { self.current.borrow().clone() }
    pub fn refresh_portals(&self) { self.refresh.store(true, Ordering::SeqCst); self.activity.notify_one(); }
    pub fn refresh_indicators(&self) { self.indicators_refresh.store(true, Ordering::SeqCst); self.activity.notify_one(); }
    pub fn refresh_forge(&self) { self.forge_refresh.store(true, Ordering::SeqCst); self.activity.notify_one(); }
    pub fn refresh_woodpecker(&self) { self.woodpecker_refresh.store(true, Ordering::SeqCst); self.activity.notify_one(); }
    pub fn refresh_notifications(&self) { self.notifications_refresh.store(true, Ordering::SeqCst); self.activity.notify_one(); }
    async fn forge_seat(&self) -> Result<&Seat, String> {
        self.forge_seat.get_or_try_init(|| self.client.seat(caduceus::FORGE_SCHEMA)).await
    }
    async fn read_forge(&self) -> Forge {
        match self.forge_seat().await {
            Ok(seat) => forge(&self.client, seat).await,
            Err(_) => Forge::unavailable(),
        }
    }
    pub async fn refresh_forge_now(&self) {
        let (read, posture) = self.forge_reads.read_now(self.read_forge(), Forge::unavailable).await;
        self.current.send_if_modified(|current| {
            if !self.forge_reads.admit(read) || current.forge == posture { return false; }
            Arc::make_mut(current).forge = posture;
            true
        });
    }
    pub async fn refresh_woodpecker_now(&self) {
        let (read, posture) = self.woodpecker_reads.read_now(woodpecker(&self.client), Woodpecker::unavailable).await;
        self.current.send_if_modified(|current| {
            if !self.woodpecker_reads.admit(read) || current.woodpecker == posture { return false; }
            Arc::make_mut(current).woodpecker = posture;
            true
        });
    }
    pub async fn refresh_internet(&self) -> Result<InternetObservation, String> {
        // Serialize demand reads so an older reply cannot replace a later one.
        let _read = self.internet_read.lock().await;
        let read = self.next_internet_read();
        let sample = self.client.post_read(caduceus::STATS, Some(serde_json::json!({"refresh_internet": true, "internet_only": true}))).await?;
        let observation = InternetObservation::from_sample(&sample)?;
        self.current.send_if_modified(|current| {
            if !self.admit_internet_read(read) || current.internet.as_ref() == Some(&observation) { return false; }
            Arc::make_mut(current).set_internet(Some(observation.clone()));
            true
        });
        Ok(observation)
    }
    fn next_internet_read(&self) -> usize { self.internet_requested.fetch_add(1, Ordering::SeqCst) + 1 }
    // Under the watch sender's write lock, the read number and its value
    // advance together, even when the newly sampled value is unchanged.
    fn admit_internet_read(&self, read: usize) -> bool {
        if read <= self.internet_published.load(Ordering::SeqCst) { return false; }
        self.internet_published.store(read, Ordering::SeqCst);
        true
    }
    pub async fn forge_token_seat(&self) -> Result<&Seat, String> {
        self.forge_token_seat.get_or_try_init(|| self.client.seat(caduceus::FORGE_TOKEN_SCHEMA)).await
    }
    pub async fn refresh_secrets(&self) -> Result<(), String> {
        // Opening the page and settling writes need readback before replying.
        // Serialize concurrent reads so an older reply cannot replace a newer one.
        let _read = tokio::time::timeout(Duration::from_secs(4), self.secrets_read.lock()).await
            .map_err(|_| "noesis-secret-register-busy".to_owned())?;
        self.read_secrets_locked().await
    }
    async fn read_secrets_locked(&self) -> Result<(), String> {
        match secrets(&self.client).await {
            Ok(secrets) => {
                self.current.send_if_modified(|current| {
                    if current.secrets == secrets { return false; }
                    Arc::make_mut(current).secrets = secrets;
                    true
                });
                Ok(())
            }
            Err(signal) => {
                self.current.send_if_modified(|current| {
                    if current.secrets.reading { return false; }
                    Arc::make_mut(current).secrets.reading = true;
                    true
                });
                Err(signal)
            }
        }
    }
    fn retry_secrets(self: &Arc<Self>) {
        if !self.snapshot().secrets.reading || self.viewers.load(Ordering::SeqCst) == 0 { return; }
        let machine = self.clone();
        // Do not queue behind an explicit read or delay the other observations.
        tokio::spawn(async move {
            let Ok(_read) = machine.secrets_read.try_lock() else { return; };
            if machine.snapshot().secrets.reading && machine.viewers.load(Ordering::SeqCst) > 0 {
                let _ = machine.read_secrets_locked().await;
            }
        });
    }
    pub fn viewer(self: &Arc<Self>) -> Option<Viewer> {
        let previous = self.viewers.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| (n < 64).then_some(n + 1)).ok()?;
        if previous == 0 { self.activity.notify_one(); }
        Some(Viewer(self.clone()))
    }
    fn publish(&self, mut document: Document, internet_read: Option<usize>, forge_read: Option<usize>, woodpecker_read: Option<usize>) {
        self.current.send_if_modified(|current| {
            // The periodic observation may have started before a register read.
            document.secrets = current.secrets.clone();
            // Unrelated publishes and older polls preserve the newer internet reading.
            let internet = if internet_read.is_some_and(|read| self.admit_internet_read(read)) {
                document.internet.take()
            } else { current.internet.clone() };
            document.set_internet(internet);
            if !forge_read.is_some_and(|read| self.forge_reads.admit(read)) {
                document.forge = current.forge.clone();
            }
            if !woodpecker_read.is_some_and(|read| self.woodpecker_reads.admit(read)) {
                document.woodpecker = current.woodpecker.clone();
            }
            if **current == document { return false; }
            *current = Arc::new(document);
            true
        });
    }
}
pub struct Viewer(Arc<Machine>);
impl Drop for Viewer {
    fn drop(&mut self) {
        if self.0.viewers.fetch_sub(1, Ordering::SeqCst) == 1 {
            self.0.activity.notify_one();
        }
    }
}

fn accept(seat: &Result<Seat, String>, value: &Value, path: &str) -> Result<(), String> {
    seat.as_ref().map_err(Clone::clone)?.accepts_reply(value, path)
}
async fn alive(client: &Client, seat: &Result<Seat, String>) -> Alive {
    let result = async {
        let value = client.post_read(caduceus::ALIVE, None).await?;
        accept(seat, &value, caduceus::ALIVE)?;
        let count = value.get("alive").and_then(Value::as_u64).ok_or("caduceus-hermes-alive-invalid")?;
        Ok::<_, String>(Alive { value: Some(count), signal: String::new(),
            observed_at: value.get("observed_at").and_then(Value::as_str).map(str::to_owned) })
    }.await;
    result.unwrap_or_else(Alive::unavailable)
}
/// A block that says its service is not on this box draws no chip
/// (pali:si-homesi-website-portals-and-hermes-count-20261024 TopBarChips).
fn on_this_box(key: &str, block: &Value) -> bool {
    match key {
        "tailscale" => block.get("status").and_then(Value::as_str) != Some("absent"),
        "vpn" => block.get("firstMissingSignal").and_then(Value::as_str)
            != Some("caduceus-stats-vpn-profile-not-homeserver"),
        _ => true,
    }
}
const COMMON_PERIOD: Duration = Duration::from_secs(15);
const SEAT_RETRY: Duration = Duration::from_secs(30);

#[derive(Default)]
struct StatsCapability {
    present: bool,
    last_probe: Option<Instant>,
}
impl StatsCapability {
    fn probe_due(&self) -> bool {
        !self.present && self.last_probe.is_none_or(|t| t.elapsed() >= SEAT_RETRY)
    }

    async fn present(&mut self, client: &Client, seat: &Result<Seat, String>) -> bool {
        if self.probe_due() {
            self.last_probe = Some(Instant::now());
            if let Ok(doors) = client.post_read(caduceus::DOORS, None).await {
                self.present = accept(seat, &doors, caduceus::DOORS).is_ok()
                    && doors.get("routes").and_then(Value::as_array).is_some_and(|routes| routes.iter()
                        .filter_map(Value::as_str).any(|path| path == "/api/v1/appliance" || path == caduceus::STATS));
            }
        }
        self.present
    }
}

async fn indicators(machine: &Machine, capability: &mut StatsCapability, doors_seat: &Result<Seat, String>, stats_seat: &Result<Seat, String>)
    -> (usize, Vec<Indicator>, Option<InternetObservation>, System, Memory) {
    let client = &machine.client;
    let mut read = machine.next_internet_read();
    let result = async {
        if !capability.present(client, doors_seat).await {
            return Ok::<_, String>((Vec::new(), None, System::unavailable(), Memory::default()));
        }
        read = machine.next_internet_read();
        let value = client.post_read(caduceus::STATS, None).await?;
        accept(stats_seat, &value, caduceus::STATS)?;
        let mut rows = Vec::new();
        for (key, id, title, field, icon) in [
            ("tailscale", "tailscale", "Tailscale", "status", "M4 5h16v8H4V5zm2 2v4h12V7H6zm5 8h2v2h7v2h-7v2h-2v-2H4v-2h7v-2z"),
            ("vpn", "openvpn", "VPN", "vpnStatus", "M7 10V8a5 5 0 0 1 10 0v2h2v11H5V10h2zm2 0h6V8a3 3 0 0 0-6 0v2zm2 4v3h2v-3h-2z"),
            ("services", "services", "Services", "counts", "M4 3h16v8H4V3zm2 2v4h12V5H6zm-2 8h16v8H4v-8zm2 2v4h12v-4H6zm9-8h2v2h-2V7zm0 10h2v2h-2v-2z"),
            ("power", "power-meter", "Power", "status", "M13 2 4 14h7l-1 8 10-13h-7l1-7z"),
        ] {
            let Some(block) = value.get(key).filter(|v| !v.is_null()) else { continue; };
            if !on_this_box(key, block) { continue; }
            if key == "services" {
                let counts = &block[field];
                let up = &counts["up"];
                let total = &counts["total"];
                let class = if block.get("firstMissingSignal").is_some_and(|signal| !signal.is_null()) {
                    ""
                } else {
                    match (up.as_f64(), total.as_f64()) {
                        (Some(up), Some(total)) if total > 0.0 && up == total => "ok ",
                        (Some(up), Some(total)) if total > 0.0 && up > 0.0 && up < total => "warn ",
                        (Some(0.0), Some(total)) if total > 0.0 => "error ",
                        _ => "",
                    }
                };
                let label = if block.get("firstMissingSignal").is_some_and(|signal| !signal.is_null())
                    || up.as_f64().is_none() || total.as_f64().is_none() {
                    "Services: no reading".into()
                } else if total.as_f64() == Some(0.0) {
                    "Services: none on this HomeSI".into()
                } else {
                    format!("Services: {up} of {total} up")
                };
                rows.push(Indicator { id: id.into(), class_name: format!("indicator {class}services-indicator"),
                    label, icon_path: icon.into(), is_power: false, reading: String::new() });
                continue;
            }
            let is_power = key == "power";
            let watts = block.get("calibratedWatts").and_then(Value::as_f64).filter(|w| w.is_finite());
            let reading = watts.map(|w| format!("{w:.1}")).unwrap_or_else(|| "—".into());
            // The crown CSS colours only ok | warn | error; a chip with no reading stays quiet.
            let (class, word) = if is_power {
                if watts.is_some() { ("ok ", "measured") } else { ("", "no reading") }
            } else {
                match block.get(field).and_then(Value::as_str) {
                    Some("Running" | "running" | "up" | "connected" | "online") => ("ok ", "connected"),
                    Some("partial" | "needs-login") => ("warn ", "partial"),
                    Some("Stopped" | "stopped" | "down" | "disconnected" | "offline") => ("error ", "disconnected"),
                    _ => ("", "no reading"),
                }
            };
            let suffix = if is_power { "power" } else { id };
            rows.push(Indicator { id: id.into(), class_name: format!("indicator {class}{suffix}-indicator"),
                label: if is_power { format!("{title}: {reading} W") } else { format!("{title}: {word}") },
                icon_path: icon.into(), is_power, reading });
        }
        Ok((rows, InternetObservation::from_sample(&value).ok(), System::from_sample(&value), Memory::from_sample(&value)))
    }.await;
    // A refused or failed door reads as an empty state, never as stale chips
    // (pali:workflow-coronatio-indicator-caduceus-door-tablet IndicatorRead).
    let (rows, internet, system, memory) = result.unwrap_or_else(|_| (Vec::new(), None, System::unavailable(), Memory::default()));
    (read, rows, internet, system, memory)
}
async fn portals(client: &Client, seat: &Result<Seat, String>) -> Section<Portal> {
    let result = async {
        let value = client.post_read(caduceus::PORTALS, Some(serde_json::json!({}))).await?; accept(seat, &value, caduceus::PORTALS)?;
        let entries: Vec<PortalEntry> = serde_json::from_value(value.get("entries").cloned().unwrap_or(Value::Null))
            .map_err(|_| "caduceus-portals-entries-invalid")?;
        let rows: Vec<_> = entries.into_iter().map(Portal::from_entry).collect();
        Ok::<_, String>(Section { available: true, empty: rows.is_empty(), signal: String::new(), summary: "Portals".into(), rows })
    }.await;
    result.unwrap_or_else(Section::unavailable)
}
async fn forge(client: &Client, seat: &Seat) -> Forge {
    let result = async {
        let value = client.get(caduceus::FORGE).await?;
        seat.accepts_reply(&value, caduceus::FORGE)?;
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

async fn woodpecker(client: &Client) -> Woodpecker {
    let result = async {
        let value = client.get(caduceus::WOODPECKER_AGENT).await.map_err(|_| "caduceus-woodpecker-unavailable")?;
        if !caduceus::reply_schema_matches(&value, caduceus::WOODPECKER_AGENT) {
            return Err("caduceus-woodpecker-schema-foreign");
        }
        let token_present = value.get("token_present").and_then(Value::as_bool).ok_or("caduceus-woodpecker-invalid")?;
        let unit_active = value.get("unit_active").and_then(Value::as_bool).ok_or("caduceus-woodpecker-invalid")?;
        let summary = match (token_present, unit_active) {
            (true, true) => "Token saved; local build helper is running. Check Last contact in Woodpecker to confirm registration.",
            (true, false) => "Token saved; local build helper is not running.",
            (false, _) => "Not set",
        };
        Ok::<_, &str>(Woodpecker { token_present: Some(token_present), unit_active: Some(unit_active), summary: summary.into() })
    }.await;
    result.unwrap_or_else(|_| Woodpecker::unavailable())
}

async fn retry_seat(client: &Client, seat: &mut Result<Seat, String>, schema: &'static str, due: bool) {
    if due && seat.is_err() { *seat = client.seat(schema).await; }
}

pub async fn collect(machine: Arc<Machine>) {
    let client = &machine.client;
    let (mut doors_seat, mut alive_seat, mut portals_seat, mut stats_seat, _, _, mut notifications_seat) = tokio::join!(
        client.seat(caduceus::DOORS_SCHEMA), client.seat(caduceus::ALIVE_SCHEMA),
        client.seat(caduceus::PORTALS_SCHEMA), client.seat(caduceus::STATS_SCHEMA),
        machine.forge_token_seat(), machine.forge_seat(), client.seat(caduceus::NOTIFICATIONS_SCHEMA),
    );
    let mut capability = StatsCapability::default();
    let mut last_alive: Option<Instant> = None;
    let mut last_common: Option<Instant> = None;
    let mut last_seats = Instant::now();
    loop {
        let active = machine.viewers.load(Ordering::SeqCst) > 0;
        let forced = machine.refresh.swap(false, Ordering::SeqCst);
        let notifications_forced = machine.notifications_refresh.swap(false, Ordering::SeqCst);
        let indicators_forced = machine.indicators_refresh.swap(false, Ordering::SeqCst);
        let forge_due = machine.forge_refresh.swap(false, Ordering::SeqCst);
        let woodpecker_forced = machine.woodpecker_refresh.swap(false, Ordering::SeqCst);
        let common_due = forced || last_common.is_none_or(|t| active && t.elapsed() >= COMMON_PERIOD);
        let notifications_due = common_due || notifications_forced;
        let indicators_due = common_due || indicators_forced;
        let woodpecker_due = woodpecker_forced || (active && common_due);
        let alive_due = active && last_alive.is_none_or(|t| t.elapsed() >= machine.poll);

        if !(notifications_due || indicators_due || woodpecker_due || alive_due || forge_due
            || (!active && last_alive.is_some())) {
            if active {
                let alive_in = machine.poll.saturating_sub(last_alive.expect("alive not due").elapsed());
                let common_in = COMMON_PERIOD.saturating_sub(last_common.expect("common not due").elapsed());
                tokio::select! {
                    _ = machine.activity.notified() => {},
                    _ = tokio::time::sleep(alive_in.min(common_in)) => {},
                }
            } else {
                machine.activity.notified().await;
            }
            continue;
        }

        let retry = active && last_seats.elapsed() >= SEAT_RETRY;
        if retry { last_seats = Instant::now(); }
        // One pulse runs to completion. A membership change wakes the wait,
        // never cancels the other reads or creates a second producer.
        let (notices, portal_rows, chips, worker, hermes, forge_posture) = tokio::join!(
            async {
                if !notifications_due { return None; }
                retry_seat(client, &mut notifications_seat, caduceus::NOTIFICATIONS_SCHEMA, true).await;
                Some(crate::notifications::read(client, &notifications_seat).await)
            },
            async {
                retry_seat(client, &mut portals_seat, caduceus::PORTALS_SCHEMA, retry).await;
                if !common_due { return None; }
                Some(portals(client, &portals_seat).await)
            },
            async {
                tokio::join!(
                    retry_seat(client, &mut doors_seat, caduceus::DOORS_SCHEMA, !capability.present && retry),
                    retry_seat(client, &mut stats_seat, caduceus::STATS_SCHEMA, retry),
                );
                if !indicators_due || !(capability.present || capability.probe_due()) { return None; }
                Some(indicators(&machine, &mut capability, &doors_seat, &stats_seat).await)
            },
            async {
                if !woodpecker_due { return None; }
                let read = machine.woodpecker_reads.next();
                Some((read, woodpecker(client).await))
            },
            async {
                retry_seat(client, &mut alive_seat, caduceus::ALIVE_SCHEMA, retry).await;
                if !alive_due { return None; }
                let observation = alive(client, &alive_seat).await;
                Some((Instant::now(), observation))
            },
            async {
                // Demand only, never part of timed collection.
                if !forge_due { return None; }
                let read = machine.forge_reads.next();
                Some((read, machine.read_forge().await))
            },
        );

        let active = machine.viewers.load(Ordering::SeqCst) > 0;
        if notices.is_none() && portal_rows.is_none() && chips.is_none() && worker.is_none()
            && hermes.is_none() && forge_posture.is_none() && (active || last_alive.is_none()) {
            continue;
        }
        let mut next = (*machine.snapshot()).clone();
        if let Some(notices) = notices { next.notifications = notices; }
        if let Some(portals) = portal_rows { next.portals = portals; }
        let mut internet_read = None;
        if let Some((read, rows, internet, system, memory)) = chips {
            (next.indicators, next.internet, next.system, next.memory) = (rows, internet, system, memory);
            internet_read = Some(read);
        }
        let woodpecker_read = worker.map(|(read, posture)| { next.woodpecker = posture; read });
        let forge_read = forge_posture.map(|(read, posture)| { next.forge = posture; read });
        if !active {
            next.alive = Alive::unavailable("waiting-for-viewer");
            last_alive = None;
        } else if let Some((observed, hermes)) = hermes {
            next.alive = hermes;
            last_alive = Some(observed);
            machine.retry_secrets();
        }
        machine.publish(next, internet_read, forge_read, woodpecker_read);
        if common_due { last_common = Some(Instant::now()); }
    }
}
