//! JSON-compatible board field values shared by document and validation code.
use serde_json::{Map as JsonMap, Number, Value};
use std::{collections::HashMap, sync::Arc};
use yrs::{Any, Number as YrsNumber};

/// Connector anchor positions.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Anchor {
    Top,
    Right,
    Bottom,
    Left,
    Center,
}

impl Anchor {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Top => "top",
            Self::Right => "right",
            Self::Bottom => "bottom",
            Self::Left => "left",
            Self::Center => "center",
        }
    }

    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "top" => Some(Self::Top),
            "right" => Some(Self::Right),
            "bottom" => Some(Self::Bottom),
            "left" => Some(Self::Left),
            "center" => Some(Self::Center),
            _ => None,
        }
    }
}

/// Connector endpoint binding.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Endpoint {
    pub object_id: Option<String>,
    pub anchor: Anchor,
    pub x: f64,
    pub y: f64,
}

impl Endpoint {
    pub(crate) fn to_any(&self) -> Any {
        let mut fields = HashMap::new();
        fields.insert(
            "objectId".to_owned(),
            self.object_id.as_deref().map_or(Any::Null, Any::from),
        );
        fields.insert("anchor".to_owned(), Any::from(self.anchor.as_str()));
        fields.insert("x".to_owned(), number_any(self.x));
        fields.insert("y".to_owned(), number_any(self.y));
        Any::Map(Arc::new(fields))
    }

    pub(crate) fn to_json(&self) -> Value {
        let mut object = JsonMap::new();
        object.insert(
            "objectId".to_owned(),
            self.object_id
                .as_deref()
                .map_or(Value::Null, |id| Value::String(id.to_owned())),
        );
        object.insert(
            "anchor".to_owned(),
            Value::String(self.anchor.as_str().to_owned()),
        );
        object.insert("x".to_owned(), number_json(self.x));
        object.insert("y".to_owned(), number_json(self.y));
        Value::Object(object)
    }
}

/// Object style fields. Absent fields stay absent in the document.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Style {
    pub fill: Option<String>,
    pub stroke: Option<String>,
    pub stroke_width: Option<f64>,
    pub font_size: Option<f64>,
    pub align: Option<String>,
}

impl Style {
    pub(crate) fn to_json(&self) -> Value {
        let mut object = JsonMap::new();
        if let Some(fill) = &self.fill {
            object.insert("fill".to_owned(), Value::String(fill.clone()));
        }
        if let Some(stroke) = &self.stroke {
            object.insert("stroke".to_owned(), Value::String(stroke.clone()));
        }
        if let Some(stroke_width) = self.stroke_width {
            object.insert("strokeWidth".to_owned(), number_json(stroke_width));
        }
        if let Some(font_size) = self.font_size {
            object.insert("fontSize".to_owned(), number_json(font_size));
        }
        if let Some(align) = &self.align {
            object.insert("align".to_owned(), Value::String(align.clone()));
        }
        Value::Object(object)
    }
}

/// Convert a floating-point value to the canonical JSON number form.
pub(crate) fn number_json(value: f64) -> Value {
    match YrsNumber::try_i64(value) {
        YrsNumber::Int(integer) => Value::from(integer),
        YrsNumber::Float(float) => Number::from_f64(float).map_or(Value::Null, Value::Number),
    }
}

pub(crate) fn number_any(value: f64) -> Any {
    Any::Number(YrsNumber::try_i64(value))
}

pub(crate) fn canonicalize(value: Value) -> Value {
    match value {
        Value::Number(number) => number.as_f64().map_or(Value::Null, number_json),
        Value::Array(items) => Value::Array(items.into_iter().map(canonicalize).collect()),
        Value::Object(map) => Value::Object(
            map.into_iter()
                .map(|(key, value)| (key, canonicalize(value)))
                .collect(),
        ),
        other => other,
    }
}
