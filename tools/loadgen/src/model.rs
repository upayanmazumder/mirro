use crate::latency::Latency;
use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use yrs::{
    Doc, GetString, Map, MapPrelim, Out, ReadTxn, Text, TextPrelim, Transact,
    types::{DeepObservable, Event as YEvent, PathSegment},
};

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |value| {
            i64::try_from(value.as_millis()).unwrap_or(i64::MAX)
        })
}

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

pub(crate) fn marker(board: usize, editor: usize, sequence: u64) -> String {
    format!("m:{board}:{editor}:{sequence}")
}

pub(crate) fn parse_marker(text: &str) -> Option<(usize, usize)> {
    let mut parts = text.strip_prefix("m:")?.split(':');
    let board = parts.next()?.parse().ok()?;
    let editor = parts.next()?.parse().ok()?;
    parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((board, editor))
}

fn changed_object_ids(event: &YEvent, txn: &yrs::TransactionMut) -> Vec<String> {
    match event {
        YEvent::Map(map_event) => {
            let path = event.path();
            if let Some(PathSegment::Key(object_id)) = path.front() {
                return vec![object_id.to_string()];
            }
            map_event
                .keys(txn)
                .keys()
                .map(ToString::to_string)
                .collect()
        }
        YEvent::Text(_) => event
            .path()
            .front()
            .and_then(|segment| match segment {
                PathSegment::Key(object_id) => Some(object_id.to_string()),
                PathSegment::Index(_) => None,
            })
            .into_iter()
            .collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn install_observer(doc: &Doc, board: usize, editor: usize, latency: Arc<Latency>) {
    let objects = doc.get_or_insert_map("objects");
    let lookup = objects.clone();
    objects.observe_deep("loadgen", move |txn, events| {
        for event in events.iter() {
            let object_ids = changed_object_ids(event, txn);
            for object_id in object_ids {
                let Some(Out::YMap(object)) = lookup.get(txn, &object_id) else {
                    continue;
                };
                let Some(Out::YText(text)) = object.get(txn, "text") else {
                    continue;
                };
                let content = text.get_string(txn);
                if let Some(owner) = parse_marker(&content)
                    && owner != (board, editor)
                {
                    latency.observe(&content);
                }
            }
        }
    });
}

pub(crate) fn apply_create(
    doc: &Doc,
    id: &str,
    order: usize,
    x: f64,
    y: f64,
    marker_text: &str,
    user: &str,
) -> Vec<u8> {
    let objects = doc.get_or_insert_map("objects");
    let mut txn = doc.transact_mut_with("local");
    let object = objects.insert(&mut txn, id, MapPrelim::default());
    let now = now_ms();
    let z = format!("a{order:010}");
    object.insert(&mut txn, "id", id);
    object.insert(&mut txn, "type", "sticky");
    object.insert(&mut txn, "z", z);
    object.insert(&mut txn, "createdBy", user);
    object.insert(&mut txn, "x", x);
    object.insert(&mut txn, "y", y);
    object.insert(&mut txn, "w", 200.0);
    object.insert(&mut txn, "h", 120.0);
    object.insert(&mut txn, "rotation", 0.0);
    object.insert(&mut txn, "text", TextPrelim::new(marker_text));
    object.insert(&mut txn, "createdAt", now);
    object.insert(&mut txn, "updatedAt", now);
    txn.encode_update_v1()
}

pub(crate) fn apply_move(doc: &Doc, id: &str, x: f64, y: f64, marker_text: &str) -> Vec<u8> {
    let objects = doc.get_or_insert_map("objects");
    let mut txn = doc.transact_mut_with("local");
    let Some(Out::YMap(object)) = objects.get(&txn, id) else {
        return Vec::new();
    };
    let text = match object.get(&txn, "text") {
        Some(Out::YText(text)) => Some(text),
        _ => None,
    };
    let now = now_ms();
    object.insert(&mut txn, "x", x);
    object.insert(&mut txn, "y", y);
    object.insert(&mut txn, "updatedAt", now);
    if let Some(text) = text {
        let len = text.len(&txn);
        text.remove_range(&mut txn, 0, len);
        text.insert(&mut txn, 0, marker_text);
    } else {
        object.insert(&mut txn, "text", TextPrelim::new(marker_text));
    }
    txn.encode_update_v1()
}

pub(crate) fn canonical_hash(doc: &Doc) -> (String, usize) {
    let txn = doc.transact();
    let mut entries = Vec::new();
    if let Some(objects) = txn.get_map("objects") {
        for (id, value) in objects.iter(&txn) {
            if let Out::YMap(object) = value {
                let field = |name: &str| {
                    object
                        .get(&txn, name)
                        .map_or_else(String::new, |value| value.to_string(&txn))
                };
                entries.push(format!(
                    "{id}:{}:{}:{}:{}",
                    field("text"),
                    field("x"),
                    field("y"),
                    field("updatedAt")
                ));
            }
        }
    }
    entries.sort();
    let mut hasher = DefaultHasher::new();
    entries.hash(&mut hasher);
    let count = entries.len();
    (format!("{:016x}", hasher.finish()), count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use anyhow::Result;
    use yrs::{StateVector, Update, updates::decoder::Decode};

    #[test]
    fn parses_markers() {
        assert_eq!(parse_marker("m:1:2:3"), Some((1, 2)));
        assert_eq!(parse_marker("note"), None);
        assert_eq!(parse_marker("m:1:2"), None);
        assert_eq!(parse_marker("m:1:2:3:4"), None);
        assert_eq!(parse_marker("m:x:2:3"), None);
        assert_eq!(marker(1, 2, 3), "m:1:2:3");
    }

    #[test]
    fn generates_ulids() {
        let first = ulid();
        let second = ulid();
        assert_eq!(first.len(), 26);
        assert_eq!(second.len(), 26);
        assert_ne!(first, second);
        assert!(first.bytes().all(|byte| ALPHABET.contains(&byte)));
    }

    #[test]
    fn creates_and_moves_objects() -> Result<()> {
        let doc = Doc::new();
        let created = apply_create(&doc, "obj-1", 1, 10.0, 20.0, "m:0:0:1", "user");
        assert!(!created.is_empty());
        let moved = apply_move(&doc, "obj-1", 30.0, 40.0, "m:0:0:2");
        assert!(!moved.is_empty());
        let (hash, count) = canonical_hash(&doc);
        assert_eq!(count, 1);
        assert_eq!(hash.len(), 16);
        let missing = apply_move(&doc, "missing", 1.0, 2.0, "m:0:0:3");
        assert!(missing.is_empty());
        let text = {
            let txn = doc.transact();
            let objects = txn
                .get_map("objects")
                .ok_or_else(|| anyhow::anyhow!("missing objects map"))?;
            let Some(Out::YMap(object)) = objects.get(&txn, "obj-1") else {
                anyhow::bail!("object missing");
            };
            let Some(Out::YText(text)) = object.get(&txn, "text") else {
                anyhow::bail!("text missing");
            };
            text.get_string(&txn)
        };
        assert_eq!(text, "m:0:0:2");
        Ok(())
    }

    #[test]
    fn move_replaces_missing_text_field() {
        let doc = Doc::new();
        let objects = doc.get_or_insert_map("objects");
        let mut txn = doc.transact_mut();
        let object = objects.insert(&mut txn, "obj", MapPrelim::default());
        object.insert(&mut txn, "x", 0.0);
        drop(txn);
        apply_move(&doc, "obj", 5.0, 6.0, "m:0:0:9");
        let (hash, count) = canonical_hash(&doc);
        assert_eq!(count, 1);
        assert_eq!(hash.len(), 16);
    }

    #[test]
    fn observer_records_remote_markers_once() -> Result<()> {
        let latency = Arc::new(Latency::new());
        let source = Doc::new();
        let target = Doc::new();
        install_observer(&target, 0, 1, Arc::clone(&latency));
        latency.record_apply("m:0:0:1".into());
        let update = apply_create(&source, "obj-1", 0, 0.0, 0.0, "m:0:0:1", "user");
        target
            .transact_mut()
            .apply_update(Update::decode_v1(&update)?)?;
        target
            .transact_mut()
            .apply_update(Update::decode_v1(&update)?)?;
        assert_eq!(latency.sample_count(), 1);
        let own = apply_create(&target, "obj-2", 1, 0.0, 0.0, "m:0:1:2", "user");
        target
            .transact_mut()
            .apply_update(Update::decode_v1(&own)?)?;
        assert_eq!(latency.sample_count(), 1);
        Ok(())
    }

    #[test]
    fn state_can_be_encoded_and_compared() -> Result<()> {
        let doc = Doc::new();
        apply_create(&doc, "obj", 0, 1.0, 2.0, "m:0:0:1", "user");
        let update = doc
            .transact()
            .encode_state_as_update_v1(&StateVector::default());
        let clone = Doc::new();
        clone
            .transact_mut()
            .apply_update(Update::decode_v1(&update)?)?;
        assert_eq!(canonical_hash(&doc), canonical_hash(&clone));
        Ok(())
    }
}
