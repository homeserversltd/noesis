#[path = "bands/caduceus.rs"]
mod caduceus;
#[path = "bands/config.rs"]
mod config;
#[path = "bands/faults.rs"]
mod faults;
#[path = "bands/living.rs"]
mod living;
#[path = "bands/notifications.rs"]
mod notifications;
#[path = "bands/routes/mod.rs"]
mod routes;
#[path = "bands/ui/mod.rs"]
mod ui;

fn explain_sink(violation: &xenia_kit::explain::Violation) {
    use std::collections::HashSet;
    use std::sync::{Mutex, OnceLock};
    static WRITTEN: OnceLock<Mutex<HashSet<(String, String, String)>>> = OnceLock::new();
    let kind = format!("{:?}", violation.kind).to_lowercase();
    let key = (kind.clone(), violation.rule.clone(), violation.entry.clone());
    if let Ok(mut written) = WRITTEN.get_or_init(Default::default).lock() {
        if written.insert(key) {
            faults::admit("explain", faults::FaultKind::ExplainWithheld, "explain", "help-text", "withheld", "explain-rule-violation");
            if violation.rule == "pointer-unplaced" {
                eprintln!("noesis verb=explain target={kind} outcome=withheld signal={} page={}", violation.rule, violation.entry);
            } else {
                eprintln!("noesis verb=explain target={kind} outcome=withheld signal={}", violation.rule);
            }
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    std::hint::black_box(env!("NOESIS_LIVENESS_MARKER"));
    xenia_kit::explain::set_sink(explain_sink).map_err(|_| "explain sink already installed")?;
    let config = config::Config::from_env()?;
    let client = caduceus::Client::new(&config.caduceus)?;
    let reflector = faults::start(client.clone());
    let machine = living::Machine::new(client, config.poll);
    let collector = tokio::spawn(living::collect(machine.clone()));
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    eprintln!("noesis verb=listen target={} outcome=ready source_sha={}", config.bind, option_env!("NOESIS_BUILD_SHA").unwrap_or("unversioned"));
    let result = axum::serve(listener, routes::router(machine))
        .with_graceful_shutdown(async move {
            tokio::select! {
                _ = tokio::signal::ctrl_c() => {},
                _ = terminate.recv() => {},
            }
        })
        .await;
    collector.abort();
    reflector.abort();
    result?;
    Ok(())
}
