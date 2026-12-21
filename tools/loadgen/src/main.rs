//! Load generator entry point.

use anyhow::Result;

#[tokio::main]
async fn main() {
    if let Err(error) = run().await {
        eprintln!("loadgen: {error:#}");
        std::process::exit(1);
    }
}

async fn run() -> Result<()> {
    if let Some(report) = mirro_loadgen::run_from_args(std::env::args().skip(1)).await? {
        println!("{}", serde_json::to_string(&report)?);
    }
    Ok(())
}
