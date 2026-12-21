use super::{
    MAX_COORDINATE, MAX_ROTATION, check_range, invalid, parse_style, proto_struct_to_json,
    validate_id, validate_order_key, validate_parent, validate_text,
};
use crate::{
    board::document::{Anchor, Endpoint, Style},
    r#gen::sync,
    persist::store::StoreError,
};

/// Validated create input before sync allocates ids, order keys, and timestamps.
pub(crate) struct CreateValues {
    pub id: Option<String>,
    pub z: Option<String>,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub rotation: f64,
    pub text: String,
    pub parent: Option<String>,
    pub style: Style,
    pub from: Option<Endpoint>,
    pub to: Option<Endpoint>,
    pub points: Vec<f64>,
    pub locked: bool,
}

fn object_type(value: i32) -> Result<&'static str, StoreError> {
    match sync::ObjectType::try_from(value) {
        Ok(sync::ObjectType::Sticky) => Ok("sticky"),
        Ok(sync::ObjectType::Rect) => Ok("rect"),
        Ok(sync::ObjectType::Ellipse) => Ok("ellipse"),
        Ok(sync::ObjectType::Text) => Ok("text"),
        Ok(sync::ObjectType::Connector) => Ok("connector"),
        Ok(sync::ObjectType::Frame) => Ok("frame"),
        Ok(sync::ObjectType::Path) => Ok("path"),
        _ => Err(invalid()),
    }
}

fn proto_anchor(value: i32) -> Result<Anchor, StoreError> {
    match sync::Anchor::try_from(value) {
        Ok(sync::Anchor::Top) => Ok(Anchor::Top),
        Ok(sync::Anchor::Right) => Ok(Anchor::Right),
        Ok(sync::Anchor::Bottom) => Ok(Anchor::Bottom),
        Ok(sync::Anchor::Left) => Ok(Anchor::Left),
        Ok(sync::Anchor::Center) => Ok(Anchor::Center),
        _ => Err(invalid()),
    }
}

fn proto_endpoint(endpoint: Option<&sync::Endpoint>) -> Result<Option<Endpoint>, StoreError> {
    let Some(endpoint) = endpoint else {
        return Ok(None);
    };
    let object_id = match &endpoint.object_id {
        Some(id) => {
            validate_id(id)?;
            Some(id.clone())
        }
        None => None,
    };
    let anchor = proto_anchor(endpoint.anchor)?;
    check_range(endpoint.x, -MAX_COORDINATE, MAX_COORDINATE)?;
    check_range(endpoint.y, -MAX_COORDINATE, MAX_COORDINATE)?;
    Ok(Some(Endpoint {
        object_id,
        anchor,
        x: endpoint.x,
        y: endpoint.y,
    }))
}

/// Validate a create mutation object.
pub(crate) fn parse_create(object: &sync::BoardObject) -> Result<CreateValues, StoreError> {
    let id = if object.id.is_empty() {
        None
    } else {
        validate_id(&object.id)?;
        Some(object.id.clone())
    };
    let z = if object.z.is_empty() {
        None
    } else {
        validate_order_key(&object.z)?;
        Some(object.z.clone())
    };
    let kind = object_type(object.r#type)?;
    if kind == "path" {
        if !(4..=4000).contains(&object.points.len()) || !object.points.len().is_multiple_of(2) {
            return Err(invalid());
        }
        for point in &object.points {
            check_range(*point, -MAX_COORDINATE, MAX_COORDINATE)?;
        }
    } else if !object.points.is_empty() {
        return Err(invalid());
    }
    check_range(object.x, -MAX_COORDINATE, MAX_COORDINATE)?;
    check_range(object.y, -MAX_COORDINATE, MAX_COORDINATE)?;
    check_range(object.w, 0.0, MAX_COORDINATE)?;
    check_range(object.h, 0.0, MAX_COORDINATE)?;
    check_range(object.rotation, -MAX_ROTATION, MAX_ROTATION)?;
    validate_text(&object.text)?;
    let parent = match &object.parent {
        Some(parent) => {
            validate_parent(parent)?;
            Some(parent.clone())
        }
        None => None,
    };
    let style = match &object.style {
        Some(style) => parse_style(&proto_struct_to_json(style)?)?,
        None => Style::default(),
    };
    let from = proto_endpoint(object.from.as_ref())?;
    let to = proto_endpoint(object.to.as_ref())?;
    if kind != "connector" && (from.is_some() || to.is_some()) {
        return Err(invalid());
    }
    Ok(CreateValues {
        id,
        z,
        kind: kind.to_owned(),
        x: object.x,
        y: object.y,
        w: object.w,
        h: object.h,
        rotation: object.rotation,
        text: object.text.clone(),
        parent,
        style,
        from,
        to,
        points: object.points.clone(),
        locked: object.locked,
    })
}
