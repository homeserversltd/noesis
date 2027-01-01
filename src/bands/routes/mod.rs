mod admin;
mod sunshine;
mod backups;
mod common;
mod gate;
mod memory;
mod network;
mod portals;
mod secrets;
mod shell;
mod system;
mod updates;

use crate::{caduceus, ui, living::Machine};
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, State},
    http::{header, HeaderMap},
    routing::{get, post, put},
    Router,
    middleware,
};
use std::sync::Arc;
use gate::{admin_entry, stage_guard, vault_unlock, attendance_open};
use shell::{index, asset, portal_image, health, state, events};
use system::{
    restartable, restart_listed, power_reboot, power_shutdown, speed_test, indicator_panels,
    power_history, power_calibration, power_calibration_reset,
};
use updates::{
    interactables, update_read, update_now, update_check, update_module_set,
    update_service_toggle, update_module_mode_read, update_module_mode_set, update_schedule, interactable_action,
    update_mode_guide,
};
use backups::{
    drive_census, drive_add, drive_remove, drive_health, drive_wipe, drive_sync, drive_unlock,
    drive_eject, drive_format, drive_skeleton_verify, backup_drive_card, backup_drive_verify,
    backup_drive_eject, backup_drive_unlock, backup_last_copy, backup_post,
};
use memory::{
    memory_hermes_checkin_read, memory_hermes_checkin_set,
    memory_hermes_kanban_manager_read, memory_hermes_kanban_manager_set,
    memory_hermes_local_brain_read, memory_hermes_local_brain_set, memory_read, memory_slot,
    memory_nap, memory_nap_toggle, nap_guide,
};
use admin::{
    pin_required_write, git_identity_read, git_identity_write, hermes_matrix_read,
    hermes_matrix_connect, admin_password_write, admin_pin_write, hermes_matrix_explain,
    sudo_mode_read, sudo_mode_write, ssh_status, ssh_service_write, ssh_password_write,
};
use network::{
    wifi_read, wifi_status, wifi_saved, wifi_scan, wifi_connect, wifi_disconnect, wifi_forget,
    bluetooth_read, bluetooth_write, wifi_write,
};
use portals::{portal_kind_explain, portal_add, portal_delete};
use secrets::{your_keys_body, vault_auto_unlock, vault_auto_unlock_status, builtin_secret, named_secret, delete_named_secret};
pub(crate) use common::mutation_allowed;

pub fn router(machine: Arc<Machine>) -> Router {
    Router::new().route("/", get(index)).route("/health", get(health))
        .route("/admin/activity", get(admin::activity))
        .route("/admin/activity/level", post(admin::activity_level))
        .route("/admin/activity/clear", post(admin::activity_clear))
        .route("/stage", get(index))
        .route("/api/themes", get(|| async { ([(header::CONTENT_TYPE, "application/json")], xenia_kit::style::THEME_CATALOG) }))
        .route("/favicon.ico", get(|| async {
            ([(header::CONTENT_TYPE, "image/x-icon"), (header::CACHE_CONTROL, "no-cache")], xenia_kit::style::NOESIS_FAVICON_ICO)
        }))
        .route("/api/backups/drive-card", get(backup_drive_card))
        .route("/api/backups/drive-verify", get(backup_drive_verify))
        .route("/backups/drive/unlock", post(backup_drive_unlock))
        .route("/backups/drive/eject", post(backup_drive_eject))
        .route("/api/v1/storage/disk/census", get(drive_census))
        .route("/api/v1/storage/drive/add", post(drive_add))
        .route("/api/v1/storage/drive/remove", post(drive_remove))
        .route("/api/v1/storage/disk/health", post(drive_health))
        .route("/api/v1/storage/disk/wipe", post(drive_wipe))
        .route("/api/v1/storage/backup/drive/format", post(drive_format))
        .route("/api/v1/storage/backup/drive/sync", post(drive_sync))
        .route("/api/v1/storage/vault/skeleton/verify", post(drive_skeleton_verify))
        .route("/api/v1/storage/backup/drive/unlock", post(drive_unlock))
        .route("/api/v1/storage/backup/drive/eject", post(drive_eject))
        .route("/api/backups/local-folders", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BACKUP_LOCAL_FOLDERS, &headers, body).await
        }))
        .route("/api/backups/box-sync/folders", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BOX_SYNC_FOLDERS, &headers, body).await
        }))
        .route("/api/backups/box-sync/push", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BOX_SYNC_PUSH, &headers, body).await
        }))
        .route("/api/backups/box-sync/link", post(|State(machine): State<Arc<Machine>>, headers: HeaderMap, body: Bytes| async move {
            backup_post(&machine, caduceus::BACKUP_BOX_SYNC_LINK, &headers, body).await
        }))
        .route("/api/backups/box-sync/last-copy", get(backup_last_copy))
        .route("/static/backups.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", include_str!("../ui/backups.js").as_bytes(), &headers)
        }))
        .route("/static/drives.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", ui::DRIVES_JS.as_bytes(), &headers)
        }))
        .route(gate::VAULT_UNLOCK_PATH, post(vault_unlock))
        .route("/static/vault.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", include_str!("../ui/vault.js").as_bytes(), &headers)
        }))
        .route("/state", get(state)).route("/events", get(events))
        .route("/indicator-panels", get(indicator_panels))
        .route("/power/history", get(power_history))
        .route("/indicator-panels/speed-test", post(speed_test))
        .route("/power/calibration", post(power_calibration))
        .route("/power/calibration/reset", post(power_calibration_reset))
        .route("/admin/entry", get(admin_entry))
        .route("/restart", get(restartable))
        .route("/restart/{name}", post(restart_listed))
        .route("/power/reboot", post(power_reboot))
        .route("/power/shutdown", post(power_shutdown))
        .route("/portals", post(portal_add))
        .route("/explain/portal-kind", get(portal_kind_explain))
        .route("/explain/hermes-matrix", get(hermes_matrix_explain))
        .route("/explain/nap-guide", get(nap_guide))
        .route("/portals/{slug}", axum::routing::delete(portal_delete))
        .route("/interactables", get(interactables))
        .route("/update/status", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_STATUS).await
        }))
        .route("/api/update/mode-guide", get(update_mode_guide))
        .route("/update/history", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_HISTORY).await
        }))
        .route("/update/modules", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_MODULES).await
        }))
        .route("/update/modules/{id}", post(update_module_set))
        .route("/update/headline", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_HEADLINE).await
        }))
        .route("/attendance/limit", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::ATTENDANCE_LIMIT).await
        }))
        .route("/update/service", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_SERVICE_STATUS).await
        }))
        .route("/update/posture", get(|State(machine): State<Arc<Machine>>| async move {
            update_read(&machine, caduceus::UPDATE_POSTURE).await
        }))
        .route("/update/now", post(update_now))
        .route("/update/check", post(update_check))
        .route("/update/service/toggle", post(update_service_toggle))
        .route("/update/module-mode/read", post(update_module_mode_read))
        .route("/update/module-mode/set", post(update_module_mode_set))
        .route("/update/schedule", post(update_schedule))
        .route("/memory/{kind}", get(|State(machine): State<Arc<Machine>>, Path(kind): Path<String>| async move {
            memory_read(&machine, &kind).await
        }))
        // Literal paths take precedence over /memory/{kind}.
        .route("/memory/hermes-local-brain", get(memory_hermes_local_brain_read).post(memory_hermes_local_brain_set))
        .route("/memory/hermes-kanban-manager", get(memory_hermes_kanban_manager_read).post(memory_hermes_kanban_manager_set))
        .route("/memory/hermes-checkin", get(memory_hermes_checkin_read).post(memory_hermes_checkin_set))
        .route("/memory/nap", post(memory_nap).get(|State(machine): State<Arc<Machine>>| async move {
            memory_read(&machine, "nap").await
        }).put(memory_nap_toggle))
        .route("/memory/slot/{slot}", put(memory_slot))
        .route("/wifi/radio", get(wifi_read).post(wifi_write))
        .route("/wifi/status", get(wifi_status))
        .route("/wifi/scan", post(wifi_scan))
        .route("/wifi/saved", get(wifi_saved))
        .route("/wifi/connect", post(wifi_connect))
        .route("/wifi/disconnect", post(wifi_disconnect))
        .route("/wifi/forget", post(wifi_forget))
        .route("/bluetooth/radio", get(bluetooth_read).post(bluetooth_write))
        .route("/git-identity", get(git_identity_read).post(git_identity_write))
        .route("/hermes-matrix", get(hermes_matrix_read).post(hermes_matrix_connect))
        .route("/admin-password", post(admin_password_write))
        .route("/admin-pin", post(admin_pin_write))
        .route("/sunshine/status", post(sunshine::proxy))
        .route("/sunshine/pair", post(sunshine::proxy))
        .route("/sunshine/unpair", post(sunshine::proxy))
        .route("/pin/required", post(pin_required_write))
        .route("/sudo/mode", get(sudo_mode_read).post(sudo_mode_write))
        .route("/ssh/status", get(ssh_status))
        .route("/ssh/service", post(ssh_service_write))
        .route("/ssh/password", post(ssh_password_write))
        .route("/api/v1/attendance/open", post(attendance_open))
        .route("/interactables/{id}/{action}", post(interactable_action))
        .route("/secret/{name}", post(builtin_secret))
        .route("/secrets/body", get(your_keys_body))
        .route("/vault/status", get(vault_auto_unlock_status))
        .route("/secrets/vault-auto-unlock", post(vault_auto_unlock))
        .route("/keyman/secret", post(named_secret))
        .route("/keyman/secret/delete", post(delete_named_secret))
        .route("/notifications/{id}/accept", post(crate::notifications::accept))
        .route("/notifications/{id}/hide", post(crate::notifications::hide))
        .route("/notifications/{id}/unhide", post(crate::notifications::unhide))
        .route("/notifications/{id}/update-now", post(crate::notifications::update_now))
        .route("/notifications/{id}/pair-yes", post(crate::notifications::pair_yes))
        .route("/exousia/verify", post(crate::notifications::verify))
        .route("/api/portals/images/{*filename}", get(portal_image))
        .route("/static/{*asset}", get(asset))
        .route("/static/app.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", ui::APP_JS.as_bytes(), &headers)
        }))
        .route("/static/app.css", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/css; charset=utf-8", include_str!("../../../static/app.css").as_bytes(), &headers)
        }))
        .route("/static/restart.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", include_str!("../ui/restart.js").as_bytes(), &headers)
        }))
        .route("/static/git-identity.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", include_str!("../ui/git-identity.js").as_bytes(), &headers)
        }))
        .route("/static/admin-pin.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", include_str!("../ui/admin-pin.js").as_bytes(), &headers)
        }))
        .route("/static/hermes-matrix.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", include_str!("../ui/hermes-matrix.js").as_bytes(), &headers)
        }))
        .route("/static/sunshine.js", get(|headers: HeaderMap| async move {
            shell::embedded_asset("text/javascript; charset=utf-8", include_str!("../ui/sunshine.js").as_bytes(), &headers)
        }))
        .layer(middleware::from_fn_with_state(machine.clone(), stage_guard))
        .layer(DefaultBodyLimit::max(16 * 1024)).with_state(machine)
        // Fault snapshots must remain readable when the upstream vault gate is down.
        .route("/api/faults", get(crate::faults::snapshot))
}
