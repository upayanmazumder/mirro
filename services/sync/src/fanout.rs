use async_trait::async_trait;
use uuid::Uuid;

#[async_trait]
pub(crate) trait Fanout: Send + Sync {
    async fn publish(&self, board: Uuid, awareness: bool, update: &[u8]) -> anyhow::Result<()>;
}

pub(crate) struct LocalFanout;
#[async_trait]
impl Fanout for LocalFanout {
    async fn publish(&self, _: Uuid, _: bool, _: &[u8]) -> anyhow::Result<()> {
        Ok(())
    }
}
