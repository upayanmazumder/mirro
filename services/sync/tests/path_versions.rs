//! Path validation, locked mutations, and non-mutating saved version reads.
mod support;

use anyhow::Result;
use mirro_sync::r#gen::sync as rpc;
use prost_types::{Struct, Value, value::Kind};
use support::{Database, Service};

fn create(object: rpc::BoardObject) -> rpc::Mutation {
    rpc::Mutation {
        operation: Some(rpc::mutation::Operation::Create(object)),
    }
}

fn update(id: &str, fields: &[(&str, Kind)]) -> rpc::Mutation {
    rpc::Mutation {
        operation: Some(rpc::mutation::Operation::Update(rpc::UpdateMutation {
            id: id.to_owned(),
            fields: Some(Struct {
                fields: fields
                    .iter()
                    .map(|(name, kind)| {
                        (
                            (*name).to_owned(),
                            Value {
                                kind: Some(kind.clone()),
                            },
                        )
                    })
                    .collect(),
            }),
        })),
    }
}

async fn apply(
    server: &Service,
    db: &Database,
    mutations: Vec<rpc::Mutation>,
) -> Result<rpc::ApplyMutationsResponse, tonic::Status> {
    server
        .rpc(
            "/mirro.sync.v1.BoardSync/ApplyMutations",
            rpc::ApplyMutationsRequest {
                board_id: db.board.to_string(),
                actor_user_id: db.user.to_string(),
                origin: "test:path".to_owned(),
                mutations,
            },
        )
        .await
}

fn path() -> rpc::BoardObject {
    rpc::BoardObject {
        id: "drawing".to_owned(),
        r#type: rpc::ObjectType::Path.into(),
        x: 10.0,
        y: 20.0,
        w: 40.0,
        h: 30.0,
        points: vec![0.0, 0.0, 40.0, 30.0],
        locked: true,
        style: Some(Struct {
            fields: [(
                "strokeWidth".to_owned(),
                Value {
                    kind: Some(Kind::NumberValue(3.0)),
                },
            )]
            .into_iter()
            .collect(),
        }),
        ..Default::default()
    }
}

async fn saved_objects(
    server: &Service,
    board: uuid::Uuid,
    version: &str,
) -> Result<rpc::GetVersionObjectsResponse, tonic::Status> {
    server
        .rpc(
            "/mirro.sync.v1.BoardSync/GetVersionObjects",
            rpc::GetVersionObjectsRequest {
                board_id: board.to_string(),
                version_id: version.to_owned(),
            },
        )
        .await
}

#[tokio::test]
async fn saved_paths_round_trip_without_mutating_the_live_board() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "path-versions").await?;
    apply(&server, &db, vec![create(path())]).await?;
    let saved: rpc::SaveVersionResponse = server
        .rpc(
            "/mirro.sync.v1.BoardSync/SaveVersion",
            rpc::SaveVersionRequest {
                board_id: db.board.to_string(),
                name: "Drawing".to_owned(),
                kind: rpc::VersionKind::Manual.into(),
                created_by: Some(db.user.to_string()),
            },
        )
        .await?;
    for mutation in [
        update("drawing", &[("x", Kind::NumberValue(99.0))]),
        rpc::Mutation {
            operation: Some(rpc::mutation::Operation::Delete(rpc::DeleteMutation {
                id: "drawing".to_owned(),
            })),
        },
    ] {
        let error = apply(&server, &db, vec![mutation])
            .await
            .err()
            .ok_or_else(|| anyhow::anyhow!("locked mutation accepted"))?;
        assert_eq!(error.code(), tonic::Code::InvalidArgument);
        assert_eq!(error.message(), "validation_error");
        assert_eq!(
            error
                .metadata()
                .get("mirro-validation-field")
                .and_then(|value| value.to_str().ok()),
            Some("locked")
        );
    }
    apply(
        &server,
        &db,
        vec![update(
            "drawing",
            &[
                ("locked", Kind::BoolValue(false)),
                ("x", Kind::NumberValue(99.0)),
            ],
        )],
    )
    .await?;
    let preview = saved_objects(&server, db.board, &saved.version_id).await?;
    assert_eq!(preview.objects.len(), 1);
    let drawing = &preview.objects[0];
    assert_eq!(drawing.r#type, i32::from(rpc::ObjectType::Path));
    assert_eq!(drawing.points, path().points);
    assert!((drawing.x - 10.0).abs() < f64::EPSILON);
    assert!(drawing.locked);
    assert_eq!(drawing.style, path().style);
    let live: rpc::GetObjectsResponse = server
        .rpc(
            "/mirro.sync.v1.BoardSync/GetObjects",
            rpc::GetObjectsRequest {
                board_id: db.board.to_string(),
            },
        )
        .await?;
    assert!((live.objects[0].x - 99.0).abs() < f64::EPSILON);
    assert!(!live.objects[0].locked);
    assert_eq!(
        saved_objects(&server, db.board, &uuid::Uuid::new_v4().to_string())
            .await
            .err()
            .map(|error| error.message().to_owned()),
        Some("version_not_found".to_owned())
    );
    assert_eq!(
        saved_objects(&server, db.board, "bad-id")
            .await
            .err()
            .map(|error| error.code()),
        Some(tonic::Code::InvalidArgument)
    );
    server.stop().await?;
    let restarted = Service::start(&db, "path-preview-restart").await?;
    assert_eq!(
        saved_objects(&restarted, db.board, &saved.version_id).await?,
        preview
    );
    restarted.stop().await?;
    Ok(())
}

#[tokio::test]
async fn rejects_malformed_points_and_stroke_width() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "path-validation").await?;
    for points in [
        vec![],
        vec![0.0, 1.0, 2.0],
        vec![0.0; 4002],
        vec![0.0, 1.0, f64::NAN, 2.0],
    ] {
        let mut object = path();
        object.points = points;
        let error = apply(&server, &db, vec![create(object)])
            .await
            .err()
            .ok_or_else(|| anyhow::anyhow!("invalid points accepted"))?;
        assert_eq!(error.message(), "validation_error");
    }
    let mut non_path = path();
    non_path.r#type = rpc::ObjectType::Rect.into();
    assert!(apply(&server, &db, vec![create(non_path)]).await.is_err());
    for width in [0.0, 25.0, f64::NAN] {
        let mut object = path();
        object.style = Some(Struct {
            fields: [(
                "strokeWidth".to_owned(),
                Value {
                    kind: Some(Kind::NumberValue(width)),
                },
            )]
            .into_iter()
            .collect(),
        });
        assert!(apply(&server, &db, vec![create(object)]).await.is_err());
    }
    let mut maximum = path();
    maximum.points = vec![0.0; 4000];
    maximum.locked = false;
    apply(&server, &db, vec![create(maximum)]).await?;
    let points = Kind::ListValue(prost_types::ListValue {
        values: [0.0, 0.0, 3.0, 4.0]
            .into_iter()
            .map(|number| Value {
                kind: Some(Kind::NumberValue(number)),
            })
            .collect(),
    });
    apply(&server, &db, vec![update("drawing", &[("points", points)])]).await?;
    let live: rpc::GetObjectsResponse = server
        .rpc(
            "/mirro.sync.v1.BoardSync/GetObjects",
            rpc::GetObjectsRequest {
                board_id: db.board.to_string(),
            },
        )
        .await?;
    assert_eq!(live.objects[0].points, vec![0.0, 0.0, 3.0, 4.0]);
    server.stop().await?;
    Ok(())
}
