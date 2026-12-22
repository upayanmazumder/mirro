//! Keeps objects written by clients inside the limits of the mutation path.
//!
//! A client update is integrated first, because only the document can resolve which object
//! each change belongs to. Objects that the update touched are then read back and validated,
//! and any that break a limit are removed again in the same step.
use super::{document, validate};
use crate::r#gen::errors::{self, ErrorInfo};
use std::{
    collections::BTreeSet,
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
};
use yrs::{
    Doc, GetString, Map, Out, ReadTxn, Text, Transact, TransactionMut, WriteTxn,
    types::{DeepObservable, EntryChange, Event, PathSegment},
};

const OBSERVER: &str = "write-guard";

/// Object keys that one transaction changed.
#[derive(Default)]
pub(crate) struct Touched {
    keys: BTreeSet<String>,
    inserted: BTreeSet<String>,
    replaced: BTreeSet<String>,
}

/// Records which objects a client update changes.
pub(crate) struct WriteGuard {
    armed: Arc<AtomicBool>,
    touched: Arc<Mutex<Touched>>,
}

impl WriteGuard {
    pub(crate) fn new(doc: &Doc) -> Self {
        let armed = Arc::new(AtomicBool::new(false));
        let touched = Arc::new(Mutex::new(Touched::default()));
        let (watching, recorded) = (armed.clone(), touched.clone());
        doc.get_or_insert_map("objects")
            .observe_deep(OBSERVER, move |txn, events| {
                if !watching.load(Ordering::Acquire) {
                    return;
                }
                let mut touched = recorded.lock().unwrap_or_else(PoisonError::into_inner);
                for event in events.iter() {
                    record(txn, event, &mut touched);
                }
            });
        Self { armed, touched }
    }

    /// Starts recording. Only changes made until `finish` are kept.
    pub(crate) fn start(&self) {
        *self.touched.lock().unwrap_or_else(PoisonError::into_inner) = Touched::default();
        self.armed.store(true, Ordering::Release);
    }

    pub(crate) fn finish(&self) -> Touched {
        self.armed.store(false, Ordering::Release);
        std::mem::take(&mut *self.touched.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

fn record(txn: &TransactionMut, event: &Event, touched: &mut Touched) {
    match event.path().front() {
        Some(PathSegment::Key(key)) => {
            touched.keys.insert(key.to_string());
        }
        Some(PathSegment::Index(_)) => {}
        None => {
            let Event::Map(map) = event else { return };
            for (key, change) in map.keys(txn) {
                match change {
                    EntryChange::Inserted(_) => {
                        touched.keys.insert(key.to_string());
                        touched.inserted.insert(key.to_string());
                    }
                    EntryChange::Updated(..) => {
                        touched.keys.insert(key.to_string());
                        touched.replaced.insert(key.to_string());
                    }
                    EntryChange::Removed(_) => {}
                }
            }
        }
    }
}

/// Objects to repair and the error to report to the client.
pub(crate) struct Rejection {
    pub remove: Vec<String>,
    /// Existing notes whose only violation is a text past the limit, which merged edits can reach.
    pub trim: Vec<String>,
    pub error: ErrorInfo,
}

enum Verdict {
    Valid,
    TextTooLong,
    Invalid,
}

/// Checks the touched objects and the object count after an update was integrated.
pub(crate) fn inspect(doc: &Doc, touched: &Touched) -> Option<Rejection> {
    let txn = doc.transact();
    let objects = txn.get_map("objects")?;
    let mut remove = Vec::new();
    let mut trim = Vec::new();
    for key in &touched.keys {
        let Some(value) = objects.get(&txn, key) else {
            continue;
        };
        match check(&txn, key, &value) {
            Verdict::Valid => {}
            Verdict::TextTooLong
                if !touched.inserted.contains(key) && !touched.replaced.contains(key) =>
            {
                trim.push(key.clone());
            }
            Verdict::TextTooLong | Verdict::Invalid => remove.push(key.clone()),
        }
    }
    let mut error = errors::VALIDATION_ERROR;
    if !touched.inserted.is_empty() {
        let count = usize::try_from(objects.len(&txn))
            .unwrap_or(usize::MAX)
            .saturating_sub(remove.len());
        let excess = count.saturating_sub(document::MAX_OBJECTS);
        if excess > 0 {
            let trimmed: Vec<String> = touched
                .inserted
                .iter()
                .rev()
                .filter(|key| !remove.contains(key))
                .take(excess)
                .cloned()
                .collect();
            if !trimmed.is_empty() {
                error = errors::BOARD_FULL;
                remove.extend(trimmed);
            }
        }
    }
    (!remove.is_empty() || !trim.is_empty()).then_some(Rejection {
        remove,
        trim,
        error,
    })
}

fn check(txn: &impl ReadTxn, key: &str, value: &Out) -> Verdict {
    let Out::YMap(map) = value else {
        return Verdict::Invalid;
    };
    let Ok(mut json) = document::object_json(map, txn) else {
        return Verdict::Invalid;
    };
    if validate::parse_live(key, &json).is_ok() {
        return Verdict::Valid;
    }
    // Only a shared text can be cut back in place.
    let cut = match (map.get(txn, "text"), json["text"].as_str()) {
        (Some(Out::YText(_)), Some(text)) => text.char_indices().nth(validate::MAX_TEXT),
        _ => None,
    };
    let Some((at, _)) = cut else {
        return Verdict::Invalid;
    };
    json["text"] =
        serde_json::Value::String(json["text"].as_str().unwrap_or_default()[..at].to_owned());
    if validate::parse_live(key, &json).is_ok() {
        Verdict::TextTooLong
    } else {
        Verdict::Invalid
    }
}

/// Removes objects and cuts overlong texts back to the limit, and returns the update that does it.
pub(crate) fn repair(doc: &Doc, rejection: &Rejection, origin: &str) -> Vec<u8> {
    let mut txn = doc.transact_mut_with(origin);
    let objects = txn.get_or_insert_map("objects");
    for key in &rejection.remove {
        objects.remove(&mut txn, key);
    }
    for key in &rejection.trim {
        let Some(Out::YMap(object)) = objects.get(&txn, key) else {
            continue;
        };
        let Some(Out::YText(text)) = object.get(&txn, "text") else {
            continue;
        };
        let current = text.get_string(&txn);
        if let Some((at, _)) = current.char_indices().nth(validate::MAX_TEXT) {
            text.remove_range(
                &mut txn,
                u32::try_from(at).unwrap_or(u32::MAX),
                u32::try_from(current.len() - at).unwrap_or(u32::MAX),
            );
        }
    }
    txn.encode_update_v1()
}
