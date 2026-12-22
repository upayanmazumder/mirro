use super::*;
use crate::{
    board::{
        changeset::Changeset,
        document::snapshot,
        mutate::{self, Outcome},
        schema,
        test_support::{create, delete, number, object, string, update},
    },
    r#gen::sync,
    persist::store::StoreError,
};
use serde_json::json;
use uuid::Uuid;
use yrs::Doc;

const NOW: i64 = 1_700_000_000_000;

fn actor() -> String {
    Uuid::new_v4().to_string()
}

fn close(actual: f64, expected: f64) -> bool {
    (actual - expected).abs() < 1e-9
}

fn setup(actor: &str) -> anyhow::Result<Doc> {
    let doc = Doc::new();
    let mut old = object(sync::ObjectType::Sticky, 0.0);
    old.id = "old".to_owned();
    old.text = "old".to_owned();
    let mut gone = object(sync::ObjectType::Rect, 7.0);
    gone.id = "gone".to_owned();
    gone.text = "gone".to_owned();
    mutate::apply(&doc, actor, "test", &[create(old), create(gone)], NOW)?;
    Ok(doc)
}

fn ai_changeset(doc: &Doc, actor: &str) -> anyhow::Result<Changeset> {
    let mut new = object(sync::ObjectType::Sticky, 10.0);
    new.id = "new".to_owned();
    new.text = "ai".to_owned();
    let mutations = vec![
        create(new),
        update("old", &[("x", number(99.0)), ("text", string("edited"))]),
        delete("gone"),
    ];
    let outcome: Outcome = mutate::apply(doc, actor, "ai:job", &mutations, NOW + 1000)?;
    Ok(serde_json::from_str(&outcome.changeset_json)?)
}

#[test]
fn revert_round_trip_restores_objects_fields_and_order() -> anyhow::Result<()> {
    let actor = actor();
    let doc = setup(&actor)?;
    let changeset = ai_changeset(&doc, &actor)?;
    let outcome = apply(&doc, "api:user", &changeset, NOW + 2000)?;
    assert_eq!(outcome.reverted, 4);
    assert_eq!(outcome.skipped_conflicts, 0);
    assert!(outcome.update.is_some());
    let objects = schema::objects(&doc, uuid::Uuid::nil());
    assert_eq!(objects.len(), 2);
    assert!(objects.iter().all(|object| object.id != "new"));
    let old = objects
        .iter()
        .find(|object| object.id == "old")
        .ok_or_else(|| anyhow::anyhow!("missing old"))?;
    assert_eq!(old.text, "old");
    assert!(close(old.x, 0.0));
    assert_eq!(old.created_at, NOW);
    assert_eq!(old.updated_at, NOW + 2000);
    let gone = objects
        .iter()
        .find(|object| object.id == "gone")
        .ok_or_else(|| anyhow::anyhow!("missing gone"))?;
    assert_eq!(gone.text, "gone");
    assert!(close(gone.x, 7.0));
    assert_eq!(gone.created_at, NOW);
    assert_eq!(gone.updated_at, NOW);
    Ok(())
}

#[test]
fn revert_skips_conflicting_fields_and_objects() -> anyhow::Result<()> {
    let actor = actor();
    let doc = setup(&actor)?;
    let changeset = ai_changeset(&doc, &actor)?;
    let mut replacement = object(sync::ObjectType::Rect, 3.0);
    replacement.id = "gone".to_owned();
    replacement.text = "human".to_owned();
    mutate::apply(
        &doc,
        &actor,
        "api:human",
        &[
            update("old", &[("x", number(50.0))]),
            delete("new"),
            create(replacement),
        ],
        NOW + 2000,
    )?;
    let outcome = apply(&doc, "api:user", &changeset, NOW + 3000)?;
    assert_eq!(outcome.reverted, 1);
    assert_eq!(outcome.skipped_conflicts, 3);
    let objects = schema::objects(&doc, uuid::Uuid::nil());
    assert!(objects.iter().all(|object| object.id != "new"));
    let old = objects
        .iter()
        .find(|object| object.id == "old")
        .ok_or_else(|| anyhow::anyhow!("missing old"))?;
    assert_eq!(old.text, "old");
    assert!(close(old.x, 50.0));
    assert_eq!(old.updated_at, NOW + 3000);
    let gone = objects
        .iter()
        .find(|object| object.id == "gone")
        .ok_or_else(|| anyhow::anyhow!("missing gone"))?;
    assert_eq!(gone.text, "human");
    Ok(())
}

#[test]
fn second_revert_reports_only_conflicts_and_no_update() -> anyhow::Result<()> {
    let actor = actor();
    let doc = setup(&actor)?;
    let changeset = ai_changeset(&doc, &actor)?;
    apply(&doc, "api:user", &changeset, NOW + 2000)?;
    let outcome = apply(&doc, "api:user", &changeset, NOW + 3000)?;
    assert_eq!(outcome.reverted, 0);
    assert_eq!(outcome.skipped_conflicts, 4);
    assert!(outcome.update.is_none());
    Ok(())
}

#[test]
fn revert_recreates_deleted_object_with_fresh_order_key() -> anyhow::Result<()> {
    let doc = Doc::new();
    let changeset: Changeset = serde_json::from_value(json!({
        "created": [],
        "updated": [],
        "deleted": [{
            "id": "restored",
            "type": "sticky",
            "x": 1,
            "y": 2,
            "w": 3,
            "h": 4,
            "text": "hello",
            "parent": null,
            "style": {}
        }]
    }))?;
    let outcome = apply(&doc, "api:user", &changeset, NOW)?;
    assert_eq!(outcome.reverted, 1);
    assert_eq!(outcome.skipped_conflicts, 0);
    let objects = schema::objects(&doc, uuid::Uuid::nil());
    assert_eq!(objects.len(), 1);
    assert_eq!(objects[0].id, "restored");
    assert!(crate::board::fractional_index::is_valid(&objects[0].z));
    assert_eq!(objects[0].text, "hello");
    Ok(())
}

#[test]
fn revert_rejects_invalid_changesets_before_applying() -> anyhow::Result<()> {
    let actor = actor();
    let doc = setup(&actor)?;
    let before = snapshot(&doc)?;
    let cases = vec![
        Changeset {
            created: vec![String::new()],
            ..Changeset::default()
        },
        Changeset {
            updated: vec![crate::board::changeset::FieldUpdate {
                id: "old".to_owned(),
                field: "unknown".to_owned(),
                before: json!(1),
                after: json!(2),
            }],
            ..Changeset::default()
        },
        Changeset {
            updated: vec![crate::board::changeset::FieldUpdate {
                id: "old".to_owned(),
                field: "from".to_owned(),
                before: json!({"objectId": null, "anchor": "top", "x": 0, "y": 0}),
                after: json!({"objectId": null, "anchor": "top", "x": 0, "y": 0}),
            }],
            ..Changeset::default()
        },
        Changeset {
            deleted: vec![json!({"id": "broken"})],
            ..Changeset::default()
        },
    ];
    for changeset in cases {
        let error = apply(&doc, "api:user", &changeset, NOW);
        assert!(matches!(error, Err(StoreError::Validation)));
    }
    assert_eq!(snapshot(&doc)?.count, before.count);
    Ok(())
}

#[test]
fn revert_restores_chained_field_updates_in_reverse() -> anyhow::Result<()> {
    let actor = actor();
    let doc = Doc::new();
    let mut chain = object(sync::ObjectType::Sticky, 0.0);
    chain.id = "chain".to_owned();
    mutate::apply(&doc, &actor, "test", &[create(chain)], NOW)?;
    let applied = mutate::apply(
        &doc,
        &actor,
        "ai:job",
        &[
            update("chain", &[("x", number(5.0))]),
            update("chain", &[("x", number(9.0))]),
        ],
        NOW + 1000,
    )?;
    let changeset: Changeset = serde_json::from_str(&applied.changeset_json)?;
    let outcome = apply(&doc, "api:user", &changeset, NOW + 2000)?;
    assert_eq!(outcome.reverted, 2);
    assert_eq!(outcome.skipped_conflicts, 0);
    let objects = schema::objects(&doc, uuid::Uuid::nil());
    assert!(close(objects[0].x, 0.0));
    assert_eq!(objects[0].updated_at, NOW + 2000);
    Ok(())
}

#[test]
fn revert_handles_created_object_with_field_updates() -> anyhow::Result<()> {
    let actor = actor();
    let doc = Doc::new();
    let mut created = object(sync::ObjectType::Sticky, 1.0);
    created.id = "fresh".to_owned();
    created.text = "before".to_owned();
    let first = mutate::apply(
        &doc,
        &actor,
        "ai:job",
        &[
            create(created),
            update("fresh", &[("text", string("after"))]),
        ],
        NOW,
    )?;
    let changeset: Changeset = serde_json::from_str(&first.changeset_json)?;
    let outcome = apply(&doc, "api:user", &changeset, NOW + 1)?;
    assert_eq!(outcome.reverted, 2);
    assert_eq!(outcome.skipped_conflicts, 0);
    assert_eq!(snapshot(&doc)?.count, 0);
    Ok(())
}
