use reqwest::{header::HeaderMap, Method, StatusCode, Url};
use serde_json::Value;
use std::{sync::{Arc, Mutex, OnceLock}, time::Duration};
use tokio::sync::Semaphore;
use crate::config::CaduceusTarget;

pub const ALIVE: &str = "/api/v1/appliance/hermes-agent-processes/status-the-live-hermes-agent-count-by-proc-scan";
pub const WOODPECKER_AGENT: &str = "/api/v1/woodpecker/agent";
pub const WOODPECKER_AGENT_TOKEN: &str = "/api/v1/woodpecker/agent-token";
pub const MANUAL_PAGES: &str = "/api/v1/appliance/appliance-docs/list-every-manual-page-with-its-reading-address";
pub const PORTALS: &str = "/api/v1/appliance/portal-registry/list-every-portal-entry-from-the-household-config";
pub const PORTAL_ADD: &str = "/api/v1/appliance/portal-registry/add-one-new-portal-entry-from-an-entry-body-refusing-an-existing-one";
pub const PORTAL_REMOVE: &str = "/api/v1/appliance/portal-registry/remove-one-portal-entry-by-its-slug";
pub const RESTARTABLE: &str = "/api/v1/appliance/restartable";
pub const RESTART_ONE_LISTED: &str = "/api/v1/appliance/restartable-services/restart-one-listed-face-or-guest-service-by-its-restartable-name";
pub const STATS: &str = "/api/v1/appliance/appliance-stats-sampler/read-the-latest-appliance-stats-sample-with-model-lanes-and-last-update-check";
pub const STATS_HISTORY: &str = "/api/v1/appliance/appliance-stats-sampler/list-the-appliance-stats-history-samples-by-tier-and-time-window";
pub const DOORS: &str = "/api/v1/appliance/caduceus-doors/read-the-door-route-list-of-the-active-profile";
pub const SCHEMA: &str = "/api/v1/appliance/caduceus-schema-registry/read-one-schema-seat-by-its-id";
pub const FORGE: &str = "/api/v1/thyrsus/forge";
pub const FORGE_TOKEN: &str = "/api/v1/thyrsus/forge-token";
pub const KEYMAN_SECRET: &str = "/api/v1/storage/keyman-vault/set-a-named-value-into-the-keyman-vault-with-an-optional-about-note";
pub const KEYMAN_SECRET_DELETE: &str = "/api/v1/storage/keyman-vault/delete-a-user-managed-key-from-the-keyman-vault-and-secrets-register";
pub const ADMIN_PASSWORD: &str = "/api/v1/storage/keyman-vault/set-the-keyman-admin-password-from-an-old-password-to-a-new-password";
pub const FLIP_BREAKER: &str = "/api/v1/storage/keyman-vault/evict-the-factory-skeleton-key-and-flip-the-ownership-breaker";
pub const NOTIFICATIONS: &str = "/api/v1/appliance/household-notification-ledger/list-the-pending-household-notifications-by-reading-the-ledger-or-asking-the-gateway";
pub const RUYI_ROAD: &str = "/api/v1/network/ruyi-road-relay/update-one-ruyi-seat-now-by-its-mac-with-its-own-administrative-pin";
pub const PAIR_YES: &str = "/api/v1/storage/backup-box-pairing/admit-the-homeserver-ask-to-hold-a-backup-drive-on-this-box-checking-the-drive-first";
pub const BACKUP_DRIVE_UNLOCK: &str = "/api/v1/storage/backup/drive/unlock";
pub const BACKUP_DRIVE_EJECT: &str = "/api/v1/storage/backup/drive/eject";
pub const DRIVE_ADD: &str = "/api/v1/storage/drive/add";
pub const DRIVE_REMOVE: &str = "/api/v1/storage/drive/remove";
pub const DISK_CENSUS: &str = "/api/v1/storage/disk-census/read-the-filtered-block-device-census-of-this-body-with-its-space-usage";
pub const DISK_HEALTH: &str = "/api/v1/storage/disk/health";
pub const DISK_WIPE: &str = "/api/v1/storage/disk/wipe";
pub const BACKUP_DRIVE_FORMAT: &str = "/api/v1/storage/backup/drive/format";
pub const BACKUP_DRIVE_SYNC: &str = "/api/v1/storage/backup/drive/sync";
pub const SKELETON_VERIFY: &str = "/api/v1/storage/vault/skeleton/verify";
pub const BACKUP_DRIVE_VERIFY: &str = "/api/v1/storage/backup/drive/verify-legitimacy";
pub const BACKUP_BOX_SYNC_LINK: &str = "/api/v1/storage/backup/box-sync/link";
pub const BACKUP_LOCAL_FOLDERS: &str = "/api/v1/storage/backup/local-folders/list";
pub const BOX_SYNC_FOLDERS: &str = "/api/v1/storage/backup/box-sync/folders";
pub const BOX_SYNC_PUSH: &str = "/api/v1/storage/backup/box-sync/push";
pub const BOX_SYNC_LAST_COPY: &str = "/api/v1/storage/backup/box-sync/last-copy";
pub const EXOUSIA_VERIFY: &str = "/api/v1/exousia/verify";
pub const INTERACTABLES_LIST: &str = "/api/v1/appliance/harmonia-pending-interactables/list-every-pending-harmonia-interactable";
pub const INTERACTABLES_RUN: &str = "/api/v1/appliance/harmonia-pending-interactables/run-one-pending-harmonia-interactable-by-its-id";
pub const INTERACTABLES_SILENCE: &str = "/api/v1/appliance/harmonia-pending-interactables/set-one-harmonia-interactable-silenced-on-by-its-id";
pub const INTERACTABLES_UNSILENCE: &str = "/api/v1/appliance/harmonia-pending-interactables/set-one-harmonia-interactable-silenced-off-by-its-id";
pub const UPDATE_STATUS: &str = "/api/v1/appliance/harmonia-update-engine/read-the-harmonia-update-profile-state-and-route-presence";
pub const UPDATE_HISTORY: &str = "/api/v1/appliance/harmonia-update-engine/list-every-harmonia-update-history-entry";
pub const UPDATE_HEADLINE: &str = "/api/v1/appliance/harmonia-update-engine/read-the-update-headline-from-the-pending-interactable-files-and-the-last-run";
pub const UPDATE_POSTURE: &str = "/api/v1/update/posture";
pub const UPDATE_SERVICE_STATUS: &str = "/api/v1/update/service/status";
pub const UPDATE_NOW: &str = "/api/v1/appliance/harmonia-update-engine/converge-this-appliance-to-the-latest-harmonia-sources-now";
pub const UPDATE_CHECK: &str = "/api/v1/appliance/harmonia-update-engine/verify-whether-a-harmonia-update-is-available-and-record-the-check";
pub const UPDATE_MODULES: &str = "/api/v1/appliance/harmonia-module-profile/list-all-modules-with-enabled-state-and-metadata";
pub const UPDATE_MODULE_SET: &str = "/api/v1/appliance/harmonia-module-profile/set-one-module-enabled-state-by-its-id";
pub const UPDATE_SERVICE_TOGGLE: &str = "/api/v1/update/service/toggle";
pub const UPDATE_MODULE_MODE_READ: &str = "/api/v1/update/module-mode/read";
pub const UPDATE_MODULE_MODE_SET: &str = "/api/v1/update/module-mode/set";
pub const UPDATE_SCHEDULE: &str = "/api/v1/update/schedule";
pub const GATE_STATUS: &str = "/api/v1/appliance/exousia-attendance/status-vault-unlock-and-pin-required-in-one-read";
pub const SUDO_MODE: &str = "/api/v1/access/sudo/mode";
pub const PIN_REQUIRED_SET: &str = "/api/v1/appliance/exousia-attendance/set-the-pin-required-flag-by-its-pin-required";
pub const EXOUSIA_OPEN: &str = "/api/v1/appliance/exousia-attendance/open-one-attendance-for-one-document-by-its-pin-and-document-id";
pub const EXOUSIA_VALIDATE: &str = "/api/v1/appliance/exousia-attendance/validate-the-current-exousia-attendance-without-touching-it";
pub const HYALOS_LIST: &str = "/api/v1/appliance/hyalos-appliance-log/list-one-page-of-the-appliance-log-by-its-offset-and-limit";
pub const HYALOS_LEVEL_READ: &str = "/api/v1/appliance/hyalos-appliance-log/read-the-appliance-log-level";
pub const HYALOS_LEVEL_SET: &str = "/api/v1/appliance/hyalos-appliance-log/set-the-appliance-log-level";
pub const HYALOS_CLEAR: &str = "/api/v1/appliance/hyalos-appliance-log/clear-the-appliance-log-all-or-by-kind-and-verb";
pub const HYALOS_REFLECT: &str = "/api/v1/appliance/hyalos-appliance-log/add-one-reflection-deed-to-the-appliance-log-by-offering-it";
pub const ADMIN_PIN_CHANGE: &str = "/api/v1/appliance/exousia-attendance/change-the-household-pin-under-the-current-exousia-attendance";
pub const ATTENDANCE_LIMIT: &str = "/api/v1/appliance/exousia-attendance/read-the-attendance-inactivity-limit-in-seconds";
pub const VAULT_UNLOCK_NAMED: &str = "/api/v1/storage/vault-unlock/open-the-vault-by-its-passphrase-and-mount-it";
pub const VAULT_AUTO_UNLOCK: &str = "/api/v1/storage/vault-unlock/set-vault-auto-unlock-posture-on-or-off";
pub const LOCAL_AI_CARD: &str = "/api/v1/local-ai/card";
pub const LOCAL_AI_LIBRARY: &str = "/api/v1/local-ai/library";
pub const LOCAL_AI_MEMORY: &str = "/api/v1/local-ai/memory";
pub const LOCAL_AI_CONFIG: &str = "/api/v1/appliance/household-config/read-one-public-household-config-value-by-its-path";
pub const POWER_REBOOT: &str = "/api/v1/appliance/power/reboot";
pub const POWER_POWEROFF: &str = "/api/v1/appliance/power/poweroff";
pub const POWER_CALIBRATION_SET: &str = "/api/v1/appliance/power-calibration/set-the-power-calibration-factor-by-its-value";
pub const POWER_CALIBRATION_RESET: &str = "/api/v1/appliance/power-calibration/reset-the-power-calibration-factor-to-the-processor-default";
pub const SECRETS_REGISTER: &str = LOCAL_AI_CONFIG;
pub const LOCAL_AI_SLOT: &str = "/api/v1/local-ai/slot";
pub const LOCAL_AI_NAP: &str = "/api/v1/local-ai/nap";
pub const LOCAL_AI_SCHEMA: &str = "appliance.local_ai.v1";
pub const WIFI_RADIO_READ: &str = "/api/v1/network/networkmanager-wifi/read-the-wifi-radio-posture-present-and-enabled";
pub const WIFI_RADIO_ON: &str = "/api/v1/network/networkmanager-wifi/set-the-wifi-radio-on";
pub const WIFI_RADIO_OFF: &str = "/api/v1/network/networkmanager-wifi/set-the-wifi-radio-off";
pub const WIFI_STATUS: &str = "/api/v1/network/networkmanager-wifi/status-the-wifi-link-of-this-seat";
pub const WIFI_SCAN: &str = "/api/v1/network/networkmanager-wifi/list-the-visible-wifi-networks-from-a-radio-scan";
pub const WIFI_SAVED: &str = "/api/v1/network/networkmanager-wifi/list-the-saved-wifi-connections-by-name-uuid-and-type";
pub const WIFI_CONNECT: &str = "/api/v1/network/networkmanager-wifi/connect-the-wifi-network-named-by-its-ssid-with-an-optional-password";
pub const WIFI_DISCONNECT: &str = "/api/v1/network/networkmanager-device/disconnect-one-network-device-by-its-interface-name";
pub const WIFI_FORGET: &str = "/api/v1/network/networkmanager-wifi/remove-one-saved-wifi-connection-by-its-uuid";
pub const BLUETOOTH_RADIO_READ: &str = "/api/v1/network/bluetooth-radio/read-the-bluetooth-radio-posture-present-and-enabled";
pub const BLUETOOTH_RADIO_ON: &str = "/api/v1/network/bluetooth-radio/set-the-bluetooth-radio-on";
pub const BLUETOOTH_RADIO_OFF: &str = "/api/v1/network/bluetooth-radio/set-the-bluetooth-radio-off";
pub const GIT_IDENTITY_READ: &str = "/api/v1/hermes/git-identity/read-the-git-author-name-and-email-for-hermes-and-owner";
pub const GIT_IDENTITY_SET: &str = "/api/v1/hermes/git-identity/set-the-git-author-name-and-email-for-hermes-and-owner";
pub const HERMES_MATRIX_READ: &str = "/api/v1/hermes/matrix/read-hermes-matrix-connection";
pub const HERMES_MATRIX_CONNECT: &str = "/api/v1/hermes/matrix/connect-hermes-to-matrix-homeserver";
pub const HERMES_LOCAL_BRAIN_READ: &str = "/api/v1/hermes/model/read-hermes-local-brain";
pub const HERMES_LOCAL_BRAIN_SET: &str = "/api/v1/hermes/model/set-hermes-local-brain";
pub const HERMES_CHECKIN_SCHEDULE: &str = "/api/v1/hermes/checkin/schedule";
pub const HERMES_KANBAN_MANAGER: &str = "/api/v1/hermes/kanban/manager";
pub const HERMES_ASSISTANT_STATUS: &str = "/api/v1/hermes/assistant/status";
pub const BANDWIDTH_MEASURE: &str = "/api/v1/network/seat-bandwidth/capture-a-speedtest-of-download-upload-and-latency-from-this-seat";
pub const BACKUP_DRIVE_CARD: &str = "/api/v1/storage/backup/drive/card";
pub const RUYI_SEAT: &str = "/api/v1/ruyi?seat=1";
pub const NOTIFICATION_HIDE: &str = "/api/v1/appliance/household-notification-ledger/set-one-household-notification-hidden-on-by-its-id";
pub const NOTIFICATION_UNHIDE: &str = "/api/v1/appliance/household-notification-ledger/set-one-household-notification-hidden-off-by-its-id";
pub const NOTIFICATION_ACCEPT: &str = "/api/v1/appliance/household-notification-ledger/admit-one-house-link-up-notification-by-its-id";
pub const SUNSHINE_STATUS: &str = "/api/v1/screen/sunshine-status";
pub const SUNSHINE_PAIR: &str = "/api/v1/screen/sunshine-pair";
pub const SUNSHINE_UNPAIR: &str = "/api/v1/screen/sunshine-unpair";

const MAX_REPLY: usize = 4 * 1024 * 1024;
const STAFF_RECEIPT_SCHEMA: &str = "caduceus.staff.receipt.v1";
const FAST_TIMEOUT: Duration = Duration::from_secs(4);
const LONG_TIMEOUT_THRESHOLD: Duration = Duration::from_secs(10);
const SLOT_WAIT: Duration = Duration::from_millis(350);

pub fn declared_secret_door(candidate: &str) -> Option<&'static str> {
    static PATHS: OnceLock<Vec<String>> = OnceLock::new();
    PATHS.get_or_init(|| {
        let surface: Value = serde_json::from_str(include_str!("ui/face-surface.json"))
            .expect("compiled face surface JSON");
        let caduceus = &surface["caduceus"];
        let wire_paths = caduceus["wire_paths"].as_array().expect("compiled wire paths");
        caduceus["secret_doors"].as_array().expect("compiled secret doors").iter()
            .map(|door| door.as_str().expect("compiled secret door"))
            .filter(|door| wire_paths.iter().any(|path| path.as_str() == Some(*door)))
            .map(str::to_owned).collect()
    }).iter().map(String::as_str).find(|path| *path == candidate)
}

// Request-scoped buffers under Noesis's control; never implement Debug.
pub struct Secret(pub Vec<u8>);

impl Secret {
    pub fn json(value: &impl serde::Serialize, capacity: usize) -> Self {
        // Callers size for worst-case JSON escaping to avoid reallocating plaintext.
        let mut secret = Self(Vec::with_capacity(capacity));
        serde_json::to_writer(&mut secret.0, value).expect("serialize credential request");
        secret
    }

    pub fn from_json_object<T: serde::de::DeserializeOwned>(body: &[u8]) -> Option<T> {
        (body.iter().find(|byte| !byte.is_ascii_whitespace()) == Some(&b'{'))
            .then(|| serde_json::from_slice(body).ok()).flatten()
    }

    pub fn present_string<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<Self>, D::Error> {
        serde::Deserialize::deserialize(input).map(Some)
    }

    pub fn as_str(&self) -> &str {
        std::str::from_utf8(self.as_ref()).expect("deserialized JSON string")
    }
}

impl<'de> serde::Deserialize<'de> for Secret {
    fn deserialize<D: serde::Deserializer<'de>>(input: D) -> Result<Self, D::Error> {
        <String as serde::Deserialize>::deserialize(input).map(|text| Self(text.into_bytes()))
    }
}

impl AsRef<[u8]> for Secret {
    fn as_ref(&self) -> &[u8] { &self.0 }
}

impl Drop for Secret {
    fn drop(&mut self) {
        for byte in &mut self.0 { unsafe { std::ptr::write_volatile(byte, 0) }; }
    }
}

#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    base: Url,
    is_uds: bool,
    fast_slots: Arc<Semaphore>,
    long_slots: Arc<Semaphore>,
    transport_failure: Arc<Mutex<Option<TransportFailure>>>,
}

struct TransportFailure {
    key: (&'static str, &'static str),
    suppressed: u64,
}

pub struct Reply {
    pub status: StatusCode,
    pub bytes: Vec<u8>,
    pub content_type: String,
}

impl Reply {
    pub fn json(&self) -> Result<Value, String> {
        let value: Value = serde_json::from_slice(&self.bytes)
            .map_err(|_| "caduceus-json-unavailable".to_owned())?;
        if !self.status.is_success() || value.get("ok").and_then(Value::as_bool) == Some(false)
            || value.get("converged").and_then(Value::as_bool) == Some(false) {
            return Err(signal(&value, "caduceus-http-not-ok"));
        }
        Ok(value)
    }
}

fn first_missing_signal_field(value: &Value) -> Option<&Value> {
    // Select by key presence before interpreting null, type, or sentinels.
    value.get("first_missing_signal").or_else(|| value.get("firstMissingSignal"))
}

fn named_signal(signal: &str) -> bool {
    !matches!(signal, "" | "none")
}

pub(crate) fn first_missing_signal(value: &Value) -> Option<&str> {
    first_missing_signal_field(value)?.as_str().filter(|s| named_signal(s))
}

pub(crate) fn receipt_signal_with_diagnostic<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a str> {
    let signal = first_missing_signal(value);
    // An explicit canonical value supersedes the older diagnostic chain.
    if value.get("first_missing_signal").is_some() {
        return signal;
    }
    signal.or_else(|| keys.iter().filter_map(|key| value.get(key).and_then(Value::as_str))
        .find(|s| named_signal(s)))
}

// Typed readers keep possibly sensitive signal strings in zeroizing buffers.
// Missing and present-null must remain distinct until the spelling is selected.
#[derive(Default)]
pub(crate) enum SecretReceiptSignal {
    #[default]
    Missing,
    Present(Option<Secret>),
}

impl<'de> serde::Deserialize<'de> for SecretReceiptSignal {
    fn deserialize<D: serde::Deserializer<'de>>(input: D) -> Result<Self, D::Error> {
        serde::Deserialize::deserialize(input).map(Self::Present)
    }
}

impl SecretReceiptSignal {
    pub(crate) fn resolve<'a>(&'a self, legacy: &'a Self, diagnostic: Option<&'a Secret>) -> Option<&'a [u8]> {
        let named = |value: &'a Secret| named_signal(value.as_str()).then(|| value.as_ref());
        if let Self::Present(value) = self {
            return value.as_ref().and_then(named);
        }
        let legacy_signal = match legacy {
            Self::Present(value) => value.as_ref().and_then(named),
            Self::Missing => None,
        };
        legacy_signal.or_else(|| diagnostic.and_then(named))
    }
}

pub fn signal(value: &Value, fallback: &str) -> String {
    value.as_str().filter(|s| named_signal(s))
        .or_else(|| receipt_signal_with_diagnostic(value, &["signal", "error"]))
        .unwrap_or(fallback).chars().take(160).collect()
}

pub fn reply_schema_matches(value: &Value, path: &str) -> bool {
    let schema = value.get("schema").and_then(Value::as_str);
    if schema != Some(STAFF_RECEIPT_SCHEMA) { return false; }

    let Some(path) = path.strip_prefix("/api/v1/") else { return false; };
    let (noun, verb) = path.rsplit_once('/').unwrap_or((path, ""));
    value.pointer("/stop/noun").and_then(Value::as_str) == Some(noun)
        && value.pointer("/stop/verb").and_then(Value::as_str) == Some(verb)
}

fn request_timeout(path: &str) -> Duration {
    Duration::from_secs(match path {
        INTERACTABLES_RUN => 180,
        INTERACTABLES_SILENCE | INTERACTABLES_UNSILENCE => 30,
        WIFI_SCAN | WIFI_CONNECT | BACKUP_DRIVE_VERIFY | BACKUP_BOX_SYNC_LINK => 30,
        WIFI_DISCONNECT | WIFI_FORGET | SKELETON_VERIFY | HERMES_LOCAL_BRAIN_SET | HERMES_CHECKIN_SCHEDULE => 20,
        VAULT_UNLOCK_NAMED | BOX_SYNC_PUSH => 600,
        BANDWIDTH_MEASURE | UPDATE_CHECK => 120,
        RUYI_ROAD | UPDATE_NOW => 8,
        PAIR_YES => 180,
        BACKUP_DRIVE_UNLOCK | BACKUP_DRIVE_EJECT | DRIVE_ADD | DRIVE_REMOVE => 60,
        DISK_HEALTH => 65,
        DISK_WIPE | HERMES_KANBAN_MANAGER => 125,
        BACKUP_DRIVE_FORMAT => 185,
        BACKUP_DRIVE_SYNC => 305,
        KEYMAN_SECRET_DELETE => 62,
        ADMIN_PASSWORD | FLIP_BREAKER => 310,
        ADMIN_PIN_CHANGE => 15,
        HYALOS_LEVEL_READ => 1,
        HYALOS_CLEAR => 30,
        // Sunshine status can check service activity and make two sequential local HTTPS reads.
        HERMES_MATRIX_READ | SUNSHINE_STATUS | SUNSHINE_PAIR | SUNSHINE_UNPAIR => 15,
        HERMES_MATRIX_CONNECT => 240,
        _ => return FAST_TIMEOUT,
    })
}

impl Client {
    pub fn new(target: &CaduceusTarget) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let builder = reqwest::Client::builder().no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(2)).timeout(FAST_TIMEOUT);
        let (builder, base, is_uds) = match target {
            CaduceusTarget::Unix(path) => (builder.unix_socket(path.as_path()), Url::parse("http://127.0.0.1/")?, true),
            CaduceusTarget::Http(origin) => {
                let base = Url::parse(origin)?;
                if !matches!(base.scheme(), "http" | "https") || base.host_str().is_none()
                    || !base.username().is_empty() || base.password().is_some()
                    || base.path() != "/" || base.query().is_some() || base.fragment().is_some() {
                    return Err("NOESIS_CADUCEUS_URL must be a Caduceus HTTP origin".into());
                }
                (builder, base, false)
            }
        };
        let http = builder.build()?;
        Ok(Self { http, base, is_uds,
            fast_slots: Arc::new(Semaphore::new(16)),
            long_slots: Arc::new(Semaphore::new(4)),
            transport_failure: Arc::default(),
        })
    }

    // reqwest's error display can include a URL; log only fixed diagnostic labels.
    fn transport_error(&self, err: reqwest::Error, phase: &'static str, signal: &str) -> String {
        let cause = if err.is_timeout() { "timeout" } else if err.is_connect() { "unreachable" } else { "transport-failure" };
        let key = (phase, cause);
        let mut failure = self.transport_failure.lock().unwrap_or_else(|err| err.into_inner());
        crate::faults::admit("transport", crate::faults::FaultKind::CaduceusTransport, phase, "caduceus", "failed", cause);
        match failure.as_mut() {
            Some(last) if last.key == key => last.suppressed = last.suppressed.saturating_add(1),
            last => {
                // Keep the total across cause changes until a complete reply arrives.
                let suppressed = last.map_or(0, |last| last.suppressed);
                *failure = Some(TransportFailure { key, suppressed });
                eprintln!("noesis target=caduceus phase={phase} outcome=failed signal={cause}");
            }
        }
        signal.to_owned()
    }

    fn transport_recovered(&self) {
        let mut failure = self.transport_failure.lock().unwrap_or_else(|err| err.into_inner());
        if let Some(TransportFailure { suppressed, .. }) = failure.take() {
            crate::faults::recovered("transport");
            eprintln!("noesis target=caduceus phase=send outcome=recovered suppressed={suppressed}");
        }
    }

    pub async fn request(&self, method: Method, path: &str, body: Option<Vec<u8>>, headers: &HeaderMap)
        -> Result<Reply, String> {
        self.send(method, path, body.map(reqwest::Body::from), headers).await
    }

    pub async fn reflect_hyalos_best_effort(&self, body: Value) {
        let Ok(url) = self.base.join(HYALOS_REFLECT) else { return; };
        let local = self.is_uds || url.host_str().is_some_and(|host| {
            host.trim_matches(['[', ']']).parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback())
        });
        if !local { return; }
        let Ok(bytes) = serde_json::to_vec(&body) else { return; };
        if bytes.len() >= 1024 { return; }
        // Deliberately bypass ordinary transport error/recovery reporting and slot queues.
        let _ = self.http.post(url).timeout(Duration::from_secs(2))
            .header("content-type", "application/json").body(bytes).send().await;
    }

    pub async fn post_secret(&self, path: &'static str, body: Secret, headers: &HeaderMap) -> Result<Reply, String> {
        // Keep the box-sync link's existing bodyless request for empty submissions.
        if path == BACKUP_BOX_SYNC_LINK && body.0.is_empty() {
            return self.send(Method::POST, path, None, headers).await;
        }
        let body = axum::body::Bytes::from_owner(body);
        self.send(Method::POST, path, Some(body.into()), headers).await
    }

    async fn send(&self, method: Method, path: &str, body: Option<reqwest::Body>, headers: &HeaderMap)
        -> Result<Reply, String> {
        // Only source-named Caduceus paths are supplied by the callers. Never a tile URL.
        let url = self.base.join(path).map_err(|_| "caduceus-path-invalid".to_owned())?;
        if url.origin() != self.base.origin() { return Err("caduceus-origin-mismatch".into()); }
        if path == EXOUSIA_OPEN && !self.is_uds && (url.scheme() != "http" || !url.host_str().and_then(|host| host.parse::<std::net::IpAddr>().ok()).is_some_and(|ip| ip.is_loopback())) {
            return Err("caduceus-attendance-loopback-required".into());
        }
        let timeout = request_timeout(path);
        let slots = if timeout > LONG_TIMEOUT_THRESHOLD { &self.long_slots } else { &self.fast_slots };
        let _slot = tokio::time::timeout(SLOT_WAIT, slots.acquire()).await
            .ok().and_then(Result::ok).ok_or_else(|| "caduceus-busy".to_owned())?;
        let mut request = self.http.request(method, url).timeout(timeout);
        for name in ["x-caduceus-attendance", "x-caduceus-document"] {
            if let Some(value) = headers.get(name) { request = request.header(name, value); }
        }
        if let Some(body) = body { request = request.header("content-type", "application/json").body(body); }
        let mut response = request.send().await.map_err(|err| self.transport_error(err, "send", "caduceus-unreachable"))?;
        let status = response.status();
        let content_type = response.headers().get("content-type").and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream").to_owned();
        if response.content_length().is_some_and(|n| n > MAX_REPLY as u64) {
            return Err("caduceus-reply-too-large".into());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|err| self.transport_error(err, "read", "caduceus-read-failed"))? {
            if bytes.len().saturating_add(chunk.len()) > MAX_REPLY { return Err("caduceus-reply-too-large".into()); }
            bytes.extend_from_slice(&chunk);
        }
        self.transport_recovered();
        Ok(Reply { status, bytes, content_type })
    }

    pub async fn get(&self, path: &str) -> Result<Value, String> {
        self.request(Method::GET, path, None, &HeaderMap::new()).await?.json()
    }

    pub async fn post_read(&self, path: &str, body: Option<Value>) -> Result<Value, String> {
        self.post_read_reply(path, body).await?.json()
    }

    // Receipt relays need the original HTTP status and bytes, including refusals.
    pub async fn post_read_reply(&self, path: &str, body: Option<Value>) -> Result<Reply, String> {
        self.request(Method::POST, path, body.map(|value| value.to_string().into_bytes()), &HeaderMap::new()).await
    }

    pub async fn seat_value(&self, id: &'static str) -> Result<Value, String> {
        let reply = self.post_read(SCHEMA, Some(serde_json::json!({"id": id}))).await?;
        let value = reply.get("seat").filter(|seat| seat.is_object())
            .ok_or_else(|| format!("caduceus-schema-seat-foreign:{id}"))?;
        if value.get("schema").and_then(Value::as_str) != Some(id) {
            return Err(format!("caduceus-schema-seat-foreign:{id}"));
        }
        Ok(value.clone())
    }
}
