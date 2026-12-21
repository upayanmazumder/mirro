//! Shared validation helpers for mutation inputs, changeset fields, and objects.
mod create;
mod restore;
mod update;

use super::{
    document::{Anchor, Endpoint, Style, number_json},
    fractional_index,
};
use crate::persist::store::StoreError;
use prost_types::value::Kind;
use serde_json::{Map as JsonMap, Value};

pub(crate) use create::parse_create;
pub(crate) use restore::{parse_deleted, restorable_value};
pub(crate) use update::parse_update_fields;

pub(super) const MAX_COORDINATE: f64 = 10_000_000.0;
pub(super) const MAX_ROTATION: f64 = 10_000_000.0;
const MAX_TEXT: usize = 10_000;
const MAX_ID: usize = 128;
const MAX_ORDER_KEY: usize = 256;
const MAX_STYLE_TEXT: usize = 100;
const MIN_FONT_SIZE: f64 = 1.0;
const MAX_FONT_SIZE: f64 = 1_000.0;

pub(super) fn invalid() -> StoreError {
    StoreError::Validation
}

pub(super) fn check_range(value: f64, min: f64, max: f64) -> Result<(), StoreError> {
    if value.is_finite() && (min..=max).contains(&value) {
        Ok(())
    } else {
        Err(invalid())
    }
}

pub(crate) fn validate_id(id: &str) -> Result<(), StoreError> {
    if id.is_empty() || id.len() > MAX_ID || id.chars().any(char::is_control) {
        return Err(invalid());
    }
    Ok(())
}

pub(super) fn validate_parent(parent: &str) -> Result<(), StoreError> {
    validate_id(parent)
}

pub(super) fn validate_order_key(z: &str) -> Result<(), StoreError> {
    if z.is_empty() || z.len() > MAX_ORDER_KEY || !fractional_index::is_valid(z) {
        return Err(invalid());
    }
    Ok(())
}

pub(super) fn validate_text(text: &str) -> Result<(), StoreError> {
    if text.chars().count() > MAX_TEXT {
        return Err(invalid());
    }
    Ok(())
}

fn validate_style_text(value: &Value) -> Result<String, StoreError> {
    let text = value.as_str().ok_or_else(invalid)?;
    if text.chars().count() > MAX_STYLE_TEXT {
        return Err(invalid());
    }
    Ok(text.to_owned())
}

pub(crate) fn validate_kind(kind: &str) -> Result<(), StoreError> {
    if matches!(
        kind,
        "sticky" | "rect" | "ellipse" | "text" | "connector" | "frame" | "path"
    ) {
        Ok(())
    } else {
        Err(invalid())
    }
}

fn value_kind_to_json(kind: Option<&Kind>) -> Result<Value, StoreError> {
    match kind {
        None | Some(Kind::NullValue(_)) => Ok(Value::Null),
        Some(Kind::NumberValue(number)) => {
            if !number.is_finite() {
                return Err(invalid());
            }
            Ok(number_json(*number))
        }
        Some(Kind::StringValue(text)) => Ok(Value::String(text.clone())),
        Some(Kind::BoolValue(flag)) => Ok(Value::Bool(*flag)),
        Some(Kind::StructValue(fields)) => proto_struct_to_json(fields),
        Some(Kind::ListValue(list)) => list
            .values
            .iter()
            .map(|value| value_kind_to_json(value.kind.as_ref()))
            .collect::<Result<Vec<_>, _>>()
            .map(Value::Array),
    }
}

pub(super) fn proto_struct_to_json(fields: &prost_types::Struct) -> Result<Value, StoreError> {
    let mut object = JsonMap::new();
    for (key, value) in &fields.fields {
        object.insert(key.clone(), value_kind_to_json(value.kind.as_ref())?);
    }
    Ok(Value::Object(object))
}

pub(super) fn parse_style(value: &Value) -> Result<Style, StoreError> {
    let object = value.as_object().ok_or_else(invalid)?;
    let mut style = Style::default();
    if let Some(fill) = object.get("fill") {
        style.fill = Some(validate_style_text(fill)?);
    }
    if let Some(stroke) = object.get("stroke") {
        style.stroke = Some(validate_style_text(stroke)?);
    }
    if let Some(stroke_width) = object.get("strokeWidth") {
        let number = stroke_width.as_f64().ok_or_else(invalid)?;
        check_range(number, 1.0, 24.0)?;
        style.stroke_width = Some(number);
    }
    if let Some(font_size) = object.get("fontSize") {
        let number = font_size.as_f64().ok_or_else(invalid)?;
        check_range(number, MIN_FONT_SIZE, MAX_FONT_SIZE)?;
        style.font_size = Some(number);
    }
    if let Some(align) = object.get("align") {
        let align = align.as_str().ok_or_else(invalid)?;
        if !matches!(align, "left" | "center" | "right") {
            return Err(invalid());
        }
        style.align = Some(align.to_owned());
    }
    Ok(style)
}

pub(super) fn parse_points(value: &Value) -> Result<Vec<f64>, StoreError> {
    let points = value.as_array().ok_or_else(invalid)?;
    if !(4..=4000).contains(&points.len()) || !points.len().is_multiple_of(2) {
        return Err(invalid());
    }
    points
        .iter()
        .map(|point| json_number(Some(point), -MAX_COORDINATE, MAX_COORDINATE))
        .collect()
}

pub(super) fn json_number(value: Option<&Value>, min: f64, max: f64) -> Result<f64, StoreError> {
    let number = value.and_then(Value::as_f64).ok_or_else(invalid)?;
    check_range(number, min, max)?;
    Ok(number)
}

pub(super) fn parse_endpoint(value: &Value) -> Result<Endpoint, StoreError> {
    let object = value.as_object().ok_or_else(invalid)?;
    let object_id = match object.get("objectId") {
        None | Some(Value::Null) => None,
        Some(Value::String(id)) => {
            validate_id(id)?;
            Some(id.clone())
        }
        _ => return Err(invalid()),
    };
    let anchor = object
        .get("anchor")
        .and_then(Value::as_str)
        .and_then(Anchor::parse)
        .ok_or_else(invalid)?;
    let x = json_number(object.get("x"), -MAX_COORDINATE, MAX_COORDINATE)?;
    let y = json_number(object.get("y"), -MAX_COORDINATE, MAX_COORDINATE)?;
    Ok(Endpoint {
        object_id,
        anchor,
        x,
        y,
    })
}
