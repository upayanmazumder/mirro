//! Version save, restore with a pre-restore safety copy, broadcast, and durability.
mod support;
use anyhow::{Result, ensure};
use mirro_sync::r#gen::sync as rpc;
use prost_types::{Struct, Value, value::Kind};
use support::{Database, Service, next, value};
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;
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

fn delete(id: &str) -> rpc::Mutation {
    rpc::Mutation {
        operation: Some(rpc::mutation::Operation::Delete(rpc::DeleteMutation {
            id: id.to_owned(),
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
    board: Uuid,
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

async fn save_version(
    server: &Service,
    board: Uuid,
    name: &str,
    kind: rpc::VersionKind,
    created_by: Option<&str>,
) -> Result<Uuid, tonic::Status> {
    let response: rpc::SaveVersionResponse = server
        .rpc(
            "/mirro.sync.v1.BoardSync/SaveVersion",
            rpc::SaveVersionRequest {
                board_id: board.to_string(),
                name: name.to_owned(),
                kind: kind.into(),
                created_by: created_by.map(str::to_owned),
            },
        )
        .await?;
    Uuid::parse_str(&response.version_id).map_err(|_| tonic::Status::internal("invalid version id"))
}

async fn restore(
    server: &Service,
    board: Uuid,
    version: Uuid,
    actor: &str,
) -> Result<rpc::RestoreVersionResponse, tonic::Status> {
    server
        .rpc(
            "/mirro.sync.v1.BoardSync/RestoreVersion",
            rpc::RestoreVersionRequest {
                board_id: board.to_string(),
                version_id: version.to_string(),
                actor_user_id: actor.to_owned(),
            },
        )
        .await
}

async fn objects(server: &Service, board: Uuid) -> Result<Vec<rpc::BoardObject>, tonic::Status> {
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

fn apply_broadcast(doc: &Doc, bytes: &[u8]) -> Result<()> {
    for message in protocol_messages(bytes)? {
        if let YMessage::Sync(SyncMessage::Update(data) | SyncMessage::SyncStep2(data)) = message {
            doc.transact_mut().apply_update(Update::decode_v1(&data)?)?;
        }
    }
    Ok(())
}

async fn assert_restored_objects(server: &Service, board: Uuid) -> Result<()> {
    let stored = objects(server, board).await?;
    ensure!(stored.len() == 2);
    ensure!(
        stored
            .iter()
            .any(|o| o.id == "keep" && o.text == "original")
    );
    ensure!(
        stored
            .iter()
            .any(|o| o.id == "gone" && o.text == "remove me")
    );
    Ok(())
}

async fn assert_pre_restore(db: &Database, id: Uuid) -> Result<()> {
    let row: (String, Option<Uuid>, Vec<u8>, i32) = sqlx::query_as(
        "SELECT kind, created_by, state, object_count FROM board_versions WHERE id=$1 AND board_id=$2",
    )
    .bind(id)
    .bind(db.board)
    .fetch_one(&db.pool)
    .await?;
    ensure!(row.0 == "pre_restore");
    ensure!(row.1 == Some(db.user));
    ensure!(row.3 == 2);
    let pre_state = zstd::decode_all(row.2.as_slice())?;
    let pre_doc = Doc::new();
    pre_doc
        .transact_mut()
        .apply_update(Update::decode_v1(&pre_state)?)?;
    let snapshot = value(&pre_doc);
    ensure!(snapshot["keep"]["text"] == "changed");
    ensure!(snapshot["new"]["text"] == "added");
    ensure!(snapshot.get("gone").is_none());
    Ok(())
}

#[tokio::test]
async fn restore_round_trip_saves_pre_restore_and_broadcasts() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "restore").await?;
    let actor = db.user.to_string();
    apply(
        &server,
        db.board,
        &actor,
        vec![
            create(sticky("keep", "original")),
            create(sticky("gone", "remove me")),
        ],
    )
    .await?;
    let version = save_version(
        &server,
        db.board,
        "Named version",
        rpc::VersionKind::Manual,
        Some(&actor),
    )
    .await?;
    apply(
        &server,
        db.board,
        &actor,
        vec![
            update("keep", "text", string("changed")),
            delete("gone"),
            create(sticky("new", "added")),
        ],
    )
    .await?;
    let mut editor = server.connect(db.board, db.user, true).await?;
    let _ = next(&mut editor).await?;
    let broadcast = support::sync_state(&mut editor).await?;
    let restored = restore(&server, db.board, version, &actor).await?;
    let pre_restore = Uuid::parse_str(&restored.pre_restore_version_id)?;
    ensure!(pre_restore != version);
    let Message::Binary(bytes) = next(&mut editor).await? else {
        anyhow::bail!("missing restore broadcast");
    };
    apply_broadcast(&broadcast, &bytes)?;
    let state = value(&broadcast);
    ensure!(state["keep"]["text"] == "original");
    ensure!(state["gone"]["text"] == "remove me");
    ensure!(state.get("new").is_none());
    assert_restored_objects(&server, db.board).await?;
    assert_pre_restore(&db, pre_restore).await?;

    editor.close(None).await?;
    server.stop().await?;
    let second = Service::start(&db, "restore-restart").await?;
    assert_restored_objects(&second, db.board).await?;
    let error = restore(&second, db.board, Uuid::new_v4(), &actor)
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("missing version error"))?;
    ensure!(error.code() == tonic::Code::NotFound);
    ensure!(error.message() == "version_not_found");
    let error = second
        .rpc::<_, rpc::RestoreVersionResponse>(
            "/mirro.sync.v1.BoardSync/RestoreVersion",
            rpc::RestoreVersionRequest {
                board_id: db.board.to_string(),
                version_id: "not-a-uuid".to_owned(),
                actor_user_id: actor,
            },
        )
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("invalid version accepted"))?;
    ensure!(error.code() == tonic::Code::InvalidArgument);
    ensure!(error.message() == "validation_error");
    second.stop().await?;
    Ok(())
}
