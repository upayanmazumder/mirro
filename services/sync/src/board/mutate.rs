//! Batch validation and single-transaction application of board mutations.
use super::{
    changeset::{Changeset, FieldUpdate},
    document::{self, DocumentObject, Snapshot},
    ids, validate,
};
use crate::{r#gen::sync, persist::store::StoreError};
use serde_json::Value;
use std::collections::BTreeMap;
use yrs::{Doc, Map, MapRef, Out, ReadTxn, Transact, TransactionMut, WriteTxn};

/// Outcome of applying a mutation batch.
pub(crate) struct Outcome {
    pub object_ids: Vec<String>,
    pub changeset_json: String,
    pub update: Option<Vec<u8>>,
}

enum Planned {
    Create(Box<DocumentObject>),
    Update {
        id: String,
        fields: Vec<(String, Value)>,
    },
    Delete {
        id: String,
    },
}

fn allocate_id(kinds: &BTreeMap<String, String>) -> String {
    loop {
        let id = ids::ulid();
        if !kinds.contains_key(&id) {
            return id;
        }
    }
}

fn plan_create(
    create: &sync::BoardObject,
    actor: &str,
    now: i64,
    kinds: &mut BTreeMap<String, String>,
    max_z: &mut Option<String>,
    count: &mut usize,
) -> Result<DocumentObject, StoreError> {
    let values = validate::parse_create(create)?;
    let id = match values.id {
        Some(id) => {
            if kinds.contains_key(&id) {
                return Err(StoreError::Validation);
            }
            id
        }
        None => allocate_id(kinds),
    };
    let z = match values.z {
        Some(z) => {
            if max_z.as_deref().is_none_or(|current| z.as_str() > current) {
                *max_z = Some(z.clone());
            }
            z
        }
        None => document::next_order_key(max_z)?,
    };
    kinds.insert(id.clone(), values.kind.clone());
    *count += 1;
    Ok(DocumentObject {
        id,
        kind: values.kind,
        x: values.x,
        y: values.y,
        w: values.w,
        h: values.h,
        rotation: values.rotation,
        text: values.text,
        z,
        parent: values.parent,
        style: values.style,
        created_by: actor.to_owned(),
        created_at: now,
        updated_at: now,
        from: values.from,
        to: values.to,
        points: values.points,
        locked: values.locked,
    })
}

fn plan(
    snapshot: Snapshot,
    actor: &str,
    mutations: &[sync::Mutation],
    now: i64,
) -> Result<(Vec<Planned>, Vec<String>), StoreError> {
    let mut kinds = snapshot.kinds;
    let mut locked = snapshot.locked;
    let mut max_z = snapshot.max_z;
    let mut count = snapshot.count;
    let mut planned = Vec::with_capacity(mutations.len());
    let mut object_ids = Vec::with_capacity(mutations.len());
    for mutation in mutations {
        let Some(operation) = &mutation.operation else {
            return Err(StoreError::Validation);
        };
        match operation {
            sync::mutation::Operation::Create(create) => {
                let object = plan_create(create, actor, now, &mut kinds, &mut max_z, &mut count)?;
                if object.locked {
                    locked.insert(object.id.clone());
                }
                object_ids.push(object.id.clone());
                planned.push(Planned::Create(Box::new(object)));
            }
            sync::mutation::Operation::Update(update) => {
                validate::validate_id(&update.id)?;
                let kind = kinds.get(&update.id).ok_or(StoreError::ObjectNotFound)?;
                let fields = match &update.fields {
                    Some(fields) => validate::parse_update_fields(fields, kind)?,
                    None => Vec::new(),
                };
                let unlocking = fields
                    .iter()
                    .any(|(name, value)| name == "locked" && value == &Value::Bool(false));
                if locked.contains(&update.id)
                    && !unlocking
                    && fields
                        .iter()
                        .any(|(name, _)| !matches!(name.as_str(), "locked" | "z"))
                {
                    return Err(StoreError::Locked);
                }
                if let Some((_, Value::Bool(value))) =
                    fields.iter().find(|(name, _)| name == "locked")
                {
                    if *value {
                        locked.insert(update.id.clone());
                    } else {
                        locked.remove(&update.id);
                    }
                }
                object_ids.push(update.id.clone());
                planned.push(Planned::Update {
                    id: update.id.clone(),
                    fields,
                });
            }
            sync::mutation::Operation::Delete(delete) => {
                validate::validate_id(&delete.id)?;
                if locked.contains(&delete.id) {
                    return Err(StoreError::Locked);
                }
                if kinds.remove(&delete.id).is_none() {
                    return Err(StoreError::ObjectNotFound);
                }
                count = count.saturating_sub(1);
                object_ids.push(delete.id.clone());
                planned.push(Planned::Delete {
                    id: delete.id.clone(),
                });
            }
        }
    }
    if document::exceeds_limit(count) {
        return Err(StoreError::BoardFull);
    }
    Ok((planned, object_ids))
}

fn get_object(txn: &impl ReadTxn, objects: &MapRef, id: &str) -> Result<MapRef, StoreError> {
    match objects.get(txn, id) {
        Some(Out::YMap(map)) => Ok(map),
        _ => Err(StoreError::ObjectNotFound),
    }
}

fn apply_update(
    txn: &mut TransactionMut,
    objects: &MapRef,
    id: &str,
    fields: &[(String, Value)],
    changeset: &mut Changeset,
    now: i64,
) -> Result<(), StoreError> {
    let object = get_object(txn, objects, id)?;
    for (field, after) in fields {
        let before = document::field_json(&object, txn, field)?;
        if &before == after {
            continue;
        }
        document::set_field(txn, &object, field, after)?;
        changeset.updated.push(FieldUpdate {
            id: id.to_owned(),
            field: field.clone(),
            before,
            after: after.clone(),
        });
    }
    object.insert(txn, "updatedAt", now);
    Ok(())
}

fn execute(
    doc: &Doc,
    origin: &str,
    planned: Vec<Planned>,
    object_ids: Vec<String>,
    now: i64,
) -> Result<Outcome, StoreError> {
    let mut changeset = Changeset::default();
    let update = {
        let mut txn = doc.transact_mut_with(origin);
        let objects = txn.get_or_insert_map("objects");
        let mut mutated = false;
        for operation in planned {
            match operation {
                Planned::Create(object) => {
                    document::insert_object(&mut txn, &objects, &object);
                    changeset.created.push(object.id);
                    mutated = true;
                }
                Planned::Update { id, fields } => {
                    apply_update(&mut txn, &objects, &id, &fields, &mut changeset, now)?;
                    mutated = true;
                }
                Planned::Delete { id } => {
                    let object = get_object(&txn, &objects, &id)?;
                    changeset
                        .deleted
                        .push(document::object_json(&object, &txn)?);
                    objects.remove(&mut txn, &id);
                    mutated = true;
                }
            }
        }
        mutated.then(|| txn.encode_update_v1())
    };
    let changeset_json =
        serde_json::to_string(&changeset).map_err(|error| StoreError::Other(error.into()))?;
    Ok(Outcome {
        object_ids,
        changeset_json,
        update,
    })
}

/// Validate a batch, apply it in one transaction, and return the changeset.
pub(crate) fn apply(
    doc: &Doc,
    actor: &str,
    origin: &str,
    mutations: &[sync::Mutation],
    now: i64,
) -> Result<Outcome, StoreError> {
    let snapshot = document::snapshot(doc)?;
    let (planned, object_ids) = plan(snapshot, actor, mutations, now)?;
    execute(doc, origin, planned, object_ids, now)
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod validation_tests;
