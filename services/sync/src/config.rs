//! Validated environment configuration.
use anyhow::{Context, Result, ensure};
use regex::Regex;
use serde::Deserialize;
use std::{collections::HashMap, net::SocketAddr};

/// Runtime settings shared by listeners and ticket verification.
#[derive(Clone)]
pub struct Config {
    pub(crate) database_url: String,
    pub(crate) valkey_url: String,
    pub(crate) ws_addr: SocketAddr,
    pub(crate) grpc_addr: SocketAddr,
    pub(crate) metrics_addr: SocketAddr,
    pub(crate) secret: String,
    pub(crate) instance: String,
    pub(crate) origins: Vec<String>,
    pub(crate) origin_pattern: Option<Regex>,
}
impl Config {
    #[cfg(test)]
    pub(crate) fn parse_test() -> Result<Self> {
        Self::from_values(&tests::vars())
    }

    /// Read and validate the service's environment variables.
    ///
    /// # Errors
    /// Fails for missing values, invalid addresses, or an unanchored origin pattern.
    pub fn from_env() -> Result<Self> {
        Self::validate(envy::prefixed(PREFIX).from_env::<Raw>()?)
    }

    /// Validate settings supplied by an embedding process.
    ///
    /// # Errors
    /// Returns the same validation errors as `from_env`.
    pub fn from_values(vars: &HashMap<String, String>) -> Result<Self> {
        let pairs = vars.iter().map(|(k, v)| (k.clone(), v.clone()));
        Self::validate(envy::prefixed(PREFIX).from_iter::<_, Raw>(pairs)?)
    }

    fn validate(raw: Raw) -> Result<Self> {
        let pattern = raw
            .allowed_origin_pattern
            .filter(|v| !v.is_empty())
            .map(|v| {
                ensure!(
                    v.starts_with('^') && v.ends_with('$'),
                    "origin pattern must be anchored"
                );
                Ok::<_, anyhow::Error>(Regex::new(&v)?)
            })
            .transpose()?;
        let secret = required(raw.realtime_ticket_secret, "MIRRO_REALTIME_TICKET_SECRET")?;
        ensure!(
            secret.len() >= 32,
            "ticket secret must contain at least 32 bytes"
        );
        let origins: Vec<_> = required(raw.allowed_origins, "MIRRO_ALLOWED_ORIGINS")?
            .split(',')
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned)
            .collect();
        ensure!(!origins.is_empty(), "origin allowlist is empty");
        Ok(Self {
            database_url: required(raw.database_url, "MIRRO_DATABASE_URL")?,
            valkey_url: required(raw.valkey_url, "MIRRO_VALKEY_URL")?,
            ws_addr: parse_addr(&raw.ws_addr, "MIRRO_WS_ADDR")?,
            grpc_addr: parse_addr(&raw.grpc_addr, "MIRRO_GRPC_ADDR")?,
            metrics_addr: parse_addr(&raw.metrics_addr, "MIRRO_METRICS_ADDR")?,
            secret,
            instance: required(raw.instance_id, "MIRRO_INSTANCE_ID")?,
            origins,
            origin_pattern: pattern,
        })
    }
    pub(crate) fn allows_origin(&self, origin: &str) -> bool {
        self.origins.iter().any(|v| v == origin)
            || self
                .origin_pattern
                .as_ref()
                .is_some_and(|p| p.is_match(origin))
    }
}
const PREFIX: &str = "MIRRO_";

/// Raw `MIRRO_*` values. Required values default to empty so `validate` reports `missing MIRRO_X`.
#[derive(Deserialize)]
struct Raw {
    #[serde(default)]
    database_url: String,
    #[serde(default)]
    valkey_url: String,
    #[serde(default = "default_ws_addr")]
    ws_addr: String,
    #[serde(default = "default_grpc_addr")]
    grpc_addr: String,
    #[serde(default = "default_metrics_addr")]
    metrics_addr: String,
    #[serde(default)]
    realtime_ticket_secret: String,
    #[serde(default)]
    instance_id: String,
    #[serde(default)]
    allowed_origins: String,
    allowed_origin_pattern: Option<String>,
}

/// Only the WebSocket listener address, for the liveness probe.
#[derive(Deserialize)]
struct WsAddr {
    #[serde(default = "default_ws_addr")]
    ws_addr: String,
}

fn default_ws_addr() -> String {
    "0.0.0.0:8080".into()
}
fn default_grpc_addr() -> String {
    "0.0.0.0:50051".into()
}
fn default_metrics_addr() -> String {
    "0.0.0.0:9090".into()
}

fn required(value: String, key: &str) -> Result<String> {
    ensure!(!value.is_empty(), "missing {key}");
    Ok(value)
}

fn parse_addr(value: &str, key: &str) -> Result<SocketAddr> {
    value.parse().with_context(|| format!("invalid {key}"))
}

/// Read only `MIRRO_WS_ADDR`, so the liveness probe ignores unrelated settings.
///
/// # Errors
/// Fails when the address is not a socket address.
pub fn ws_addr_from_env() -> Result<SocketAddr> {
    let raw: WsAddr = envy::prefixed(PREFIX).from_env()?;
    parse_addr(&raw.ws_addr, "MIRRO_WS_ADDR")
}
#[cfg(test)]
mod tests {
    use super::*;
    pub(crate) fn vars() -> HashMap<String, String> {
        [
            ("MIRRO_DATABASE_URL", "postgres://localhost/mirro"),
            ("MIRRO_VALKEY_URL", "redis://localhost:6379"),
            (
                "MIRRO_REALTIME_TICKET_SECRET",
                "01234567890123456789012345678901",
            ),
            ("MIRRO_INSTANCE_ID", "test"),
            ("MIRRO_ALLOWED_ORIGINS", "http://localhost:5173"),
        ]
        .into_iter()
        .map(|(k, v)| (k.into(), v.into()))
        .collect()
    }
    #[test]
    fn config_rejects_missing_and_invalid_values() -> Result<()> {
        let base = vars();
        let config = Config::from_values(&base)?;
        assert!(config.allows_origin("http://localhost:5173"));
        assert!(!config.allows_origin("http://localhost:5173.attacker.example"));
        for key in base.keys() {
            let mut v = base.clone();
            v.remove(key);
            assert!(Config::from_values(&v).is_err());
        }
        for (key, value) in [
            ("MIRRO_WS_ADDR", "bad"),
            ("MIRRO_ALLOWED_ORIGIN_PATTERN", "example"),
            ("MIRRO_ALLOWED_ORIGIN_PATTERN", "^["),
            ("MIRRO_REALTIME_TICKET_SECRET", "short"),
            ("MIRRO_ALLOWED_ORIGINS", ","),
        ] {
            let mut v = base.clone();
            v.insert(key.into(), value.into());
            assert!(Config::from_values(&v).is_err());
        }
        let mut v = base;
        v.insert(
            "MIRRO_ALLOWED_ORIGIN_PATTERN".into(),
            r"^https://mirro-[a-z]+\.vercel\.app$".into(),
        );
        assert!(Config::from_values(&v)?.allows_origin("https://mirro-preview.vercel.app"));
        Ok(())
    }
}
