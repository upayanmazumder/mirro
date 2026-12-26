use super::{
    MAX_COORDINATE, MAX_ROTATION, invalid, json_number, parse_endpoint, parse_points, parse_style,
    validate_id, validate_kind, validate_order_key, validate_parent, validate_text,
};
use crate::persist::store::StoreError;
use serde_json::Value;

const FIELDS: [&str; 18] = [
    "id",
    "type",
    "x",
    "y",
    "w",
    "h",
    "rotation",
    "text",
    "z",
    "parent",
    "style",
    "locked",
    "points",
    "from",
    "to",
    "createdBy",
    "createdAt",
    "updatedAt",
];
const STYLE_FIELDS: [&str; 5] = ["fill", "stroke", "strokeWidth", "fontSize", "align"];

/// Validate an object read back from the document, so one edited by a client follows the same
/// limits as one created through the mutation path.
/// Absent fields are allowed because readers fall back to defaults for them.
pub(crate) fn parse_live(key: &str, value: &Value) -> Result<(), StoreError> {
    let object = value.as_object().ok_or_else(invalid)?;
    if object.keys().any(|name| !FIELDS.contains(&name.as_str())) {
        return Err(invalid());
    }
    validate_id(key)?;
    if object.get("id").and_then(Value::as_str) != Some(key) {
        return Err(invalid());
    }
    let kind = object
        .get("type")
        .and_then(Value::as_str)
        .ok_or_else(invalid)?;
    validate_kind(kind)?;
    for (name, min, max) in [
        ("x", -MAX_COORDINATE, MAX_COORDINATE),
        ("y", -MAX_COORDINATE, MAX_COORDINATE),
        ("w", 0.0, MAX_COORDINATE),
        ("h", 0.0, MAX_COORDINATE),
        ("rotation", -MAX_ROTATION, MAX_ROTATION),
    ] {
        if let Some(number) = object.get(name) {
            json_number(Some(number), min, max)?;
        }
    }
    if let Some(text) = object.get("text") {
        validate_text(text.as_str().ok_or_else(invalid)?)?;
    }
    if let Some(order) = object.get("z") {
        validate_order_key(order.as_str().ok_or_else(invalid)?)?;
    }
    match object.get("parent") {
        None | Some(Value::Null) => {}
        Some(Value::String(parent)) => validate_parent(parent)?,
        Some(_) => return Err(invalid()),
    }
    match object.get("style") {
        None | Some(Value::Null) => {}
        Some(style) => {
            let fields = style.as_object().ok_or_else(invalid)?;
            if fields
                .keys()
                .any(|name| !STYLE_FIELDS.contains(&name.as_str()))
            {
                return Err(invalid());
            }
            parse_style(style)?;
        }
    }
    if let Some(locked) = object.get("locked") {
        locked.as_bool().ok_or_else(invalid)?;
    }
    if let Some(points) = object.get("points") {
        if kind != "path" {
            return Err(invalid());
        }
        parse_points(points)?;
    }
    for name in ["from", "to"] {
        match object.get(name) {
            None | Some(Value::Null) => {}
            Some(endpoint) => {
                if kind != "connector" {
                    return Err(invalid());
                }
                parse_endpoint(endpoint)?;
            }
        }
    }
    if let Some(author) = object.get("createdBy") {
        let author = author.as_str().ok_or_else(invalid)?;
        if !author.is_empty() {
            validate_id(author)?;
        }
    }
    for name in ["createdAt", "updatedAt"] {
        if let Some(time) = object.get(name) {
            time.as_f64()
                .filter(|t| t.is_finite())
                .ok_or_else(invalid)?;
        }
    }
    Ok(())
}
