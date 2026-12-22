//! Default base-62 ordering port of rocicorp fractional-indexing 4.0.0 (CC0).
use anyhow::{Result, bail, ensure};
const DIGITS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SMALLEST: &str = "A00000000000000000000000000";
/// Longest order key Mirro stores. Generated keys stay far shorter.
pub(crate) const MAX_ORDER_KEY: usize = 256;

fn integer_len(head: u8) -> Result<usize> {
    match head {
        b'a'..=b'z' => Ok(usize::from(head - b'a') + 2),
        b'A'..=b'Z' => Ok(usize::from(b'Z' - head) + 2),
        _ => bail!("invalid order key head"),
    }
}
fn integer(key: &str) -> Result<&str> {
    let len = integer_len(
        *key.as_bytes()
            .first()
            .ok_or_else(|| anyhow::anyhow!("empty key"))?,
    )?;
    ensure!(key.is_ascii() && key.len() >= len, "invalid order key");
    ensure!(
        key.as_bytes()[1..].iter().all(|c| DIGITS.contains(c)),
        "invalid digit"
    );
    ensure!(
        key != SMALLEST && (key.len() == len || !key.ends_with('0')),
        "invalid order key"
    );
    Ok(&key[..len])
}
fn digit(c: u8) -> usize {
    DIGITS.iter().position(|v| *v == c).unwrap_or(0)
}
fn step(key: &str, up: bool) -> Option<String> {
    let mut bytes = key.as_bytes().to_vec();
    for i in (1..bytes.len()).rev() {
        let d = digit(bytes[i]);
        if up && d < 61 {
            bytes[i] = DIGITS[d + 1];
            return String::from_utf8(bytes).ok();
        }
        if !up && d > 0 {
            bytes[i] = DIGITS[d - 1];
            return String::from_utf8(bytes).ok();
        }
        bytes[i] = if up { b'0' } else { b'z' };
    }
    let head = bytes[0];
    if (up && head == b'z') || (!up && head == b'A') {
        return None;
    }
    let next = if up {
        if head == b'Z' { b'a' } else { head + 1 }
    } else if head == b'a' {
        b'Z'
    } else {
        head - 1
    };
    bytes[0] = next;
    let len = integer_len(next).ok()?;
    bytes.resize(len, if up { b'0' } else { b'z' });
    String::from_utf8(bytes).ok()
}
/// Iterative form of the reference midpoint. Each step of the reference recursion
/// appends a prefix and continues on the remaining digits, so a loop keeps stack use
/// constant for any key length.
fn midpoint(mut a: &str, mut b: Option<&str>) -> Result<String> {
    let mut out = String::new();
    loop {
        ensure!(
            !a.ends_with('0') && b.is_none_or(|b| !b.ends_with('0') && a < b),
            "invalid midpoint"
        );
        if let Some(upper) = b {
            let n = upper
                .bytes()
                .enumerate()
                .take_while(|(i, c)| a.as_bytes().get(*i).copied().unwrap_or(b'0') == *c)
                .count();
            if n > 0 {
                out.push_str(&upper[..n]);
                a = a.get(n..).unwrap_or("");
                b = Some(&upper[n..]);
                continue;
            }
        }
        let da = a.bytes().next().map_or(0, digit);
        let db = b.and_then(|b| b.bytes().next()).map_or(62, digit);
        if db - da > 1 {
            out.push(char::from(DIGITS[(da + db).div_ceil(2)]));
            return Ok(out);
        }
        if let Some(upper) = b.filter(|b| b.len() > 1) {
            out.push_str(&upper[..1]);
            return Ok(out);
        }
        out.push(char::from(DIGITS[da]));
        a = a.get(1..).unwrap_or("");
        b = None;
    }
}

/// Report whether an order key matches the base-62 format and the length cap.
pub(crate) fn is_valid(key: &str) -> bool {
    key.len() <= MAX_ORDER_KEY && integer(key).is_ok()
}

/// Generate a default base-62 key between two existing keys or open bounds.
///
/// # Errors
/// Rejects malformed or equal bounds.
pub fn generate_key_between<'a>(mut a: Option<&'a str>, mut b: Option<&'a str>) -> Result<String> {
    if let Some(a) = a {
        integer(a)?;
    }
    if let Some(b) = b {
        integer(b)?;
    }
    if a.zip(b).is_some_and(|(a, b)| a > b) {
        std::mem::swap(&mut a, &mut b);
    }
    match (a, b) {
        (None, None) => Ok("a0".to_owned()),
        (None, Some(b)) => {
            let ib = integer(b)?;
            if ib == SMALLEST {
                return Ok(format!("{ib}{}", midpoint("", Some(&b[ib.len()..]))?));
            }
            if ib.len() < b.len() {
                return Ok(ib.to_owned());
            }
            step(ib, false).ok_or_else(|| anyhow::anyhow!("no preceding integer"))
        }
        (Some(a), None) => {
            let ia = integer(a)?;
            step(ia, true).map_or_else(
                || Ok(format!("{ia}{}", midpoint(&a[ia.len()..], None)?)),
                Ok,
            )
        }
        (Some(a), Some(b)) => {
            let ia = integer(a)?;
            let ib = integer(b)?;
            if ia == ib {
                return Ok(format!(
                    "{ia}{}",
                    midpoint(&a[ia.len()..], Some(&b[ib.len()..]))?
                ));
            }
            let next = step(ia, true).ok_or_else(|| anyhow::anyhow!("no next integer"))?;
            if next.as_str() < b {
                return Ok(next);
            }
            Ok(format!("{ia}{}", midpoint(&a[ia.len()..], None)?))
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_vectors() -> Result<()> {
        let data: serde_json::Value =
            serde_json::from_str(include_str!("../../../../testdata/fractional-index.json"))?;
        for case in data["cases"]
            .as_array()
            .ok_or_else(|| anyhow::anyhow!("cases"))?
        {
            assert_eq!(
                generate_key_between(case["a"].as_str(), case["b"].as_str())?,
                case["key"].as_str().unwrap_or_default(),
                "{case}"
            );
        }
        for key in ["", "a", "a00", "!0", "a!", SMALLEST] {
            assert!(generate_key_between(Some(key), None).is_err());
        }
        Ok(())
    }
    #[test]
    fn very_long_keys_do_not_exhaust_the_stack() -> Result<()> {
        let top = "z".repeat(200_000);
        let above = generate_key_between(Some(&top), None)?;
        assert!(above > top);
        let below = generate_key_between(None, Some(&top))?;
        assert!(below < top);
        Ok(())
    }
    #[test]
    fn keys_over_the_cap_are_invalid() {
        assert!(is_valid(&format!("a0{}", "V".repeat(MAX_ORDER_KEY - 2))));
        assert!(!is_valid(&format!("a0{}", "V".repeat(MAX_ORDER_KEY - 1))));
    }
}
