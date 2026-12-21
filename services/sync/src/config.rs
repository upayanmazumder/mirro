//! Validated environment configuration.
use anyhow::{Context, Result, ensure};
use regex::Regex;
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
        Self::from_values(&std::env::vars().collect())
    }

    /// Validate settings supplied by an embedding process.
    ///
    /// # Errors
    /// Returns the same validation errors as `from_env`.
    pub fn from_values(vars: &HashMap<String, String>) -> Result<Self> {
        let required = |key: &str| {
            vars.get(key)
                .filter(|v| !v.is_empty())
                .cloned()
                .with_context(|| format!("missing {key}"))
        };
        let addr = |key: &str, default: &str| {
            vars.get(key)
                .map_or(default, String::as_str)
                .parse::<SocketAddr>()
                .with_context(|| format!("invalid {key}"))
        };
        let pattern = vars
            .get("MIRRO_ALLOWED_ORIGIN_PATTERN")
            .filter(|v| !v.is_empty())
            .map(|v| {
                ensure!(
                    v.starts_with('^') && v.ends_with('$'),
                    "origin pattern must be anchored"
                );
                Ok::<_, anyhow::Error>(Regex::new(v)?)
            })
            .transpose()?;
        let secret = required("MIRRO_REALTIME_TICKET_SECRET")?;
        ensure!(
            secret.len() >= 32,
            "ticket secret must contain at least 32 bytes"
        );
        let origins: Vec<_> = required("MIRRO_ALLOWED_ORIGINS")?
            .split(',')
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned)
            .collect();
        ensure!(!origins.is_empty(), "origin allowlist is empty");
        Ok(Self {
            database_url: required("MIRRO_DATABASE_URL")?,
            valkey_url: required("MIRRO_VALKEY_URL")?,
            ws_addr: addr("MIRRO_WS_ADDR", "0.0.0.0:8080")?,
            grpc_addr: addr("MIRRO_GRPC_ADDR", "0.0.0.0:50051")?,
            metrics_addr: addr("MIRRO_METRICS_ADDR", "0.0.0.0:9090")?,
            secret,
            instance: required("MIRRO_INSTANCE_ID")?,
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
