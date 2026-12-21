//! Mirro board synchronization, transport, and durable storage.
#![deny(dead_code)]

pub(crate) mod board;
pub mod config;
pub mod server;
pub use board::fractional_index::generate_key_between;
pub(crate) mod fanout;
pub(crate) mod grpc;
pub(crate) mod metrics;
pub(crate) mod persist;
pub(crate) mod ticket;
pub(crate) mod ws;
/// Bindings generated from the catalog and BoardSync protobuf contract.
#[allow(
    missing_docs,
    clippy::all,
    clippy::pedantic,
    clippy::allow_attributes_without_reason,
    reason = "Generated contracts keep upstream naming, documentation, and lint attributes"
)]
pub mod r#gen {
    pub mod errors;
    pub mod sync {
        tonic::include_proto!("mirro.sync.v1");
    }
}
