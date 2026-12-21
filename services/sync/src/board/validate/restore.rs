use super::{
    MAX_COORDINATE, MAX_ROTATION, check_range, invalid, json_number, parse_endpoint, parse_style,
    validate_id, validate_kind, validate_order_key, validate_parent, validate_text,
};
use crate::{
    board::document::{self, DocumentObject, Style},
    persist::store::StoreError,
};
use serde_json::Value;

/// Validate a before or after value inside a changeset field update.
pub(crate) fn restorable_value(
    field: &str,
    value: &Value,
    kind: Option<&str>,
) -> Result<Value, StoreError> {
    let value = document::canonicalize(value.clone());
    if value.is_null() {
        return Ok(Value::Null);
    }
    match field {
        "x" | "y" | "rotation" => {
            let number = value.as_f64().ok_or_else(invalid)?;
            check_range(number, -MAX_COORDINATE, MAX_COORDINATE)?;
            Ok(super::number_json(number))
        }
        "w" | "h" => {
            let number = value.as_f64().ok_or_else(invalid)?;
            check_range(number, 0.0, MAX_COORDINATE)?;
            Ok(super::number_json(number))
        }
        "text" => {
            let text = value.as_str().ok_or_else(invalid)?;
            validate_text(text)?;
            Ok(Value::String(text.to_owned()))
        }
        "z" => {
            let z = value.as_str().ok_or_else(invalid)?;
            validate_order_key(z)?;
            Ok(Value::String(z.to_owned()))
        }
        "parent" => {
            let parent = value.as_str().ok_or_else(invalid)?;
            validate_parent(parent)?;
            Ok(Value::String(parent.to_owned()))
        }
        "style" => Ok(parse_style(&value)?.to_json()),
        "locked" => value.as_bool().map(Value::Bool).ok_or_else(invalid),
        "points" => {
            if kind.is_some_and(|value| value != "path") {
                return Err(invalid());
            }
            Ok(Value::Array(
                super::parse_points(&value)?
                    .into_iter()
                    .map(super::number_json)
                    .collect(),
            ))
        }
        "from" | "to" => {
            if kind.is_some_and(|value| value != "connector") {
                return Err(invalid());
            }
            Ok(parse_endpoint(&value)?.to_json())
        }
        _ => Err(invalid()),
    }
}

fn optional_i64(value: Option<&Value>) -> Result<i64, StoreError> {
    match value {
        None | Some(Value::Null) => Ok(0),
        Some(value) => value.as_i64().ok_or_else(invalid),
    }
}

/// Parse a deleted object snapshot from a changeset.
pub(crate) fn parse_deleted(value: &Value) -> Result<DocumentObject, StoreError> {
    let object = value.as_object().ok_or_else(invalid)?;
    let text_field = |key: &str| object.get(key).and_then(Value::as_str);
    let id = text_field("id").ok_or_else(invalid)?;
    validate_id(id)?;
    let kind = text_field("type").ok_or_else(invalid)?;
    validate_kind(kind)?;
    let pos_x = json_number(object.get("x"), -MAX_COORDINATE, MAX_COORDINATE)?;
    let pos_y = json_number(object.get("y"), -MAX_COORDINATE, MAX_COORDINATE)?;
    let width = json_number(object.get("w"), 0.0, MAX_COORDINATE)?;
    let height = json_number(object.get("h"), 0.0, MAX_COORDINATE)?;
    let rotation = match object.get("rotation") {
        None | Some(Value::Null) => 0.0,
        Some(value) => json_number(Some(value), -MAX_ROTATION, MAX_ROTATION)?,
    };
    let text = text_field("text").ok_or_else(invalid)?;
    validate_text(text)?;
    let order = text_field("z").unwrap_or_default().to_owned();
    if !order.is_empty() {
        validate_order_key(&order)?;
    }
    let parent = match object.get("parent") {
        None | Some(Value::Null) => None,
        Some(Value::String(parent)) => {
            validate_parent(parent)?;
            Some(parent.clone())
        }
        _ => return Err(invalid()),
    };
    let style = match object.get("style") {
        None | Some(Value::Null) => Style::default(),
        Some(style) => parse_style(style)?,
    };
    let created_by = text_field("createdBy").unwrap_or_default().to_owned();
    let created_at = optional_i64(object.get("createdAt"))?;
    let updated_at = optional_i64(object.get("updatedAt"))?;
    let connector = kind == "connector";
    let mut endpoints = [None, None];
    for (index, key) in ["from", "to"].into_iter().enumerate() {
        endpoints[index] = match object.get(key) {
            None | Some(Value::Null) => None,
            Some(endpoint) => {
                if !connector {
                    return Err(invalid());
                }
                Some(parse_endpoint(endpoint)?)
            }
        };
    }
    let [from, to] = endpoints;
    let points = match object.get("points") {
        Some(value) if kind == "path" => super::parse_points(value)?,
        None if kind != "path" => Vec::new(),
        _ => return Err(invalid()),
    };
    let locked = match object.get("locked") {
        None => false,
        Some(value) => value.as_bool().ok_or_else(invalid)?,
    };
    Ok(DocumentObject {
        id: id.to_owned(),
        kind: kind.to_owned(),
        x: pos_x,
        y: pos_y,
        w: width,
        h: height,
        rotation,
        text: text.to_owned(),
        z: order,
        parent,
        style,
        created_by,
        created_at,
        updated_at,
        from,
        to,
        points,
        locked,
    })
}
