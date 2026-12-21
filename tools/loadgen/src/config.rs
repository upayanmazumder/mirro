use anyhow::{Result, bail};
use std::time::Duration;

pub(crate) const USAGE: &str = "\
Usage: mirro-loadgen [OPTIONS]

Options:
  --sync-url <urls>             Comma separated sync WebSocket bases (default ws://localhost:8090)
  --api-url <url>               API base URL (default http://localhost:8080)
  --boards <n>                  Boards to load (default 1)
  --editors-per-board <n>       Editors per board (default 5)
  --rate <ops/s>                Edits per second per editor (default 1)
  --duration <seconds>          Edit duration in seconds (default 30)
  --origin <origin>             WebSocket Origin header (default http://localhost:5173)
  --label <name>                Label included in the JSON report
  --settle <seconds>            Wait after edits before convergence check (default 4)
  -h, --help                    Print this help";

#[derive(Clone, Debug)]
/// Benchmark settings parsed from command line flags.
pub struct Config {
    pub(crate) api_url: String,
    pub(crate) sync_urls: Vec<String>,
    pub(crate) boards: usize,
    pub(crate) editors_per_board: usize,
    pub(crate) rate: f64,
    pub(crate) duration: Duration,
    pub(crate) origin: String,
    pub(crate) label: Option<String>,
    pub(crate) settle: Duration,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            api_url: "http://localhost:8080".into(),
            sync_urls: vec!["ws://localhost:8090".into()],
            boards: 1,
            editors_per_board: 5,
            rate: 1.0,
            duration: Duration::from_secs(30),
            origin: "http://localhost:5173".into(),
            label: None,
            settle: Duration::from_secs(4),
        }
    }
}

pub(crate) fn parse(args: impl IntoIterator<Item = String>) -> Result<Option<Config>> {
    let mut config = Config::default();
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        if arg == "--help" || arg == "-h" {
            return Ok(None);
        }
        let (flag, inline) = match arg.split_once('=') {
            Some((flag, value)) => (flag.to_owned(), Some(value.to_owned())),
            None => (arg, None),
        };
        if !flag.starts_with("--") {
            bail!("unexpected argument {flag:?}");
        }
        let value = match inline {
            Some(value) => value,
            None => args
                .next()
                .ok_or_else(|| anyhow::anyhow!("{flag} needs a value"))?,
        };
        apply(&mut config, &flag, &value)?;
    }
    validate(&config)?;
    Ok(Some(config))
}

fn apply(config: &mut Config, flag: &str, value: &str) -> Result<()> {
    match flag {
        "--sync-url" => {
            config.sync_urls = value
                .split(',')
                .map(str::trim)
                .filter(|part| !part.is_empty())
                .map(ToOwned::to_owned)
                .collect();
        }
        "--api-url" => value.clone_into(&mut config.api_url),
        "--boards" => config.boards = parse_positive(value, flag)?,
        "--editors-per-board" => config.editors_per_board = parse_positive(value, flag)?,
        "--rate" => config.rate = parse_rate(value)?,
        "--duration" => {
            config.duration = Duration::from_secs(parse_u64(value, flag)?);
        }
        "--origin" => value.clone_into(&mut config.origin),
        "--label" => config.label = Some(value.to_owned()),
        "--settle" => config.settle = parse_seconds(value, flag)?,
        _ => bail!("unknown option {flag}"),
    }
    Ok(())
}

fn parse_positive(value: &str, flag: &str) -> Result<usize> {
    let parsed = parse_u64(value, flag)?;
    usize::try_from(parsed).map_err(|_| anyhow::anyhow!("{flag} is too large"))
}

fn parse_u64(value: &str, flag: &str) -> Result<u64> {
    value
        .parse::<u64>()
        .map_err(|_| anyhow::anyhow!("{flag} expects a whole number"))
}

fn parse_rate(value: &str) -> Result<f64> {
    let parsed = value
        .parse::<f64>()
        .map_err(|_| anyhow::anyhow!("--rate expects a number"))?;
    if !parsed.is_finite() || parsed <= 0.0 {
        bail!("--rate must be a positive number");
    }
    Ok(parsed)
}

fn parse_seconds(value: &str, flag: &str) -> Result<Duration> {
    let parsed = value
        .parse::<f64>()
        .map_err(|_| anyhow::anyhow!("{flag} expects seconds"))?;
    if !parsed.is_finite() || parsed < 0.0 {
        bail!("{flag} must be zero or more");
    }
    Ok(Duration::from_secs_f64(parsed))
}

fn validate(config: &Config) -> Result<()> {
    if config.boards == 0 || config.editors_per_board == 0 {
        bail!("--boards and --editors-per-board must be at least 1");
    }
    if config.duration.is_zero() {
        bail!("--duration must be at least 1 second");
    }
    if config.sync_urls.is_empty() {
        bail!("--sync-url needs at least one URL");
    }
    if !config.api_url.starts_with("http://") {
        bail!("--api-url must start with http://");
    }
    if config.sync_urls.iter().any(|url| !url.starts_with("ws://")) {
        bail!("--sync-url values must start with ws://");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    #[test]
    fn parses_defaults() -> Result<()> {
        let Some(config) = parse(args(&[]))? else {
            anyhow::bail!("missing config");
        };
        assert_eq!(config.boards, 1);
        assert_eq!(config.editors_per_board, 5);
        assert!((config.rate - 1.0).abs() < f64::EPSILON);
        assert_eq!(config.duration, Duration::from_secs(30));
        assert_eq!(config.sync_urls, vec!["ws://localhost:8090"]);
        assert_eq!(config.api_url, "http://localhost:8080");
        assert_eq!(config.origin, "http://localhost:5173");
        assert!(config.label.is_none());
        assert_eq!(config.settle, Duration::from_secs(4));
        Ok(())
    }

    #[test]
    fn parses_all_flags() -> Result<()> {
        let Some(config) = parse(args(&[
            "--sync-url",
            "ws://localhost:8090, ws://localhost:8091",
            "--api-url",
            "http://localhost:8081",
            "--boards=3",
            "--editors-per-board",
            "7",
            "--rate",
            "2.5",
            "--duration",
            "120",
            "--origin",
            "https://mirro.example",
            "--label",
            "S1",
            "--settle",
            "0.5",
        ]))?
        else {
            anyhow::bail!("missing config");
        };
        assert_eq!(
            config.sync_urls,
            vec!["ws://localhost:8090", "ws://localhost:8091"]
        );
        assert_eq!(config.api_url, "http://localhost:8081");
        assert_eq!(config.boards, 3);
        assert_eq!(config.editors_per_board, 7);
        assert!((config.rate - 2.5).abs() < f64::EPSILON);
        assert_eq!(config.duration, Duration::from_mins(2));
        assert_eq!(config.origin, "https://mirro.example");
        assert_eq!(config.label.as_deref(), Some("S1"));
        assert_eq!(config.settle, Duration::from_millis(500));
        Ok(())
    }

    #[test]
    fn help_returns_none() -> Result<()> {
        assert!(parse(args(&["--help"]))?.is_none());
        assert!(parse(args(&["-h"]))?.is_none());
        Ok(())
    }

    #[test]
    fn rejects_bad_input() {
        let cases = [
            vec!["--unknown", "1"],
            vec!["positional"],
            vec!["--boards"],
            vec!["--boards", "0"],
            vec!["--editors-per-board", "abc"],
            vec!["--rate", "0"],
            vec!["--rate", "nan"],
            vec!["--rate", "fast"],
            vec!["--duration", "0"],
            vec!["--duration", "-1"],
            vec!["--settle", "-1"],
            vec!["--settle", "soon"],
            vec!["--api-url", "https://api.example"],
            vec!["--sync-url", "http://localhost:8090"],
            vec!["--sync-url", ","],
            vec!["--boards", "99999999999999999999999"],
        ];
        for case in cases {
            assert!(parse(args(&case)).is_err(), "case {case:?} should fail");
        }
    }

    #[test]
    fn usage_mentions_every_flag() {
        for flag in [
            "--sync-url",
            "--api-url",
            "--boards",
            "--editors-per-board",
            "--rate",
            "--duration",
            "--origin",
            "--label",
            "--settle",
        ] {
            assert!(USAGE.contains(flag));
        }
    }
}
