use crate::r#gen::sync::{Anchor, BoardObject, Endpoint, ObjectType};
use anyhow::{Context, Result};
use prometheus::IntCounter;
use uuid::Uuid;
use yrs::{Doc, Map, ReadTxn, Transact, types::ToJson};

pub(crate) fn object_count(doc: &Doc) -> Result<i32> {
    let txn = doc.transact();
    let count = txn.get_map("objects").map_or(0, |m| m.len(&txn));
    Ok(i32::try_from(count)?)
}
/// Reads every well-formed object and counts each one that was left out. A malformed object is
/// logged and skipped, so a single bad entry cannot make the rest of the board unreadable.
pub(crate) fn objects_counted(doc: &Doc, board: Uuid, skipped: &IntCounter) -> Vec<BoardObject> {
    read_objects(doc, board, || skipped.inc())
}

#[cfg(test)]
pub(crate) fn objects(doc: &Doc, board: Uuid) -> Vec<BoardObject> {
    read_objects(doc, board, || {})
}

fn read_objects(doc: &Doc, board: Uuid, mut on_skip: impl FnMut()) -> Vec<BoardObject> {
    let txn = doc.transact();
    let Some(map) = txn.get_map("objects") else {
        return Vec::new();
    };
    let mut objects = Vec::new();
    for (key, value) in map.iter(&txn) {
        let read = serde_json::to_value(value.to_json(&txn))
            .map_err(anyhow::Error::from)
            .and_then(|json| read_object(&json));
        match read {
            Ok(object) => objects.push(object),
            Err(error) => {
                on_skip();
                tracing::warn!(%board, object = key, %error, "skipped a malformed board object");
            }
        }
    }
    objects.sort_by(|a, b| a.z.cmp(&b.z).then_with(|| a.id.cmp(&b.id)));
    objects
}
fn read_object(v: &serde_json::Value) -> Result<BoardObject> {
    let string = |key| v[key].as_str().unwrap_or_default().to_owned();
    let number = |key| v[key].as_f64().unwrap_or_default();
    let kind = match v["type"].as_str() {
        Some("sticky") => ObjectType::Sticky,
        Some("rect") => ObjectType::Rect,
        Some("ellipse") => ObjectType::Ellipse,
        Some("text") => ObjectType::Text,
        Some("connector") => ObjectType::Connector,
        Some("frame") => ObjectType::Frame,
        Some("path") => ObjectType::Path,
        _ => anyhow::bail!("unknown board object type"),
    };
    let style = v["style"].as_object().map(|fields| prost_types::Struct {
        fields: fields
            .iter()
            .map(|(k, v)| (k.clone(), proto_value(v)))
            .collect(),
    });
    Ok(BoardObject {
        id: v["id"].as_str().context("missing object id")?.into(),
        r#type: kind.into(),
        x: number("x"),
        y: number("y"),
        w: number("w"),
        h: number("h"),
        rotation: number("rotation"),
        text: string("text"),
        z: string("z"),
        parent: v["parent"].as_str().map(str::to_owned),
        style,
        created_by: string("createdBy"),
        created_at: v["createdAt"].as_i64().unwrap_or_default(),
        updated_at: v["updatedAt"].as_i64().unwrap_or_default(),
        from: endpoint(&v["from"]),
        to: endpoint(&v["to"]),
        points: v["points"]
            .as_array()
            .map(|points| {
                points
                    .iter()
                    .map(|point| point.as_f64().context("invalid path point"))
                    .collect()
            })
            .transpose()?
            .unwrap_or_default(),
        locked: v["locked"].as_bool().unwrap_or(false),
    })
}
fn endpoint(v: &serde_json::Value) -> Option<Endpoint> {
    v.as_object()?;
    let anchor = match v["anchor"].as_str() {
        Some("top") => Anchor::Top,
        Some("right") => Anchor::Right,
        Some("bottom") => Anchor::Bottom,
        Some("left") => Anchor::Left,
        _ => Anchor::Center,
    };
    Some(Endpoint {
        object_id: v["objectId"].as_str().map(str::to_owned),
        anchor: anchor.into(),
        x: v["x"].as_f64().unwrap_or_default(),
        y: v["y"].as_f64().unwrap_or_default(),
    })
}
fn proto_value(v: &serde_json::Value) -> prost_types::Value {
    use prost_types::value::Kind;
    let kind = match v {
        serde_json::Value::Null => Kind::NullValue(0),
        serde_json::Value::Bool(v) => Kind::BoolValue(*v),
        serde_json::Value::Number(v) => Kind::NumberValue(v.as_f64().unwrap_or_default()),
        serde_json::Value::String(v) => Kind::StringValue(v.clone()),
        serde_json::Value::Array(v) => Kind::ListValue(prost_types::ListValue {
            values: v.iter().map(proto_value).collect(),
        }),
        serde_json::Value::Object(v) => Kind::StructValue(prost_types::Struct {
            fields: v.iter().map(|(k, v)| (k.clone(), proto_value(v))).collect(),
        }),
    };
    prost_types::Value { kind: Some(kind) }
}
