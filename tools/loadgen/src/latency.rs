use serde::Serialize;
use std::{collections::HashMap, sync::Mutex, time::Instant};

#[derive(Default)]
pub(crate) struct Latency {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    pending: HashMap<String, Instant>,
    samples: Vec<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct Summary {
    pub(crate) count: usize,
    pub(crate) p50: Option<f64>,
    pub(crate) p95: Option<f64>,
    pub(crate) p99: Option<f64>,
    pub(crate) max: Option<f64>,
}

impl Latency {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) fn record_apply(&self, marker: String) {
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .pending
            .insert(marker, Instant::now());
    }

    pub(crate) fn observe(&self, marker: &str) {
        let elapsed = {
            let mut inner = self
                .inner
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let Some(applied) = inner.pending.remove(marker) else {
                return;
            };
            applied.elapsed().as_secs_f64() * 1000.0
        };
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .samples
            .push(elapsed);
    }

    pub(crate) fn summary(&self) -> Summary {
        let inner = self
            .inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut samples = inner.samples.clone();
        samples.sort_by(f64::total_cmp);
        Summary {
            count: samples.len(),
            p50: percentile(&samples, 50.0).map(round),
            p95: percentile(&samples, 95.0).map(round),
            p99: percentile(&samples, 99.0).map(round),
            max: samples.last().copied().map(round),
        }
    }

    #[cfg(test)]
    pub(crate) fn sample_count(&self) -> usize {
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .samples
            .len()
    }
}

#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss,
    reason = "rank is non-negative and bounded by the sorted slice length"
)]
fn percentile(sorted: &[f64], pct: f64) -> Option<f64> {
    if sorted.is_empty() {
        return None;
    }
    let rank = pct / 100.0 * (sorted.len() - 1) as f64;
    let lower = rank.floor() as usize;
    let upper = (rank.ceil() as usize).min(sorted.len() - 1);
    let weight = rank - lower as f64;
    Some(sorted[lower] * (1.0 - weight) + sorted[upper] * weight)
}

fn round(value: f64) -> f64 {
    (value * 1000.0).round() / 1000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percentiles_interpolate() -> anyhow::Result<()> {
        let samples = vec![1.0, 2.0, 3.0, 4.0, 100.0];
        assert_eq!(percentile(&samples, 50.0), Some(3.0));
        assert_eq!(percentile(&samples, 0.0), Some(1.0));
        assert_eq!(percentile(&samples, 100.0), Some(100.0));
        let p25 = percentile(&samples, 25.0).ok_or_else(|| anyhow::anyhow!("p25"))?;
        assert!((p25 - 2.0).abs() < f64::EPSILON);
        assert!(percentile(&[], 50.0).is_none());
        Ok(())
    }

    #[test]
    fn observes_first_remote_observation_only() {
        let latency = Latency::new();
        latency.record_apply("m:0:0:1".into());
        latency.record_apply("m:0:0:2".into());
        latency.observe("m:0:0:1");
        latency.observe("m:0:0:1");
        latency.observe("m:missing");
        assert_eq!(latency.sample_count(), 1);
        let summary = latency.summary();
        assert_eq!(summary.count, 1);
        assert!(summary.p50.is_some());
        assert!(summary.p95.is_some());
        assert!(summary.p99.is_some());
        assert!(summary.max.is_some());
    }

    #[test]
    fn empty_summary_has_no_numbers() {
        let summary = Latency::new().summary();
        assert_eq!(summary.count, 0);
        assert!(summary.p50.is_none());
        assert!(summary.max.is_none());
    }

    #[test]
    #[allow(
        clippy::expect_used,
        clippy::panic,
        reason = "The test deliberately poisons the mutex"
    )]
    fn poison_is_recovered() {
        let latency = Latency::new();
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = latency.inner.lock().expect("lock");
            panic!("poison");
        }));
        assert_eq!(latency.summary().count, 0);
    }
}
