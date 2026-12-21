//! Replace board contents with a saved version in one CRDT transaction.
use super::{document, validate};
use crate::persist::store::StoreError;
use std::collections::BTreeMap;
use yrs::{
    Doc, Map, MapRef, Out, ReadTxn, Transact, TransactionMut, Update, WriteTxn,
    updates::decoder::Decode,
};

/// Outcome of restoring a version.
pub(crate) struct Outcome {
    pub update: Option<Vec<u8>>,
}

fn get_object(txn: &impl ReadTxn, objects: &MapRef, id: &str) -> Option<MapRef> {
    match objects.get(txn, id) {
        Some(Out::YMap(map)) => Some(map),
        _ => None,
    }
}

fn target_objects(state: &[u8]) -> Result<BTreeMap<String, document::DocumentObject>, StoreError> {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(state).map_err(anyhow::Error::from)?)
        .map_err(anyhow::Error::from)?;
    let txn = doc.transact();
    let Some(objects) = txn.get_map("objects") else {
        return Ok(BTreeMap::new());
    };
    let mut targets = BTreeMap::new();
    for (_, value) in objects.iter(&txn) {
        let Out::YMap(map) = value else {
            return Err(StoreError::VersionConflict);
        };
        let json = document::object_json(&map, &txn)?;
        let object = validate::parse_deleted(&json)?;
        targets.insert(object.id.clone(), object);
    }
    Ok(targets)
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
pub(crate) fn apply(doc: &Doc, origin: &str, state: &[u8]) -> Result<Outcome, StoreError> {
    let targets = target_objects(state)?;
    let update = {
        let mut txn = doc.transact_mut_with(origin);
        let objects = txn.get_or_insert_map("objects");
        let removed = wipe_removed(&mut txn, &objects, &targets);
        let replaced = replace_objects(&mut txn, &objects, &targets);
        (removed || replaced).then(|| txn.encode_update_v1())
    };
    Ok(Outcome { update })
}
