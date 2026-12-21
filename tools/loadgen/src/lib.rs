//! Load generator for Mirro realtime collaboration benchmarks.

mod api;
mod config;
mod editor;
mod http;
mod latency;
mod model;
mod report;
mod runner;

use anyhow::Result;
use serde_json::Value;

pub use config::Config;

/// Runs the benchmark described by `config` and returns the JSON report.
///
/// # Errors
///
/// Returns an error when the API setup, editor connection, or report serialization fails.
pub async fn run(config: Config) -> Result<Value> {
    runner::run(config).await
}

/// Parses command line flags and runs the benchmark.
///
/// Prints the usage text and returns `Ok(None)` when `--help` is passed.
///
/// # Errors
///
/// Returns an error when the arguments are invalid or the benchmark fails.
pub async fn run_from_args(args: impl IntoIterator<Item = String>) -> Result<Option<Value>> {
    let Some(parsed) = config::parse(args)? else {
        println!("{}", config::USAGE);
        return Ok(None);
    };
    Ok(Some(run(parsed).await?))
}
