//! Mutation changeset wire format and gRPC result types.
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Changeset returned by `ApplyMutations` and accepted by `RevertChangeset`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(crate) struct Changeset {
    #[serde(default)]
    pub created: Vec<String>,
    #[serde(default)]
    pub updated: Vec<FieldUpdate>,
    #[serde(default)]
    pub deleted: Vec<Value>,
}

/// One field transition recorded in a changeset.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct FieldUpdate {
    pub id: String,
    pub field: String,
    pub before: Value,
    pub after: Value,
}

/// Response payload for `ApplyMutations`.
pub(crate) struct ApplyResult {
    pub object_ids: Vec<String>,
    pub changeset_json: String,
}

/// Response payload for `RevertChangeset`.
pub(crate) struct RevertResult {
    pub reverted: u32,
    pub skipped_conflicts: u32,
}
