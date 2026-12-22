use super::{
    MAX_COORDINATE, check_range, invalid, parse_endpoint, parse_style, proto_struct_to_json,
    validate_order_key, validate_parent, validate_text,
};
use crate::persist::store::StoreError;
use prost_types::value::Kind;
use serde_json::Value;

fn proto_number(value: &prost_types::Value, min: f64, max: f64) -> Result<Value, StoreError> {
    match value.kind.as_ref() {
        Some(Kind::NumberValue(number)) => {
            check_range(*number, min, max)?;
            Ok(super::number_json(*number))
        }
        _ => Err(invalid()),
    }
}

fn update_value(name: &str, raw: &prost_types::Value, kind: &str) -> Result<Value, StoreError> {
    let kind_value = raw.kind.as_ref();
    match name {
        "x" | "y" | "rotation" => proto_number(raw, -MAX_COORDINATE, MAX_COORDINATE),
        "w" | "h" => proto_number(raw, 0.0, MAX_COORDINATE),
        "text" => match kind_value {
            Some(Kind::StringValue(text)) => {
                validate_text(text)?;
                Ok(Value::String(text.clone()))
            }
            _ => Err(invalid()),
        },
        "z" => match kind_value {
            Some(Kind::StringValue(z)) => {
                validate_order_key(z)?;
                Ok(Value::String(z.clone()))
            }
            _ => Err(invalid()),
        },
        "parent" => match kind_value {
            None | Some(Kind::NullValue(_)) => Ok(Value::Null),
            Some(Kind::StringValue(parent)) => {
                validate_parent(parent)?;
                Ok(Value::String(parent.clone()))
            }
            _ => Err(invalid()),
        },
        "locked" => match kind_value {
            Some(Kind::BoolValue(locked)) => Ok(Value::Bool(*locked)),
            _ => Err(invalid()),
        },
        "points" => {
            if kind != "path" {
                return Err(invalid());
            }
            let value = super::value_kind_to_json(kind_value)?;
            let points = super::parse_points(&value)?;
            Ok(Value::Array(
                points.into_iter().map(super::number_json).collect(),
            ))
        }
        "style" => match kind_value {
            Some(Kind::StructValue(fields)) => {
                Ok(parse_style(&proto_struct_to_json(fields)?)?.to_json())
            }
            _ => Err(invalid()),
        },
        "from" | "to" => {
            if kind != "connector" {
                return Err(invalid());
            }
            match kind_value {
                None | Some(Kind::NullValue(_)) => Ok(Value::Null),
                Some(Kind::StructValue(fields)) => {
                    Ok(parse_endpoint(&proto_struct_to_json(fields)?)?.to_json())
                }
                _ => Err(invalid()),
            }
        }
        _ => Err(invalid()),
    }
}

/// Validate and normalize update fields for an object of a known kind.
pub(crate) fn parse_update_fields(
    fields: &prost_types::Struct,
    kind: &str,
) -> Result<Vec<(String, Value)>, StoreError> {
    let mut result = Vec::with_capacity(fields.fields.len());
    for (name, raw) in &fields.fields {
        let value = update_value(name, raw, kind)?;
        result.push((name.clone(), value));
    }
    Ok(result)
}
