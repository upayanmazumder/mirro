//! Transactional revert of a mutation changeset with conflict skipping.
use super::{
    changeset::Changeset,
    document::{self, DocumentObject, Snapshot},
    validate,
};
use crate::persist::store::StoreError;
use serde_json::Value;
use std::collections::BTreeMap;
use yrs::{Doc, Map, MapRef, Out, ReadTxn, Transact, TransactionMut, WriteTxn};

/// Outcome of reverting a changeset.
pub(crate) struct Outcome {
    pub reverted: u32,
    pub skipped_conflicts: u32,
    pub update: Option<Vec<u8>>,
}

struct Update {
    id: String,
    field: String,
    before: Value,
    after: Value,
}

struct Validated {
    deleted: Vec<DocumentObject>,
    updated: Vec<Update>,
}

fn validate_changeset(
    changeset: &Changeset,
    kinds: &BTreeMap<String, String>,
) -> Result<Validated, StoreError> {
    for id in &changeset.created {
        validate::validate_id(id)?;
    }
    let deleted = changeset
        .deleted
        .iter()
        .map(validate::parse_deleted)
        .collect::<Result<Vec<_>, _>>()?;
    let updated = changeset
        .updated
        .iter()
        .map(|entry| {
            validate::validate_id(&entry.id)?;
            let kind = kinds.get(&entry.id).map(String::as_str);
            let before = validate::restorable_value(&entry.field, &entry.before, kind)?;
            let after = validate::restorable_value(&entry.field, &entry.after, kind)?;
            Ok(Update {
                id: entry.id.clone(),
                field: entry.field.clone(),
                before,
                after,
            })
        })
        .collect::<Result<Vec<_>, StoreError>>()?;
    Ok(Validated { deleted, updated })
}

fn get_object(txn: &impl ReadTxn, objects: &MapRef, id: &str) -> Option<MapRef> {
    match objects.get(txn, id) {
        Some(Out::YMap(map)) => Some(map),
        _ => None,
    }
}

struct Counter {
    reverted: u32,
    skipped: u32,
    mutated: bool,
}

impl Counter {
    fn reverted(&mut self) {
        self.reverted = self.reverted.saturating_add(1);
        self.mutated = true;
    }

    fn skipped(&mut self) {
        self.skipped = self.skipped.saturating_add(1);
    }
}

fn restore_deleted(
    txn: &mut TransactionMut,
    objects: &MapRef,
    deleted: &[DocumentObject],
    max_z: &mut Option<String>,
    counter: &mut Counter,
) -> Result<(), StoreError> {
    for object in deleted {
        if get_object(txn, objects, &object.id).is_some() {
            counter.skipped();
            continue;
        }
        let mut object = object.clone();
        if object.z.is_empty() {
            object.z = document::next_order_key(max_z)?;
        } else if max_z
            .as_deref()
            .is_none_or(|current| object.z.as_str() > current)
        {
            *max_z = Some(object.z.clone());
        }
        document::insert_object(txn, objects, &object);
        counter.reverted();
    }
    Ok(())
}

fn restore_updated(
    txn: &mut TransactionMut,
    objects: &MapRef,
    updated: &[Update],
    now: i64,
    counter: &mut Counter,
) -> Result<(), StoreError> {
    for entry in updated.iter().rev() {
        let Some(object) = get_object(txn, objects, &entry.id) else {
            counter.skipped();
            continue;
        };
        let current = document::field_json(&object, txn, &entry.field)?;
        if current != entry.after {
            counter.skipped();
            continue;
        }
        document::restore_field(txn, &object, &entry.field, &entry.before)?;
        object.insert(txn, "updatedAt", now);
        counter.reverted();
    }
    Ok(())
}

fn delete_created(
    txn: &mut TransactionMut,
    objects: &MapRef,
    created: &[String],
    counter: &mut Counter,
) {
    for id in created {
        if get_object(txn, objects, id).is_some() {
            objects.remove(txn, id.as_str());
            counter.reverted();
        } else {
            counter.skipped();
        }
    }
}

/// Revert one changeset in a single transaction.
pub(crate) fn apply(
    doc: &Doc,
    origin: &str,
    changeset: &Changeset,
    now: i64,
) -> Result<Outcome, StoreError> {
    let Snapshot { kinds, max_z, .. } = document::snapshot(doc)?;
    let validated = validate_changeset(changeset, &kinds)?;
    let mut max_z = max_z;
    let mut counter = Counter {
        reverted: 0,
        skipped: 0,
        mutated: false,
    };
    let update = {
        let mut txn = doc.transact_mut_with(origin);
        let objects = txn.get_or_insert_map("objects");
        restore_deleted(
            &mut txn,
            &objects,
            &validated.deleted,
            &mut max_z,
            &mut counter,
        )?;
        restore_updated(&mut txn, &objects, &validated.updated, now, &mut counter)?;
        delete_created(&mut txn, &objects, &changeset.created, &mut counter);
        counter.mutated.then(|| txn.encode_update_v1())
    };
    Ok(Outcome {
        reverted: counter.reverted,
        skipped_conflicts: counter.skipped,
        update,
    })
}

#[cfg(test)]
mod tests;
