use crate::r#gen::errors::{self, ErrorInfo};
use std::time::{Duration, Instant};
pub(crate) const MAX_FRAME: usize = 2 * 1024 * 1024;
/// A client asks for full state once per connect, so a small budget covers retries.
const STATE_REQUESTS: u8 = 5;
const STATE_WINDOW: Duration = Duration::from_secs(10);
pub(crate) struct Limits {
    window: Instant,
    messages: u16,
    drops: u8,
    rejected: u8,
    state_window: Instant,
    state_requests: u8,
}
impl Default for Limits {
    fn default() -> Self {
        Self {
            window: Instant::now(),
            messages: 0,
            drops: 0,
            rejected: 0,
            state_window: Instant::now(),
            state_requests: 0,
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
    /// Counts one full-state request. Returns false when the connection asks too often.
    pub(crate) fn state_request(&mut self) -> bool {
        if self.state_window.elapsed() >= STATE_WINDOW {
            self.state_window = Instant::now();
            self.state_requests = 0;
        }
        self.state_requests = self.state_requests.saturating_add(1);
        self.state_requests <= STATE_REQUESTS
    }
    pub(crate) fn read_only(&mut self) -> bool {
        self.drops += 1;
        self.drops >= 20
    }
    /// Counts one write that held objects outside the board limits.
    /// Returns true once the connection keeps sending them.
    pub(crate) fn rejected_write(&mut self) -> bool {
        self.rejected = self.rejected.saturating_add(1);
        self.rejected >= 20
    }
}
