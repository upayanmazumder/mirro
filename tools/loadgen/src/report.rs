use crate::latency::Summary;
use serde::Serialize;

#[derive(Debug, Serialize)]
pub(crate) struct Ops {
    pub(crate) create: usize,
    pub(crate) r#move: usize,
    pub(crate) total: usize,
}

#[derive(Debug, Serialize)]
pub(crate) struct Report {
    pub(crate) label: Option<String>,
    pub(crate) boards: usize,
    pub(crate) editors_per_board: usize,
    pub(crate) rate: f64,
    pub(crate) duration_seconds: f64,
    pub(crate) ops: Ops,
    pub(crate) observations: usize,
    pub(crate) latency_ms: Summary,
    pub(crate) reconnects: usize,
    pub(crate) errors: usize,
    pub(crate) converged: bool,
    pub(crate) boards_converged: usize,
    pub(crate) elapsed_seconds: f64,
}
