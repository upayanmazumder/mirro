//! Typed board object fields and their Yjs document representation.
pub(crate) use super::fields::{Anchor, Endpoint, Style, canonicalize, number_json};
use super::{fields, fractional_index};
use crate::persist::store::StoreError;
use serde_json::{Map as JsonMap, Value};
use std::collections::{BTreeMap, HashSet};
use yrs::{
    Any, ArrayPrelim, Doc, Map, MapPrelim, MapRef, Out, ReadTxn, Text, TextPrelim, Transact,
    TransactionMut,
    types::{TextRef, ToJson},
};

pub(crate) const MAX_OBJECTS: usize = 20_000;

/// Full board object in the Yjs document schema.
#[derive(Debug, Clone)]
pub(crate) struct DocumentObject {
    pub id: String,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub rotation: f64,
    pub text: String,
    pub z: String,
    pub parent: Option<String>,
    pub style: Style,
    pub created_by: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub from: Option<Endpoint>,
    pub to: Option<Endpoint>,
    pub points: Vec<f64>,
    pub locked: bool,
}

/// Existing object kinds and ordering bounds of a board document.
#[derive(Debug, Default)]
pub(crate) struct Snapshot {
    pub kinds: BTreeMap<String, String>,
    pub locked: HashSet<String>,
    pub count: usize,
    pub max_z: Option<String>,
}

/// Convert a Yjs value into canonical JSON.
pub(crate) fn any_to_json(value: &Any) -> Result<Value, StoreError> {
    let json = serde_json::to_value(value).map_err(|error| StoreError::Other(error.into()))?;
    Ok(canonicalize(json))
}

fn json_to_any(value: &Value) -> Result<Any, StoreError> {
    serde_json::from_value(value.clone()).map_err(|error| StoreError::Other(error.into()))
}

/// Convert a Yjs output value into canonical JSON.
pub(crate) fn out_json<T: ReadTxn>(txn: &T, value: &Out) -> Result<Value, StoreError> {
    any_to_json(&value.to_json(txn))
}

/// Read one field of an object map, with absent entries represented as null.
pub(crate) fn field_json<T: ReadTxn>(
    object: &MapRef,
    txn: &T,
    field: &str,
) -> Result<Value, StoreError> {
    match object.get(txn, field) {
        Some(value) => out_json(txn, &value),
        None => Ok(Value::Null),
    }
}

/// Serialize every entry of an object map into the Yjs document schema.
pub(crate) fn object_json<T: ReadTxn>(object: &MapRef, txn: &T) -> Result<Value, StoreError> {
    let mut json = JsonMap::new();
    for (key, value) in object.iter(txn) {
        json.insert(key.to_owned(), out_json(txn, &value)?);
    }
    Ok(Value::Object(json))
}

/// Inspect the current object kinds, count, and ordering watermark.
pub(crate) fn snapshot(doc: &Doc) -> Result<Snapshot, StoreError> {
    let txn = doc.transact();
    let Some(objects) = txn.get_map("objects") else {
        return Ok(Snapshot::default());
    };
    let count = usize::try_from(objects.len(&txn))
        .map_err(|_| StoreError::Other(anyhow::anyhow!("object count overflow")))?;
    let mut snapshot = Snapshot {
        kinds: BTreeMap::new(),
        locked: HashSet::new(),
        count,
        max_z: None,
    };
    for (key, value) in objects.iter(&txn) {
        let json = out_json(&txn, &value)?;
        let kind = json
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        snapshot.kinds.insert(key.to_owned(), kind);
        if json.get("locked").and_then(Value::as_bool) == Some(true) {
            snapshot.locked.insert(key.to_owned());
        }
        if let Some(z) = json.get("z").and_then(Value::as_str)
            && fractional_index::is_valid(z)
            && snapshot.max_z.as_deref().is_none_or(|current| z > current)
        {
            snapshot.max_z = Some(z.to_owned());
        }
    }
    Ok(snapshot)
}

/// Allocate an order key after the current maximum.
pub(crate) fn next_order_key(max_z: &mut Option<String>) -> Result<String, StoreError> {
    let key = fractional_index::generate_key_between(max_z.as_deref(), None)
        .map_err(StoreError::Other)?;
    *max_z = Some(key.clone());
    Ok(key)
}

/// Insert a complete object into the root objects map.
pub(crate) fn insert_object(txn: &mut TransactionMut, objects: &MapRef, object: &DocumentObject) {
    let map = objects.insert(txn, object.id.as_str(), MapPrelim::default());
    map.insert(txn, "id", object.id.as_str());
    map.insert(txn, "type", object.kind.as_str());
    map.insert(txn, "x", fields::number_any(object.x));
    map.insert(txn, "y", fields::number_any(object.y));
    map.insert(txn, "w", fields::number_any(object.w));
    map.insert(txn, "h", fields::number_any(object.h));
    map.insert(txn, "rotation", fields::number_any(object.rotation));
    map.insert(txn, "locked", object.locked);
    if object.kind == "path" {
        map.insert(
            txn,
            "points",
            ArrayPrelim::from(object.points.iter().copied().map(fields::number_any)),
        );
    }
    map.insert(txn, "text", TextPrelim::new(object.text.clone()));
    map.insert(txn, "z", object.z.as_str());
    match &object.parent {
        Some(parent) => map.insert(txn, "parent", parent.as_str()),
        None => map.insert(txn, "parent", Any::Null),
    };
    let style = map.insert(txn, "style", MapPrelim::default());
    if let Some(fill) = &object.style.fill {
        style.insert(txn, "fill", fill.as_str());
    }
    if let Some(stroke) = &object.style.stroke {
        style.insert(txn, "stroke", stroke.as_str());
    }
    if let Some(stroke_width) = object.style.stroke_width {
        style.insert(txn, "strokeWidth", fields::number_any(stroke_width));
    }
    if let Some(font_size) = object.style.font_size {
        style.insert(txn, "fontSize", fields::number_any(font_size));
    }
    if let Some(align) = &object.style.align {
        style.insert(txn, "align", align.as_str());
    }
    map.insert(txn, "createdBy", object.created_by.as_str());
    map.insert(txn, "createdAt", object.created_at);
    map.insert(txn, "updatedAt", object.updated_at);
    if let Some(from) = &object.from {
        map.insert(txn, "from", from.to_any());
    }
    if let Some(to) = &object.to {
        map.insert(txn, "to", to.to_any());
    }
}

/// Replace every field of an existing object map with the target object.
pub(crate) fn overwrite_object(txn: &mut TransactionMut, object: &MapRef, target: &DocumentObject) {
    object.insert(txn, "id", target.id.as_str());
    object.insert(txn, "type", target.kind.as_str());
    object.insert(txn, "x", fields::number_any(target.x));
    object.insert(txn, "y", fields::number_any(target.y));
    object.insert(txn, "w", fields::number_any(target.w));
    object.insert(txn, "h", fields::number_any(target.h));
    object.insert(txn, "rotation", fields::number_any(target.rotation));
    object.insert(txn, "locked", target.locked);
    if target.kind == "path" {
        object.insert(
            txn,
            "points",
            ArrayPrelim::from(target.points.iter().copied().map(fields::number_any)),
        );
    } else {
        object.remove(txn, "points");
    }
    set_text(txn, object, &target.text);
    object.insert(txn, "z", target.z.as_str());
    match &target.parent {
        Some(parent) => object.insert(txn, "parent", parent.as_str()),
        None => object.insert(txn, "parent", Any::Null),
    };
    let style = object.insert(txn, "style", MapPrelim::default());
    if let Some(fill) = &target.style.fill {
        style.insert(txn, "fill", fill.as_str());
    }
    if let Some(stroke) = &target.style.stroke {
        style.insert(txn, "stroke", stroke.as_str());
    }
    if let Some(stroke_width) = target.style.stroke_width {
        style.insert(txn, "strokeWidth", fields::number_any(stroke_width));
    }
    if let Some(font_size) = target.style.font_size {
        style.insert(txn, "fontSize", fields::number_any(font_size));
    }
    if let Some(align) = &target.style.align {
        style.insert(txn, "align", align.as_str());
    }
    object.insert(txn, "createdBy", target.created_by.as_str());
    object.insert(txn, "createdAt", target.created_at);
    object.insert(txn, "updatedAt", target.updated_at);
    match &target.from {
        Some(from) => {
            object.insert(txn, "from", from.to_any());
        }
        None => {
            object.remove(txn, "from");
        }
    }
    match &target.to {
        Some(to) => {
            object.insert(txn, "to", to.to_any());
        }
        None => {
            object.remove(txn, "to");
        }
    }
}

/// Set one object field from a canonical JSON value.
pub(crate) fn set_field(
    txn: &mut TransactionMut,
    object: &MapRef,
    field: &str,
    value: &Value,
) -> Result<(), StoreError> {
    match field {
        "text" => set_text(txn, object, value.as_str().unwrap_or_default()),
        "points" => {
            let points = super::validate::parse_points(value)?;
            object.insert(
                txn,
                "points",
                ArrayPrelim::from(points.into_iter().map(fields::number_any)),
            );
        }
        "style" => {
            let style = object.insert(txn, "style", MapPrelim::default());
            if let Some(fields) = value.as_object() {
                for (key, field_value) in fields {
                    style.insert(txn, key.as_str(), json_to_any(field_value)?);
                }
            }
        }
        _ => {
            object.insert(txn, field, json_to_any(value)?);
        }
    }
    Ok(())
}

/// Restore one object field. A null value removes the entry.
pub(crate) fn restore_field(
    txn: &mut TransactionMut,
    object: &MapRef,
    field: &str,
    value: &Value,
) -> Result<(), StoreError> {
    if value.is_null() {
        object.remove(txn, field);
        Ok(())
    } else {
        set_field(txn, object, field, value)
    }
}

fn set_text(txn: &mut TransactionMut, object: &MapRef, value: &str) {
    if let Some(out) = object.get(txn, "text")
        && let Ok(text) = TextRef::try_from(out)
    {
        let len = text.len(txn);
        if len > 0 {
            text.remove_range(txn, 0, len);
        }
        if !value.is_empty() {
            text.insert(txn, 0, value);
        }
        return;
    }
    object.insert(txn, "text", TextPrelim::new(value));
}

/// Check whether the object map has reached the board object limit.
pub(crate) fn exceeds_limit(count: usize) -> bool {
    count > MAX_OBJECTS
}
