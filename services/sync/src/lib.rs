//! Mirro board synchronization, transport, and durable storage.
#![deny(dead_code)]

#[cfg(test)]
mod tests {
    #[test]
    fn fractional_order_between_neighbors() -> anyhow::Result<()> {
        assert_eq!(
            crate::board::fractional_index::generate_key_between(Some("a0"), Some("a1"))?,
            "a0V"
        );
        Ok(())
    }
}
