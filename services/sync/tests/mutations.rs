//! Durable mutation RPCs, broadcasts, reverts, and validation against Postgres.
mod support;
use anyhow::{Result, ensure};
use mirro_sync::r#gen::sync as rpc;
use prost_types::{Struct, Value, value::Kind};
use serde_json::{Value as Json, json};
use support::{Database, Service, next, value};
use tokio_tungstenite::tungstenite::Message;
use yrs::{
    Doc, Transact, Update,
    sync::protocol::{Message as YMessage, SyncMessage},
    updates::decoder::Decode,
};

fn string(text: &str) -> Value {
    Value {
        kind: Some(Kind::StringValue(text.to_owned())),
    }
}

fn number(value: f64) -> Value {
    Value {
        kind: Some(Kind::NumberValue(value)),
    }
}

fn close(actual: f64, expected: f64) -> bool {
    (actual - expected).abs() < 1e-9
}

fn sticky(id: &str, text: &str) -> rpc::BoardObject {
    rpc::BoardObject {
        id: id.to_owned(),
        r#type: rpc::ObjectType::Sticky.into(),
        x: 10.0,
        y: 20.0,
        w: 120.0,
        h: 80.0,
        rotation: 0.0,
        text: text.to_owned(),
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

fn rect(id: &str) -> rpc::BoardObject {
    let mut object = sticky(id, "");
    object.r#type = rpc::ObjectType::Rect.into();
    object.x = 5.0;
    object
}

fn create(object: rpc::BoardObject) -> rpc::Mutation {
    rpc::Mutation {
        operation: Some(rpc::mutation::Operation::Create(object)),
    }
}

fn update(id: &str, field: &str, value: Value) -> rpc::Mutation {
    rpc::Mutation {
        operation: Some(rpc::mutation::Operation::Update(rpc::UpdateMutation {
            id: id.to_owned(),
            fields: Some(Struct {
                fields: [(field.to_owned(), value)].into_iter().collect(),
            }),
        })),
    }
}

fn protocol_messages(bytes: &[u8]) -> Result<Vec<YMessage>> {
    use yrs::{encoding::read::Cursor, sync::protocol::MessageReader, updates::decoder::DecoderV1};
    let mut decoder = DecoderV1::new(Cursor::new(bytes));
    Ok(MessageReader::new(&mut decoder).collect::<Result<Vec<_>, _>>()?)
}

async fn apply(
    server: &Service,
    board: uuid::Uuid,
    actor: &str,
    mutations: Vec<rpc::Mutation>,
) -> Result<rpc::ApplyMutationsResponse, tonic::Status> {
    server
        .rpc(
            "/mirro.sync.v1.BoardSync/ApplyMutations",
            rpc::ApplyMutationsRequest {
                board_id: board.to_string(),
                actor_user_id: actor.to_owned(),
                origin: "api:test".to_owned(),
                mutations,
            },
        )
        .await
}

async fn revert(
    server: &Service,
    board: uuid::Uuid,
    changeset_json: &str,
) -> Result<rpc::RevertChangesetResponse, tonic::Status> {
    server
        .rpc(
            "/mirro.sync.v1.BoardSync/RevertChangeset",
            rpc::RevertChangesetRequest {
                board_id: board.to_string(),
                changeset_json: changeset_json.to_owned(),
                origin: "api:test".to_owned(),
            },
        )
        .await
}

async fn objects(
    server: &Service,
    board: uuid::Uuid,
) -> Result<Vec<rpc::BoardObject>, tonic::Status> {
    let response: rpc::GetObjectsResponse = server
        .rpc(
            "/mirro.sync.v1.BoardSync/GetObjects",
            rpc::GetObjectsRequest {
                board_id: board.to_string(),
            },
        )
        .await?;
    Ok(response.objects)
}

async fn broadcast_scenario(
    server: &Service,
    db: &Database,
    editor: &mut support::Socket,
) -> Result<()> {
    let mutations = vec![
        create(sticky("", "grpc note")),
        create(rect("rect-1")),
        update("rect-1", "text", string("updated")),
    ];
    let applied = apply(server, db.board, &db.user.to_string(), mutations).await?;
    ensure!(applied.object_ids.len() == 3);
    let created_id = applied.object_ids[0].clone();
    ensure!(created_id.len() == 26);
    ensure!(applied.object_ids[1] == "rect-1" && applied.object_ids[2] == "rect-1");
    let changeset: Json = serde_json::from_str(&applied.changeset_json)?;
    ensure!(changeset["created"] == json!([created_id, "rect-1"]));
    ensure!(changeset["deleted"] == json!([]));
    ensure!(changeset["updated"][0]["id"] == "rect-1");
    ensure!(changeset["updated"][0]["field"] == "text");
    ensure!(changeset["updated"][0]["before"] == "");
    ensure!(changeset["updated"][0]["after"] == "updated");
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM board_updates WHERE board_id=$1")
        .bind(db.board)
        .fetch_one(&db.pool)
        .await?;
    ensure!(rows >= 1);
    let Message::Binary(bytes) = next(editor).await? else {
        anyhow::bail!("missing broadcast");
    };
    let doc = Doc::new();
    let mut applied_update = false;
    for message in protocol_messages(&bytes)? {
        if let YMessage::Sync(SyncMessage::Update(data) | SyncMessage::SyncStep2(data)) = message {
            doc.transact_mut().apply_update(Update::decode_v1(&data)?)?;
            applied_update = true;
        }
    }
    ensure!(applied_update);
    let state = value(&doc);
    ensure!(state[&created_id]["text"] == "grpc note");
    ensure!(state["rect-1"]["text"] == "updated");
    let stored = objects(server, db.board).await?;
    ensure!(stored.len() == 2);
    ensure!(stored[0].id == created_id);
    ensure!(stored[0].created_by == db.user.to_string());
    ensure!(stored[0].created_at > 0);
    ensure!(stored[0].updated_at >= stored[0].created_at);
    ensure!(stored[1].text == "updated");
    let reverted = revert(server, db.board, &applied.changeset_json).await?;
    ensure!(reverted.reverted == 3 && reverted.skipped_conflicts == 0);
    ensure!(objects(server, db.board).await?.is_empty());
    Ok(())
}

async fn conflict_scenario(server: &Service, db: &Database) -> Result<()> {
    let actor = db.user.to_string();
    apply(
        server,
        db.board,
        &actor,
        vec![create(sticky("conflict", "a"))],
    )
    .await?;
    let applied = apply(
        server,
        db.board,
        &actor,
        vec![
            update("conflict", "x", number(5.0)),
            update("conflict", "text", string("b")),
        ],
    )
    .await?;
    let human = vec![update("conflict", "x", number(9.0))];
    let human_changeset = apply(server, db.board, &actor, human).await?.changeset_json;
    let reverted = revert(server, db.board, &applied.changeset_json).await?;
    ensure!(reverted.reverted == 1 && reverted.skipped_conflicts == 1);
    let stored = objects(server, db.board).await?;
    ensure!(stored.len() == 1);
    ensure!(stored[0].text == "a");
    ensure!(close(stored[0].x, 9.0));
    ensure!(serde_json::from_str::<Json>(&human_changeset)?.is_object());
    Ok(())
}

async fn validation_scenario(server: &Service, db: &Database) -> Result<()> {
    let actor = db.user.to_string();
    let error = apply(server, db.board, "not-a-uuid", Vec::new())
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("missing actor error"))?;
    ensure!(error.code() == tonic::Code::InvalidArgument);
    ensure!(error.message() == "validation_error");
    let mut bad = sticky("", "bad");
    bad.r#type = 0;
    let error = apply(server, db.board, &actor, vec![create(bad)])
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("missing type error"))?;
    ensure!(error.message() == "validation_error");
    let error = apply(
        server,
        db.board,
        &actor,
        vec![update("missing", "x", number(1.0))],
    )
    .await
    .err()
    .ok_or_else(|| anyhow::anyhow!("missing object error"))?;
    ensure!(error.code() == tonic::Code::NotFound);
    ensure!(error.message() == "object_not_found");
    let error = apply(server, uuid::Uuid::new_v4(), &actor, Vec::new())
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("missing board error"))?;
    ensure!(error.message() == "board_not_found");
    let error = revert(server, db.board, "{")
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("missing json error"))?;
    ensure!(error.message() == "validation_error");
    let bad_changeset = json!({"updated":[{"id":"x","field":"bogus","before":1,"after":2}]});
    let error = revert(server, db.board, &bad_changeset.to_string())
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("missing changeset error"))?;
    ensure!(error.message() == "validation_error");
    Ok(())
}

#[tokio::test]
async fn grpc_mutations_are_durable_broadcast_and_revertible() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "mutations").await?;
    let mut editor = server.connect(db.board, db.user, true).await?;
    next(&mut editor).await?;
    broadcast_scenario(&server, &db, &mut editor).await?;
    conflict_scenario(&server, &db).await?;
    validation_scenario(&server, &db).await?;
    editor.close(None).await?;
    server.stop().await?;
    Ok(())
}
