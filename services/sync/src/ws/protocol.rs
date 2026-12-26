use crate::{r#gen::errors::ErrorInfo, ticket::Claims};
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
fn is_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
}
/// Most awareness clients one message may carry. A browser tab sends one.
pub(crate) const MAX_AWARENESS_CLIENTS: usize = 4;
/// Largest awareness state in bytes. The web client sends at most 500 selected ids.
pub(crate) const MAX_AWARENESS_STATE: usize = 64 * 1024;

/// Checks an awareness update from a client and rewrites its user name from the signed ticket,
/// so a member cannot show a cursor under another person's name. The web client picks cursor
/// colours from its own palette, so the colour stays but must be a plain `#RRGGBB` value.
pub(crate) fn sanitize_awareness(
    update: &mut yrs::sync::AwarenessUpdate,
    claims: &Claims,
) -> Result<()> {
    ensure!(
        update.clients.len() <= MAX_AWARENESS_CLIENTS,
        "too many awareness clients"
    );
    for entry in update.clients.values_mut() {
        ensure!(
            entry.json.len() <= MAX_AWARENESS_STATE,
            "awareness state too large"
        );
        let mut state: serde_json::Value = serde_json::from_str(&entry.json)?;
        let user = state
            .get_mut("user")
            .and_then(serde_json::Value::as_object_mut)
            .filter(|user| user.get("id").and_then(serde_json::Value::as_str) == Some(&claims.sub))
            .ok_or_else(|| anyhow::anyhow!("awareness identity mismatch"))?;
        ensure!(
            user.get("color")
                .and_then(serde_json::Value::as_str)
                .is_some_and(is_hex_color),
            "awareness colour is not #RRGGBB"
        );
        user.insert("name".into(), claims.name.clone().into());
        entry.json = serde_json::to_string(&state)?.into();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use yrs::sync::{Awareness, AwarenessUpdate};

    fn claims() -> Claims {
        Claims {
            sub: "u1".into(),
            sid: "s1".into(),
            bid: None,
            caps: Vec::new(),
            name: "Signed Name".into(),
            color: "#3355FF".into(),
            scope: "board".into(),
            exp: 0,
            jti: "j".into(),
        }
    }
    fn update(state: serde_json::Value) -> anyhow::Result<AwarenessUpdate> {
        let mut awareness = Awareness::new(yrs::Doc::new());
        awareness.set_local_state(state)?;
        Ok(awareness.update()?)
    }

    #[test]
    fn awareness_name_comes_from_the_ticket() -> anyhow::Result<()> {
        let mut update = update(
            serde_json::json!({"user": {"id": "u1", "name": "Someone Else", "color": "#2F5FD0"}}),
        )?;
        sanitize_awareness(&mut update, &claims())?;
        let entry = update
            .clients
            .values()
            .next()
            .ok_or_else(|| anyhow::anyhow!("entry"))?;
        let state: serde_json::Value = serde_json::from_str(&entry.json)?;
        assert_eq!(state["user"]["name"], "Signed Name");
        assert_eq!(state["user"]["color"], "#2F5FD0");
        Ok(())
    }

    #[test]
    fn awareness_rejects_other_users_bad_colours_and_large_states() -> anyhow::Result<()> {
        for state in [
            serde_json::json!({"user": {"id": "u2", "color": "#2F5FD0"}}),
            serde_json::json!({"user": {"id": "u1", "color": "url(https://example.com)"}}),
            serde_json::json!({"user": {"id": "u1", "color": "#2F5FD0"}, "pad": "x".repeat(MAX_AWARENESS_STATE)}),
        ] {
            assert!(sanitize_awareness(&mut update(state)?, &claims()).is_err());
        }
        let mut many = update(serde_json::json!({"user": {"id": "u1", "color": "#2F5FD0"}}))?;
        let entry = many
            .clients
            .values()
            .next()
            .cloned()
            .ok_or_else(|| anyhow::anyhow!("entry"))?;
        for client in 1..=u64::try_from(MAX_AWARENESS_CLIENTS)? {
            many.clients
                .insert(yrs::block::ClientID::new(client), entry.clone());
        }
        assert!(sanitize_awareness(&mut many, &claims()).is_err());
        Ok(())
    }
}
