//! Shuffled and duplicate delivery must converge across independent editors.
use proptest::prelude::*;
use yrs::{
    Doc, GetString, Map, ReadTxn, Text, Transact, Update, types::ToJson, updates::decoder::Decode,
};

proptest! {
    #![proptest_config(ProptestConfig::with_cases(32))]
    #[test]
    fn three_documents_converge(operations in prop::collection::vec((0usize..3,0u8..4,0u8..8,any::<u32>()),1..64)) {
        let docs=[Doc::with_client_id(1),Doc::with_client_id(2),Doc::with_client_id(3)];
        let mut updates=Vec::new();
        for (editor,kind,key,seed) in &operations {
            let doc=&docs[*editor];
            let map=doc.get_or_insert_map("objects");
            let text=doc.get_or_insert_text("text");
            let mut txn=doc.transact_mut();
            match kind {
                0=>{map.insert(&mut txn,key.to_string(),format!("created {seed}"));},
                1=>{map.insert(&mut txn,key.to_string(),format!("updated {seed}"));},
                2=>{map.remove(&mut txn,&key.to_string());},
                _=>{text.insert(&mut txn,0,&seed.to_string());if text.len(&txn)>8 {text.remove_range(&mut txn,0,1);}},
            }
            updates.push(txn.encode_update_v1());
        }
        for (index,doc) in docs.iter().enumerate() {
            let mut order:Vec<_>=(0..updates.len()).collect();
            order.sort_by_key(|i|operations[*i].3.wrapping_mul(u32::try_from(index+13).unwrap_or_default()));
            for i in order {
                doc.transact_mut().apply_update(Update::decode_v1(&updates[i]).map_err(|e|TestCaseError::fail(e.to_string()))?).map_err(|e|TestCaseError::fail(e.to_string()))?;
                doc.transact_mut().apply_update(Update::decode_v1(&updates[i]).map_err(|e|TestCaseError::fail(e.to_string()))?).map_err(|e|TestCaseError::fail(e.to_string()))?;
            }
        }
        let state=|doc:&Doc| {let map=doc.get_or_insert_map("objects");let text=doc.get_or_insert_text("text");let txn=doc.transact();(map.to_json(&txn),text.get_string(&txn),txn.state_vector())};
        prop_assert_eq!(state(&docs[0]),state(&docs[1]));
        prop_assert_eq!(state(&docs[1]),state(&docs[2]));
    }
}
