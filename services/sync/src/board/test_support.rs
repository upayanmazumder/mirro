use crate::r#gen::sync;
use prost_types::{Struct, Value, value::Kind};
use std::collections::BTreeMap;

pub(crate) fn string(text: &str) -> Value {
    Value {
        kind: Some(Kind::StringValue(text.to_owned())),
    }
}

pub(crate) fn number(value: f64) -> Value {
    Value {
        kind: Some(Kind::NumberValue(value)),
    }
}

pub(crate) fn null() -> Value {
    Value {
        kind: Some(Kind::NullValue(0)),
    }
}

pub(crate) fn structure(fields: &[(&str, Value)]) -> Value {
    Value {
        kind: Some(Kind::StructValue(Struct {
            fields: fields
                .iter()
                .map(|(key, value)| ((*key).to_owned(), value.clone()))
                .collect(),
        })),
    }
}

pub(crate) fn object(kind: sync::ObjectType, x: f64) -> sync::BoardObject {
    sync::BoardObject {
        id: String::new(),
        r#type: kind.into(),
        x,
        y: 0.0,
        w: 100.0,
        h: 50.0,
        rotation: 0.0,
        text: String::new(),
        z: String::new(),
        parent: None,
        style: None,
        created_by: String::new(),
        created_at: 0,
        updated_at: 0,
        from: None,
        to: None,
        points: Vec::new(),
        locked: false,
    }
}

pub(crate) fn endpoint(anchor: sync::Anchor) -> sync::Endpoint {
    sync::Endpoint {
        object_id: None,
        anchor: anchor.into(),
        x: 1.0,
        y: 2.0,
    }
}

pub(crate) fn create(object: sync::BoardObject) -> sync::Mutation {
    sync::Mutation {
        operation: Some(sync::mutation::Operation::Create(object)),
    }
}

pub(crate) fn update(id: &str, fields: &[(&str, Value)]) -> sync::Mutation {
    let fields = fields
        .iter()
        .map(|(key, value)| ((*key).to_owned(), value.clone()))
        .collect::<BTreeMap<_, _>>();
    sync::Mutation {
        operation: Some(sync::mutation::Operation::Update(sync::UpdateMutation {
            id: id.to_owned(),
            fields: Some(Struct { fields }),
        })),
    }
}

pub(crate) fn delete(id: &str) -> sync::Mutation {
    sync::Mutation {
        operation: Some(sync::mutation::Operation::Delete(sync::DeleteMutation {
            id: id.to_owned(),
        })),
    }
}
