use crate::config::Config;
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Claims {
    pub sub: String,
    pub sid: String,
    pub bid: Option<String>,
    pub caps: Vec<String>,
    pub name: String,
    pub color: String,
    pub scope: String,
    pub exp: u64,
    pub jti: String,
}
impl Claims {
    pub(crate) fn can_edit(&self) -> bool {
        self.caps.iter().any(|v| v == "board.edit")
    }
}
fn decode_claims(config: &Config, token: &str) -> anyhow::Result<Claims> {
    let mut validation = Validation::new(Algorithm::HS256);
    validation.leeway = 0;
    let claims = decode::<Claims>(
        token,
        &DecodingKey::from_secret(config.secret.as_bytes())?,
        &validation,
    )?
    .claims;
    anyhow::ensure!(
        !claims.sub.is_empty() && !claims.sid.is_empty() && !claims.jti.is_empty(),
        "missing identity"
    );
    Ok(claims)
}
pub(crate) fn verify(config: &Config, token: &str, board: Uuid) -> anyhow::Result<Claims> {
    let claims = decode_claims(config, token)?;
    anyhow::ensure!(
        claims.scope == "board" && claims.bid.as_deref() == Some(board.to_string().as_str()),
        "ticket scope mismatch"
    );
    anyhow::ensure!(
        claims.caps.iter().any(|v| v == "board.read"),
        "missing read capability"
    );
    Ok(claims)
}
pub(crate) fn verify_notifications(config: &Config, token: &str) -> anyhow::Result<Claims> {
    let claims = decode_claims(config, token)?;
    anyhow::ensure!(claims.scope == "notifications", "ticket scope mismatch");
    Ok(claims)
}
#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{EncodingKey, Header, encode};
    use std::time::{SystemTime, UNIX_EPOCH};
    #[test]
    fn tickets_bind_signature_expiry_board_scope_and_capabilities() -> anyhow::Result<()> {
        let config = Config::parse_test()?;
        let board = Uuid::new_v4();
        let claims = Claims {
            sub: Uuid::new_v4().to_string(),
            sid: Uuid::new_v4().to_string(),
            bid: Some(board.to_string()),
            caps: vec!["board.read".into(), "board.edit".into()],
            name: "Test".into(),
            color: "#3355ff".into(),
            scope: "board".into(),
            exp: SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs() + 60,
            jti: Uuid::new_v4().to_string(),
        };
        let sign = |c: &Claims| {
            encode(
                &Header::default(),
                c,
                &EncodingKey::from_secret(config.secret.as_bytes())?,
            )
        };
        assert!(verify(&config, &sign(&claims)?, board)?.can_edit());
        assert!(verify(&config, &sign(&claims)?, Uuid::new_v4()).is_err());
        for change in 0..5 {
            let mut c = claims.clone();
            match change {
                0 => c.exp = 1,
                1 => c.scope = "notifications".into(),
                2 => c.caps.clear(),
                3 => c.sid.clear(),
                _ => c.bid = None,
            }
            assert!(verify(&config, &sign(&c)?, board).is_err());
        }
        let bad = encode(
            &Header::default(),
            &claims,
            &EncodingKey::from_secret(b"different key")?,
        )?;
        assert!(verify(&config, &bad, board).is_err());
        let mut notification = claims;
        notification.scope = "notifications".into();
        notification.bid = None;
        notification.caps.clear();
        let signed = sign(&notification)?;
        assert_eq!(
            verify_notifications(&config, &signed)?.sub,
            notification.sub
        );
        assert!(verify(&config, &signed, board).is_err());
        Ok(())
    }
}
