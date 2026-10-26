#[path = "bands/caduceus.rs"]
mod caduceus;
#[path = "bands/config.rs"]
mod config;
#[path = "bands/living.rs"]
mod living;
#[path = "bands/notifications.rs"]
mod notifications;
#[path = "bands/routes.rs"]
mod routes;
#[path = "bands/ui/mod.rs"]
mod ui;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let config = config::Config::from_env()?;
    let client = caduceus::Client::new(&config.caduceus_url)?;
    let machine = living::Machine::new(client, config.poll);
    let collector = tokio::spawn(living::collect(machine.clone()));
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    eprintln!("noesis verb=listen target={} outcome=ready source_sha={}", config.bind, option_env!("NOESIS_BUILD_SHA").unwrap_or("unversioned"));
    let result = axum::serve(listener, routes::router(machine))
        .with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; })
        .await;
    collector.abort();
    result?;
    Ok(())
}
