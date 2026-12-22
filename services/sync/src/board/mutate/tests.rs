use super::*;
use crate::{
    board::{
        document,
        test_support::{create, delete, endpoint, null, number, object, string, structure, update},
    },
    r#gen::sync,
};
use serde_json::{Value, json};
use uuid::Uuid;
use yrs::{Doc, Map, Out, ReadTxn, Transact};

const NOW: i64 = 1_700_000_000_000;

fn actor() -> String {
    Uuid::new_v4().to_string()
}

fn close(actual: f64, expected: f64) -> bool {
    (actual - expected).abs() < 1e-9
}

#[test]
fn applies_batch_in_order_and_builds_changeset() -> anyhow::Result<()> {
    let doc = Doc::new();
    let actor = actor();
    let mut sticky = object(sync::ObjectType::Sticky, 10.0);
    sticky.text = "first".to_owned();
    sticky.created_by = "ignored".to_owned();
    sticky.created_at = 5;
    sticky.updated_at = 6;
    let mut rect = object(sync::ObjectType::Rect, 20.0);
    rect.id = "rect-1".to_owned();
    rect.z = "a5".to_owned();
    let mut ellipse = object(sync::ObjectType::Ellipse, 30.0);
    ellipse.id = "drop-me".to_owned();
    let mutations = vec![
        create(sticky),
        create(rect),
        update("rect-1", &[("x", number(123.0)), ("text", string("moved"))]),
        create(ellipse),
        delete("drop-me"),
    ];
    let outcome = apply(&doc, &actor, "api:test", &mutations, NOW)?;
    assert!(outcome.update.is_some());
    let allocated = outcome.object_ids[0].clone();
    assert_eq!(allocated.len(), 26);
    assert!(allocated.chars().all(|c| c.is_ascii_alphanumeric()));
    assert_eq!(
        outcome.object_ids,
        vec![
            allocated.clone(),
            "rect-1".to_owned(),
            "rect-1".to_owned(),
            "drop-me".to_owned(),
            "drop-me".to_owned(),
        ]
    );
    let changeset: Value = serde_json::from_str(&outcome.changeset_json)?;
    assert_eq!(
        changeset["created"],
        json!([allocated, "rect-1", "drop-me"])
    );
    assert_eq!(
        changeset["updated"],
        json!([
            {"id": "rect-1", "field": "text", "before": "", "after": "moved"},
            {"id": "rect-1", "field": "x", "before": 20, "after": 123}
        ])
    );
    let deleted = &changeset["deleted"][0];
    assert_eq!(deleted["id"], "drop-me");
    assert_eq!(deleted["type"], "ellipse");
    assert_eq!(deleted["createdBy"], actor.as_str());
    assert_eq!(deleted["createdAt"], NOW);
    assert_eq!(deleted["parent"], Value::Null);
    assert_eq!(deleted["style"], json!({}));
    let objects = document::snapshot(&doc)?;
    assert_eq!(objects.count, 2);
    assert_eq!(
        objects.kinds.get("rect-1").map(String::as_str),
        Some("rect")
    );
    let txn = doc.transact();
    let map = txn
        .get_map("objects")
        .ok_or_else(|| anyhow::anyhow!("missing objects"))?;
    let Some(Out::YMap(stored)) = map.get(&txn, &allocated) else {
        anyhow::bail!("missing sticky");
    };
    assert!(matches!(stored.get(&txn, "text"), Some(Out::YText(_))));
    assert!(matches!(stored.get(&txn, "style"), Some(Out::YMap(_))));
    let Some(Out::YMap(stored_rect)) = map.get(&txn, "rect-1") else {
        anyhow::bail!("missing rect");
    };
    let rect_text = stored_rect
        .get(&txn, "text")
        .ok_or_else(|| anyhow::anyhow!("missing rect text"))?;
    assert_eq!(document::out_json(&txn, &rect_text)?, json!("moved"));
    Ok(())
}

#[test]
fn allocates_ascending_order_keys_and_sync_owned_metadata() -> anyhow::Result<()> {
    let doc = Doc::new();
    let actor = actor();
    let mut first = object(sync::ObjectType::Sticky, 1.0);
    first.created_by = "attacker".to_owned();
    first.created_at = 1;
    first.updated_at = 2;
    let mutations = vec![
        create(first),
        create(object(sync::ObjectType::Rect, 2.0)),
        create(object(sync::ObjectType::Ellipse, 3.0)),
    ];
    let outcome = apply(&doc, &actor, "api:test", &mutations, NOW)?;
    let objects = crate::board::schema::objects(&doc, uuid::Uuid::nil());
    assert_eq!(objects.len(), 3);
    assert!(values_ascending(&outcome.object_ids, &objects));
    for object in &objects {
        assert!(crate::board::fractional_index::is_valid(&object.z));
        assert_eq!(object.created_by, actor);
        assert_eq!(object.created_at, NOW);
        assert_eq!(object.updated_at, NOW);
    }
    Ok(())
}

fn values_ascending(ids: &[String], objects: &[sync::BoardObject]) -> bool {
    let mut last = String::new();
    for object in objects {
        if ids.contains(&object.id) && object.z <= last {
            return false;
        }
        last.clone_from(&object.z);
    }
    true
}

#[test]
fn updates_text_style_parent_and_endpoints() -> anyhow::Result<()> {
    let doc = Doc::new();
    let actor = actor();
    let mut connector = object(sync::ObjectType::Connector, 4.0);
    connector.id = "connector-1".to_owned();
    let mut from = endpoint(sync::Anchor::Right);
    from.object_id = Some("frame-1".to_owned());
    connector.from = Some(from);
    let mut sticky = object(sync::ObjectType::Sticky, 5.0);
    sticky.id = "sticky-1".to_owned();
    sticky.parent = Some("frame-1".to_owned());
    sticky.style = Some(prost_types::Struct {
        fields: [("fill".to_owned(), string("#FFF"))].into_iter().collect(),
    });
    apply(
        &doc,
        &actor,
        "api:test",
        &[create(connector), create(sticky)],
        NOW,
    )?;
    let mutations = vec![
        update(
            "sticky-1",
            &[
                ("text", string("changed")),
                ("parent", null()),
                (
                    "style",
                    structure(&[("fill", string("#000")), ("fontSize", number(12.0))]),
                ),
            ],
        ),
        update(
            "connector-1",
            &[(
                "to",
                structure(&[
                    ("objectId", null()),
                    ("anchor", string("top")),
                    ("x", number(3.0)),
                    ("y", number(4.0)),
                ]),
            )],
        ),
    ];
    let outcome = apply(&doc, &actor, "api:test", &mutations, NOW + 1000)?;
    let changeset: Value = serde_json::from_str(&outcome.changeset_json)?;
    let updated = changeset["updated"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("missing updated"))?;
    assert!(contains_update(
        updated,
        "parent",
        &json!("frame-1"),
        &Value::Null
    ));
    assert!(contains_update(
        updated,
        "style",
        &json!({"fill": "#FFF"}),
        &json!({"fill": "#000", "fontSize": 12})
    ));
    let objects = crate::board::schema::objects(&doc, uuid::Uuid::nil());
    let sticky = objects
        .iter()
        .find(|object| object.id == "sticky-1")
        .ok_or_else(|| anyhow::anyhow!("missing sticky"))?;
    assert_eq!(sticky.text, "changed");
    assert_eq!(sticky.parent, None);
    assert_eq!(sticky.created_at, NOW);
    assert_eq!(sticky.updated_at, NOW + 1000);
    let style = sticky
        .style
        .as_ref()
        .ok_or_else(|| anyhow::anyhow!("missing style"))?;
    assert_eq!(style.fields.len(), 2);
    let connector = objects
        .iter()
        .find(|object| object.id == "connector-1")
        .ok_or_else(|| anyhow::anyhow!("missing connector"))?;
    let from = connector
        .from
        .as_ref()
        .ok_or_else(|| anyhow::anyhow!("missing from"))?;
    assert_eq!(from.object_id.as_deref(), Some("frame-1"));
    assert_eq!(sync::Anchor::try_from(from.anchor), Ok(sync::Anchor::Right));
    let to = connector
        .to
        .as_ref()
        .ok_or_else(|| anyhow::anyhow!("missing to"))?;
    assert_eq!(sync::Anchor::try_from(to.anchor), Ok(sync::Anchor::Top));
    assert!(close(to.x, 3.0));
    Ok(())
}

fn contains_update(updates: &[Value], field: &str, before: &Value, after: &Value) -> bool {
    updates.iter().any(|entry| {
        entry["field"] == field && &entry["before"] == before && &entry["after"] == after
    })
}

#[test]
fn update_sets_updated_at_without_field_changes() -> anyhow::Result<()> {
    let doc = Doc::new();
    let actor = actor();
    let mut sticky = object(sync::ObjectType::Sticky, 20.0);
    sticky.id = "sticky-1".to_owned();
    apply(&doc, &actor, "api:test", &[create(sticky)], NOW)?;
    let outcome = apply(
        &doc,
        &actor,
        "api:test",
        &[update("sticky-1", &[("x", number(20.0))])],
        NOW + 1,
    )?;
    assert!(outcome.update.is_some());
    let changeset: Value = serde_json::from_str(&outcome.changeset_json)?;
    assert_eq!(changeset["updated"], json!([]));
    let objects = crate::board::schema::objects(&doc, uuid::Uuid::nil());
    assert_eq!(objects[0].created_at, NOW);
    assert_eq!(objects[0].updated_at, NOW + 1);
    Ok(())
}
