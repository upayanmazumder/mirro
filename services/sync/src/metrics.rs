use prometheus::{
    Encoder, Histogram, HistogramOpts, IntCounter, IntCounterVec, IntGauge, Opts, Registry,
    TextEncoder,
};

pub(crate) struct Metrics {
    registry: Registry,
    pub connections: IntGauge,
    pub boards: IntGauge,
    pub updates: IntCounterVec,
    pub broadcast: Histogram,
    pub flush: Histogram,
    pub compactions: IntCounter,
    pub redis_publish_errors: IntCounter,
}
impl Metrics {
    pub(crate) fn new() -> anyhow::Result<Self> {
        let registry = Registry::new();
        let connections = IntGauge::new("mirro_sync_connections", "Open board connections")?;
        let boards = IntGauge::new("mirro_sync_boards_loaded", "Loaded board actors")?;
        let updates = IntCounterVec::new(
            Opts::new("mirro_sync_updates_total", "Document updates"),
            &["source"],
        )?;
        let broadcast = Histogram::with_opts(HistogramOpts::new(
            "mirro_sync_broadcast_latency_seconds",
            "Local broadcast latency",
        ))?;
        let flush = Histogram::with_opts(HistogramOpts::new(
            "mirro_sync_persist_flush_seconds",
            "Persist buffer flush duration",
        ))?;
        let compactions = IntCounter::new(
            "mirro_sync_compactions_total",
            "Completed snapshot compactions",
        )?;
        let redis_publish_errors = IntCounter::new(
            "mirro_sync_redis_publish_errors_total",
            "Valkey publish failures",
        )?;
        registry.register(Box::new(connections.clone()))?;
        registry.register(Box::new(boards.clone()))?;
        registry.register(Box::new(updates.clone()))?;
        registry.register(Box::new(broadcast.clone()))?;
        registry.register(Box::new(flush.clone()))?;
        registry.register(Box::new(compactions.clone()))?;
        registry.register(Box::new(redis_publish_errors.clone()))?;
        Ok(Self {
            registry,
            connections,
            boards,
            updates,
            broadcast,
            flush,
            compactions,
            redis_publish_errors,
        })
    }
    pub(crate) fn encode(&self) -> anyhow::Result<String> {
        let mut bytes = Vec::new();
        TextEncoder::new().encode(&self.registry.gather(), &mut bytes)?;
        Ok(String::from_utf8(bytes)?)
    }
}
