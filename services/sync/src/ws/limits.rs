use crate::r#gen::errors::{self, ErrorInfo};
use std::time::{Duration, Instant};
pub(crate) const MAX_FRAME: usize = 2 * 1024 * 1024;
pub(crate) struct Limits {
    window: Instant,
    messages: u16,
    drops: u8,
}
impl Default for Limits {
    fn default() -> Self {
        Self {
            window: Instant::now(),
            messages: 0,
            drops: 0,
        }
    }
}
impl Limits {
    pub(crate) fn frame(&mut self, len: usize) -> Result<(), ErrorInfo> {
        if len > MAX_FRAME {
            return Err(errors::FRAME_TOO_LARGE);
        }
        if self.window.elapsed() >= Duration::from_secs(1) {
            self.window = Instant::now();
            self.messages = 0;
        }
        self.messages += 1;
        if self.messages > 200 {
            return Err(errors::RATE_LIMITED);
        }
        Ok(())
    }
    pub(crate) fn read_only(&mut self) -> bool {
        self.drops += 1;
        self.drops >= 20
    }
}
