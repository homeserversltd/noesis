mod admin;
mod backups;
mod dialogs;
mod explain;
mod indicators;
mod memory;
mod portals;
mod secrets;
mod shell;
mod updates;
mod assets;

pub(crate) use assets::{APP_JS, DRIVES_JS};
use xenia_kit::ux::DialogSeats;
use xenia_kit::fragment::DataSeat;
pub use shell::vault_document;
pub use shell::document;
pub use secrets::render_your_keys_body;
pub use portals::portal_kind_dot;
pub use explain::{hermes_matrix_dot, hermes_matrix_explain_fragment};

pub fn asset(path: &str) -> Option<(&'static str, &'static [u8])> { assets::get(path) }
pub fn portal_image(filename: &str) -> (&'static str, &'static [u8]) {
    asset(&format!("portals/{filename}")).unwrap_or_else(|| asset("portals/default.png").expect("embedded fallback"))
}

fn modal_seats(host: &str) -> DialogSeats {
    DialogSeats {
        dialog: vec![marker(host)],
        close: vec![marker("data-noesis-dialog-close")],
        ..Default::default()
    }
}

fn data(name: &str, value: String) -> DataSeat { DataSeat::new(name, Some(value)).expect("static data seat") }
fn marker(name: &str) -> DataSeat { DataSeat::new(name, None).expect("static data seat") }
fn safe_url(url: &str) -> &str {
    if !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '\\')
        && (url.starts_with("https://") || url.starts_with("http://") || url.starts_with('#') || (url.starts_with('/') && !url.starts_with("//"))) { url } else { "#" }
}
