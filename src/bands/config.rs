use std::{env, net::SocketAddr, time::Duration};

pub struct Config {
    pub bind: SocketAddr,
    pub caduceus_url: String,
    pub poll: Duration,
}

impl Config {
    pub fn from_env() -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let bind = env::var("NOESIS_BIND").unwrap_or_else(|_| "0.0.0.0:3015".into()).parse()?;
        let caduceus_url = env::var("NOESIS_CADUCEUS_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:3014".into());
        let seconds: u64 = env::var("NOESIS_POLL_SECONDS")
            .unwrap_or_else(|_| "3".into()).parse()?;
        if seconds == 0 { return Err("NOESIS_POLL_SECONDS must be positive".into()); }
        Ok(Self { bind, caduceus_url, poll: Duration::from_secs(seconds) })
    }
}
