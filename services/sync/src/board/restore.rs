//! Replace board contents with a saved version in one CRDT transaction.
use super::{document, validate};
use crate::persist::store::StoreError;
use std::collections::BTreeMap;
use uuid::Uuid;
use yrs::{
    Doc, Map, MapRef, Out, ReadTxn, Transact, TransactionMut, Update, WriteTxn,
    updates::decoder::Decode,
};

/// Outcome of restoring a version.
pub(crate) struct Outcome {
    pub update: Option<Vec<u8>>,
    /// Version objects that were malformed and so left out of the restore.
    pub skipped: usize,
}

fn get_object(txn: &impl ReadTxn, objects: &MapRef, id: &str) -> Option<MapRef> {
    match objects.get(txn, id) {
        Some(Out::YMap(map)) => Some(map),
        _ => None,
    }
}

/// Objects of a saved version that pass validation, and how many were left out.
/// A malformed object is logged and skipped so it cannot block the restore of the others.
fn target_objects(
    board: Uuid,
    state: &[u8],
) -> Result<(BTreeMap<String, document::DocumentObject>, usize), StoreError> {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(state).map_err(anyhow::Error::from)?)
        .map_err(anyhow::Error::from)?;
    let txn = doc.transact();
    let Some(objects) = txn.get_map("objects") else {
        return Ok((BTreeMap::new(), 0));
    };
    let mut targets = BTreeMap::new();
    let mut skipped = 0;
    for (key, value) in objects.iter(&txn) {
        let object = match value {
            Out::YMap(map) => document::object_json(&map, &txn)
                .and_then(|json| validate::parse_deleted(&json))
                .and_then(|object| {
                    if object.id == key {
                        Ok(object)
                    } else {
                        Err(StoreError::Validation)
                    }
                }),
            _ => Err(StoreError::Validation),
        };
        match object {
            Ok(object) => {
                targets.insert(object.id.clone(), object);
            }
            Err(error) => {
                skipped += 1;
                tracing::warn!(%board, object = key, %error, "skipped a malformed object in a saved version");
            }
        }
    }
    Ok((targets, skipped))
}

fn wipe_removed(
    txn: &mut TransactionMut,
    objects: &MapRef,
    targets: &BTreeMap<String, document::DocumentObject>,
) -> bool {
    let removed: Vec<String> = objects
        .iter(txn)
        .map(|(id, _)| id.to_owned())
        .filter(|id| !targets.contains_key(id))
        .collect();
    for id in &removed {
        objects.remove(txn, id.as_str());
    }
    !removed.is_empty()
}

fn replace_objects(
    txn: &mut TransactionMut,
    objects: &MapRef,
    targets: &BTreeMap<String, document::DocumentObject>,
) -> bool {
    let mut mutated = false;
    for (id, target) in targets {
        if let Some(existing) = get_object(txn, objects, id) {
            document::overwrite_object(txn, &existing, target);
        } else {
            document::insert_object(txn, objects, target);
        }
        mutated = true;
    }
    mutated
}

/// Replace every board object with the contents of a saved version state.
pub(crate) fn apply(
    doc: &Doc,
    board: Uuid,
    origin: &str,
    state: &[u8],
) -> Result<Outcome, StoreError> {
    let (targets, skipped) = target_objects(board, state)?;
    let update = {
        let mut txn = doc.transact_mut_with(origin);
        let objects = txn.get_or_insert_map("objects");
        let removed = wipe_removed(&mut txn, &objects, &targets);
        let replaced = replace_objects(&mut txn, &objects, &targets);
        (removed || replaced).then(|| txn.encode_update_v1())
    };
    Ok(Outcome { update, skipped })
}
