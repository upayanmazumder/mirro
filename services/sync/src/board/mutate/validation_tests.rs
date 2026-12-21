use super::*;
use crate::{
    board::{
        document,
        test_support::{create, delete, endpoint, number, object, string, structure, update},
        validate,
    },
    r#gen::sync,
    persist::store::StoreError,
};
use uuid::Uuid;
use yrs::{Doc, Map, Transact};

const NOW: i64 = 1_700_000_000_000;

fn actor() -> String {
    Uuid::new_v4().to_string()
}

fn error_of(mutations: &[sync::Mutation]) -> anyhow::Result<StoreError> {
    let doc = Doc::new();
    match apply(&doc, &actor(), "test", mutations, NOW) {
        Err(error) => Ok(error),
        Ok(_) => Err(anyhow::anyhow!("expected an error")),
    }
}

#[test]
fn validates_every_mutation_before_applying() -> anyhow::Result<()> {
    let doc = Doc::new();
    let actor = actor();
    let mut valid = object(sync::ObjectType::Sticky, 1.0);
    valid.id = "valid".to_owned();
    let mut duplicate = object(sync::ObjectType::Sticky, 2.0);
    duplicate.id = "valid".to_owned();
    let mutations = vec![create(valid), create(duplicate)];
    let error = apply(&doc, &actor, "api:test", &mutations, NOW);
    assert!(matches!(error, Err(StoreError::Validation)));
    let snapshot = document::snapshot(&doc)?;
    assert_eq!(snapshot.count, 0);
    Ok(())
}

#[test]
fn rejects_invalid_create_and_update_inputs() -> anyhow::Result<()> {
    let mut unspecified = object(sync::ObjectType::Sticky, 0.0);
    unspecified.r#type = 0;
    let bad_x = object(sync::ObjectType::Sticky, f64::NAN);
    let mut negative_w = object(sync::ObjectType::Sticky, 0.0);
    negative_w.w = -1.0;
    let mut long_text = object(sync::ObjectType::Sticky, 0.0);
    long_text.text = "a".repeat(10_001);
    let mut empty_parent = object(sync::ObjectType::Sticky, 0.0);
    empty_parent.parent = Some(String::new());
    let mut bad_z = object(sync::ObjectType::Sticky, 0.0);
    bad_z.z = "bad!".to_owned();
    let mut connector = object(sync::ObjectType::Connector, 0.0);
    connector.from = Some(endpoint(sync::Anchor::Unspecified));
    let mut sticky_endpoint = object(sync::ObjectType::Sticky, 0.0);
    sticky_endpoint.from = Some(endpoint(sync::Anchor::Top));
    let mut bad_style = object(sync::ObjectType::Sticky, 0.0);
    bad_style.style = Some(prost_types::Struct {
        fields: [("fontSize".to_owned(), number(f64::NAN))]
            .into_iter()
            .collect(),
    });
    let mut empty_endpoint = object(sync::ObjectType::Connector, 0.0);
    let mut missing_id = endpoint(sync::Anchor::Top);
    missing_id.object_id = Some(String::new());
    empty_endpoint.from = Some(missing_id);
    let mut valid = object(sync::ObjectType::Sticky, 0.0);
    valid.id = "known".to_owned();
    let doc = Doc::new();
    let actor = actor();
    apply(&doc, &actor, "test", &[create(valid)], NOW)?;
    let cases = vec![
        vec![create(unspecified)],
        vec![create(bad_x)],
        vec![create(negative_w)],
        vec![create(long_text)],
        vec![create(empty_parent)],
        vec![create(bad_z)],
        vec![create(connector)],
        vec![create(sticky_endpoint)],
        vec![create(bad_style)],
        vec![create(empty_endpoint)],
        vec![sync::Mutation { operation: None }],
        vec![update("known", &[("type", string("rect"))])],
        vec![update("known", &[("createdAt", number(1.0))])],
        vec![update("known", &[("updatedAt", number(1.0))])],
        vec![update("known", &[("unknown", string("x"))])],
        vec![update("known", &[("x", number(10_000_001.0))])],
        vec![update(
            "known",
            &[("from", structure(&[("anchor", string("top"))]))],
        )],
        vec![update("", &[("x", number(1.0))])],
    ];
    for mutations in cases {
        let error = apply(&doc, &actor, "test", &mutations, NOW);
        assert!(
            matches!(error, Err(StoreError::Validation)),
            "{mutations:?}"
        );
    }
    assert!(matches!(
        error_of(&[update("missing", &[("x", number(1.0))])])?,
        StoreError::ObjectNotFound
    ));
    assert!(matches!(
        error_of(&[delete("missing")])?,
        StoreError::ObjectNotFound
    ));
    Ok(())
}

#[test]
fn rejects_more_than_twenty_thousand_objects() {
    let doc = Doc::new();
    let objects = doc.get_or_insert_map("objects");
    {
        let mut txn = doc.transact_mut();
        for index in 0..20_000_i64 {
            objects.insert(&mut txn, format!("raw-{index}"), index);
        }
    }
    let mutation = [create(object(sync::ObjectType::Sticky, 0.0))];
    let error = apply(&doc, &actor(), "test", &mutation, NOW);
    assert!(matches!(error, Err(StoreError::BoardFull)));
}

#[test]
fn locks_apply_sequentially_and_reject_the_whole_batch() -> anyhow::Result<()> {
    let doc = Doc::new();
    let actor = actor();
    let mut path = object(sync::ObjectType::Path, 0.0);
    path.id = "pen".to_owned();
    path.points = vec![0.0, 0.0, 20.0, 30.0];
    path.locked = true;
    let locked = prost_types::Value {
        kind: Some(prost_types::value::Kind::BoolValue(true)),
    };
    let unlocked = prost_types::Value {
        kind: Some(prost_types::value::Kind::BoolValue(false)),
    };
    apply(&doc, &actor, "test", &[create(path)], NOW)?;
    for (field, value) in [
        ("x", number(1.0)),
        ("y", number(1.0)),
        ("w", number(1.0)),
        ("h", number(1.0)),
        ("rotation", number(1.0)),
        ("text", string("changed")),
        ("parent", string("frame")),
        ("style", structure(&[("strokeWidth", number(4.0))])),
    ] {
        assert!(matches!(
            apply(
                &doc,
                &actor,
                "test",
                &[update("pen", &[(field, value)])],
                NOW
            ),
            Err(StoreError::Locked)
        ));
    }
    let batch = [create(object(sync::ObjectType::Sticky, 0.0)), delete("pen")];
    assert!(matches!(
        apply(&doc, &actor, "test", &batch, NOW),
        Err(StoreError::Locked)
    ));
    assert_eq!(document::snapshot(&doc)?.count, 1);
    apply(
        &doc,
        &actor,
        "test",
        &[update(
            "pen",
            &[("locked", unlocked.clone()), ("x", number(5.0))],
        )],
        NOW,
    )?;
    let batch = [
        update("pen", &[("locked", locked)]),
        update("pen", &[("text", string("blocked"))]),
    ];
    assert!(matches!(
        apply(&doc, &actor, "test", &batch, NOW),
        Err(StoreError::Locked)
    ));
    apply(
        &doc,
        &actor,
        "test",
        &[update("pen", &[("locked", unlocked)]), delete("pen")],
        NOW,
    )?;
    assert_eq!(document::snapshot(&doc)?.count, 0);
    Ok(())
}

#[test]
fn validates_helper_boundaries() {
    assert!(validate::validate_id("retro-frame-0").is_ok());
    assert!(validate::validate_id("").is_err());
    assert!(validate::validate_kind("sticky").is_ok());
    assert!(validate::validate_kind("star").is_err());
    assert!(!document::exceeds_limit(20_000));
    assert!(document::exceeds_limit(20_001));
}
