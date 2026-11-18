use std::{fmt::Write, sync::OnceLock};

fn theme_css() -> &'static [u8] {
    static CSS: OnceLock<String> = OnceLock::new();
    CSS.get_or_init(|| {
        let catalog: serde_json::Value = serde_json::from_str(xenia_kit::style::THEME_CATALOG)
            .expect("kit theme catalog is valid JSON");
        let themes = catalog["themes"].as_object().expect("kit themes are an object");
        let mut css = String::new();
        for (name, theme) in themes {
            let values = theme.as_object().expect("kit theme is an object");
            writeln!(css, "[data-theme=\"{name}\"] {{").unwrap();
            for (key, value) in values {
                writeln!(css, "  --theme-{key}: {};", value.as_str().expect("kit theme value is a string")).unwrap();
            }
            writeln!(css, "  --theme-accent-soft: color-mix(in srgb, var(--theme-accent) 16%, transparent);").unwrap();
            for key in ["primary", "background"] {
                let value = values.get(key).and_then(|v| v.as_str()).unwrap_or("");
                if let Some(hex) = value.strip_prefix('#').filter(|v| v.len() == 6 && v.is_ascii()) {
                    if let Ok(rgb) = u32::from_str_radix(hex, 16) {
                        writeln!(css, "  --theme-{key}-rgb: {}, {}, {};", (rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255).unwrap();
                    }
                }
            }
            writeln!(css, "}}\n").unwrap();
        }
        css
    }).as_bytes()
}

pub fn get(path: &str) -> Option<(&'static str, &'static [u8])> {
    if path == "crown/theme.css" { return Some(("text/css", theme_css())); }
    if path == "crown/theme.js" { return Some(("text/javascript", xenia_kit::style::THEME_SCRIPT.as_bytes())); }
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
