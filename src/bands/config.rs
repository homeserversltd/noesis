use std::{env, net::SocketAddr, path::PathBuf, time::Duration};

pub enum CaduceusTarget {
    Unix(PathBuf),
    Http(String),
}

pub struct Config {
    pub bind: SocketAddr,
    pub caduceus: CaduceusTarget,
    pub poll: Duration,
}

impl Config {
    pub fn from_env() -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let bind = env::var("NOESIS_BIND").unwrap_or_else(|_| "127.0.0.1:3015".into()).parse()?;
        let caduceus = match env::var("NOESIS_CADUCEUS_URL").ok().filter(|v| !v.is_empty()) {
            Some(url) => CaduceusTarget::Http(url),
            None => CaduceusTarget::Unix(PathBuf::from(env::var("CADUCEUS_STAFF_SOCKET")
                .ok().filter(|v| !v.is_empty()).unwrap_or_else(|| "/run/caduceus/staff.sock".into()))),
        };
        let seconds: u64 = env::var("NOESIS_POLL_SECONDS")
            .unwrap_or_else(|_| "3".into()).parse()?;
        if seconds == 0 { return Err("NOESIS_POLL_SECONDS must be positive".into()); }
        Ok(Self { bind, caduceus, poll: Duration::from_secs(seconds) })
    }
}
