use crate::{
    board::changeset::{ApplyResult, RevertResult},
    fanout::RemoteMessage,
    r#gen::sync::{BoardObject, Mutation},
    persist::store::StoreError,
    ticket::Claims,
};
use tokio::sync::{mpsc, oneshot};
use uuid::Uuid;
use yrs::sync::protocol::Message;

pub(crate) enum Output {
    Binary(axum::body::Bytes),
    Close(u16, &'static str),
}

pub(crate) type Reply<T> = oneshot::Sender<Result<T, StoreError>>;

pub(crate) enum Command {
    Join {
        id: Uuid,
        claims: Claims,
        output: mpsc::Sender<Output>,
        reply: Reply<()>,
    },
    Leave(Uuid),
    Frame(Uuid, Vec<Message>),
    Objects(Reply<Vec<BoardObject>>),
    VersionObjects {
        version: Uuid,
        reply: Reply<Vec<BoardObject>>,
    },
    Save {
        name: String,
        kind: String,
        user: Option<Uuid>,
        reply: Reply<Uuid>,
    },
    Restore {
        version: Uuid,
        actor: Uuid,
        reply: Reply<Uuid>,
    },
    Apply {
        actor: String,
        origin: String,
        mutations: Vec<Mutation>,
        reply: Reply<ApplyResult>,
    },
    Revert {
        origin: String,
        changeset_json: String,
        reply: Reply<RevertResult>,
    },
    Remote(RemoteMessage),
    Shutdown(Reply<()>),
}
