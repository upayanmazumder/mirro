use crate::r#gen::errors::ErrorInfo;
use anyhow::{Result, ensure};
use yrs::updates::encoder::Encoder;
use yrs::{
    encoding::{read::Cursor, write::Write},
    sync::{
        Awareness, DefaultProtocol, Protocol,
        protocol::{MSG_SYNC, MSG_SYNC_UPDATE, Message, MessageReader},
    },
    updates::{decoder::DecoderV1, encoder::EncoderV1},
};

pub(crate) fn decode(bytes: &[u8]) -> Result<Vec<Message>> {
    let mut decoder = DecoderV1::new(Cursor::new(bytes));
    Ok(MessageReader::new(&mut decoder).collect::<Result<Vec<_>, _>>()?)
}
pub(crate) fn initial(awareness: &Awareness) -> Result<Vec<u8>> {
    let mut encoder = EncoderV1::new();
    DefaultProtocol.start(awareness, &mut encoder)?;
    Ok(encoder.to_vec())
}
pub(crate) fn update(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = EncoderV1::new();
    encoder.write_var(MSG_SYNC);
    encoder.write_var(MSG_SYNC_UPDATE);
    encoder.write_buf(bytes);
    encoder.to_vec()
}
pub(crate) fn event(payload: &[u8]) -> Vec<u8> {
    // lib0 varString and varBuffer share the same UTF-8 byte length prefix.
    let mut encoder = EncoderV1::new();
    encoder.write_var(100_u8);
    encoder.write_buf(payload);
    encoder.to_vec()
}
pub(crate) fn error(error: ErrorInfo) -> Vec<u8> {
    event(format!(r#"{{"type":"error","code":"{}"}}"#, error.code).as_bytes())
}
pub(crate) fn validate_awareness(update: &yrs::sync::AwarenessUpdate, user: &str) -> Result<()> {
    for entry in update.clients.values() {
        let state: serde_json::Value = serde_json::from_str(&entry.json)?;
        ensure!(
            state["user"]["id"].as_str() == Some(user),
            "awareness identity mismatch"
        );
    }
    Ok(())
}
