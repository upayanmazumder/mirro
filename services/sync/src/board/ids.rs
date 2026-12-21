//! Object identifiers and server-owned timestamps.
use std::time::{SystemTime, UNIX_EPOCH};

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// Return the current time as epoch milliseconds.
pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |value| {
            i64::try_from(value.as_millis()).unwrap_or(i64::MAX)
        })
}

/// Generate a lowercase-free ULID string with a millisecond timestamp prefix.
pub(crate) fn ulid() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |value| value.as_millis().min(0xFFFF_FFFF_FFFF));
    let random = uuid::Uuid::new_v4();
    let mut tail: u128 = 0;
    for byte in &random.as_bytes()[..10] {
        tail = (tail << 8) | u128::from(*byte);
    }
    let mut remaining = (millis << 80) | tail;
    let mut chars = [0_u8; 26];
    for slot in chars.iter_mut().rev() {
        let index = usize::try_from(remaining & 31).unwrap_or(0);
        *slot = ALPHABET[index];
        remaining >>= 5;
    }
    String::from_utf8_lossy(&chars).into_owned()
}
