pub const APP_JS: &str = concat!(
    include_str!("client.js"), "\n",
    include_str!("../../../static/app.js"), "\n",
    include_str!("secret.js"), "\n",
    include_str!("notifications.js"), "\n",
    include_str!("indicators.js"), "\n",
    include_str!("memory.js"), "\n",
    include_str!("wifi.js"), "\n",
    include_str!("bluetooth.js"), "\n",
    include_str!("pin.js"), "\n",
    include_str!("sudo.js"), "\n",
    include_str!("admin-password.js"), "\n",
    include_str!("power.js"), "\n",
    include_str!("activity.js"),
);
pub const DRIVES_JS: &str = include_str!("drives.js");

pub fn get(path: &str) -> Option<(&'static str, &'static [u8])> {
    if path == "crown/theme.css" { return Some(("text/css", xenia_kit::style::theme_css().as_bytes())); }
    if path == "crown/theme.js" { return Some(("text/javascript", xenia_kit::style::THEME_SCRIPT.as_bytes())); }
    if path == "crown/favicon.svg" { return Some(("image/svg+xml; charset=utf-8", xenia_kit::style::NOESIS_FAVICON_SVG.as_bytes())); }
    if path == "crown/apple-touch-icon.png" { return Some(("image/png", xenia_kit::style::NOESIS_APPLE_TOUCH_ICON_PNG)); }
    if path == "crown/explain.js" { return Some(("text/javascript", xenia_kit::style::EXPLAIN_SCRIPT.as_bytes())); }
    if path == "crown/choice.js" { return Some(("text/javascript", xenia_kit::style::CHOICE_SCRIPT.as_bytes())); }
    if path == "crown/slider.js" { return Some(("text/javascript", xenia_kit::style::SLIDER_SCRIPT.as_bytes())); }
    if path == "crown/schedule-modal.js" { return Some(("text/javascript", xenia_kit::style::SCHEDULE_MODAL_SCRIPT.as_bytes())); }
    if path == "crown/modal-dismiss.js" { return Some(("text/javascript", xenia_kit::style::MODAL_DISMISS_SCRIPT.as_bytes())); }
    if path == "crown/toast.js" { return Some(("text/javascript", xenia_kit::style::TOAST_SCRIPT.as_bytes())); }
    if let Some(sheet) = path.strip_prefix("crown/").and_then(xenia_kit::style::sheet) {
        return Some(("text/css", sheet.as_bytes()));
    }
    match path {
        "crown/vendor/fontawesome/LICENSE.txt" => Some(("text/plain", include_bytes!("../../../static/crown/vendor/fontawesome/LICENSE.txt"))),
        "crown/vendor/fontawesome/css/all.min.css" => Some(("text/css", include_bytes!("../../../static/crown/vendor/fontawesome/css/all.min.css"))),
        "crown/vendor/fontawesome/webfonts/fa-regular-400.woff2" => Some(("font/woff2", include_bytes!("../../../static/crown/vendor/fontawesome/webfonts/fa-regular-400.woff2"))),
        "crown/vendor/fontawesome/webfonts/fa-solid-900.woff2" => Some(("font/woff2", include_bytes!("../../../static/crown/vendor/fontawesome/webfonts/fa-solid-900.woff2"))),
        "portals/Calibre Web.png" => Some(("image/png", include_bytes!("../../../static/portals/Calibre Web.png"))),
        "portals/FileBrowser.png" => Some(("image/png", include_bytes!("../../../static/portals/FileBrowser.png"))),
        "portals/Forgejo.png" => Some(("image/png", include_bytes!("../../../static/portals/Forgejo.png"))),
        "portals/Gogs.png" => Some(("image/png", include_bytes!("../../../static/portals/Gogs.png"))),
        "portals/Hermes Dashboard.png" => Some(("image/png", include_bytes!("../../../static/portals/Hermes Dashboard.png"))),
        "portals/Jellyfin.png" => Some(("image/png", include_bytes!("../../../static/portals/Jellyfin.png"))),
        "portals/Manual.png" => Some(("image/png", include_bytes!("../../../static/portals/Manual.png"))),
        "portals/Mattermost.png" => Some(("image/png", include_bytes!("../../../static/portals/Mattermost.png"))),
        "portals/MkDocs.png" => Some(("image/png", include_bytes!("../../../static/portals/MkDocs.png"))),
        "portals/Navidrome.png" => Some(("image/png", include_bytes!("../../../static/portals/Navidrome.png"))),
        "portals/Piwigo.png" => Some(("image/png", include_bytes!("../../../static/portals/Piwigo.png"))),
        "portals/Searx.png" => Some(("image/png", include_bytes!("../../../static/portals/Searx.png"))),
        "portals/Transmission.png" => Some(("image/png", include_bytes!("../../../static/portals/Transmission.png"))),
        "portals/Unifi.png" => Some(("image/png", include_bytes!("../../../static/portals/Unifi.png"))),
        "portals/Vaultwarden.png" => Some(("image/png", include_bytes!("../../../static/portals/Vaultwarden.png"))),
        "portals/Woodpecker.png" => Some(("image/png", include_bytes!("../../../static/portals/Woodpecker.png"))),
        "portals/Yarr.png" => Some(("image/png", include_bytes!("../../../static/portals/Yarr.png"))),
        "portals/default.png" => Some(("image/png", include_bytes!("../../../static/portals/default.png"))),
        "portals/hermes-forge-tile.svg" => Some(("image/svg+xml", include_bytes!("../../../static/portals/hermes-forge-tile.svg"))),
        _ => None,
    }
}
