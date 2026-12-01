use std::{
    io::{Read, Write},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
};

use nsh_core::prelude::*;
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use tokio::sync::mpsc;

use crate::utf8::Utf8StreamDecoder;

/// Exit notification delivered when an SSH PTY process finishes.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct SshExitEvent {
    /// Exit status code when available.
    pub code: Option<u32>,
    /// Human-readable status summary.
    pub message: String,
}

/// Events streamed from a PTY reader/wait supervisor thread to the engine task.
pub enum PtyEvent {
    Data(String),
    Exit(SshExitEvent),
}

struct SessionState {
    alive: AtomicBool,
    closed: AtomicBool,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Option<Box<dyn Write + Send>>>,
    killer: Mutex<Option<Box<dyn ChildKiller + Send + Sync>>>,
}

/// Thread-safe handle to a live PTY-backed subprocess.
#[derive(Clone)]
pub struct PtySessionHandle {
    state: Arc<SessionState>,
}

impl PtySessionHandle {
    /// Returns whether the underlying child process has not yet exited or been closed.
    pub fn is_alive(&self) -> bool {
        self.state.alive.load(Ordering::Acquire) && !self.state.closed.load(Ordering::Acquire)
    }

    /// Returns whether `close` has been requested on this session.
    pub fn is_closed(&self) -> bool {
        self.state.closed.load(Ordering::Acquire)
    }

    /// Writes UTF-8 terminal input bytes to the PTY master.
    pub fn write(&self, data: &str) -> Result<(), String> {
        if self.state.closed.load(Ordering::Acquire) {
            return Err("Session is closed".to_owned());
        }
        let mut guard = self
            .state
            .writer
            .lock()
            .map_err(|_| "Session writer lock poisoned".to_owned())?;
        let Some(writer) = guard.as_mut() else {
            return Err("Session input is closed".to_owned());
        };
        writer
            .write_all(data.as_bytes())
            .and_then(|_| writer.flush())
            .map_err(|err| format!("Failed writing to terminal: {err}"))
    }

    /// Resizes the PTY window dimensions in character cells.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        if self.state.closed.load(Ordering::Acquire) {
            return Ok(());
        }
        let cols = cols.clamp(20, 500);
        let rows = rows.clamp(5, 200);
        let guard = self
            .state
            .master
            .lock()
            .map_err(|_| "Session master lock poisoned".to_owned())?;
        if let Some(master) = guard.as_ref() {
            master
                .resize(PtySize {
                    rows,
                    cols,
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(|err| format!("Failed resizing PTY: {err}"))?;
        }
        Ok(())
    }

    /// Terminates the child process and releases PTY handles immediately.
    pub fn close(&self) {
        if self.state.closed.swap(true, Ordering::AcqRel) {
            return;
        }
        self.state.alive.store(false, Ordering::Release);

        if let Ok(mut killer) = self.state.killer.lock()
            && let Some(mut killer) = killer.take()
        {
            let _ = killer.kill();
        }
        if let Ok(mut writer) = self.state.writer.lock() {
            writer.take();
        }
        if let Ok(mut master) = self.state.master.lock() {
            master.take();
        }
    }
}

/// Spawns `program` inside a native PTY (ConPTY on Windows, openpty on Unix) and streams output.
pub fn spawn_pty_command(
    program: &str,
    args: &[String],
    cols: u16,
    rows: u16,
) -> Result<(PtySessionHandle, mpsc::UnboundedReceiver<PtyEvent>), String> {
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: rows.clamp(5, 200),
            cols: cols.clamp(20, 500),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|err| format!("Could not open native PTY: {err}"))?;

    let mut cmd = CommandBuilder::new(program);
    for arg in args {
        cmd.arg(arg);
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|err| format!("Could not launch `{program}`: {err}"))?;

    // Drop the slave handle in the parent right away so process exit delivers EOF cleanly.
    drop(pair.slave);

    let killer = child.clone_killer();
    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|err| format!("Could not clone PTY reader: {err}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|err| format!("Could not take PTY writer: {err}"))?;

    let state = Arc::new(SessionState {
        alive: AtomicBool::new(true),
        closed: AtomicBool::new(false),
        master: Mutex::new(Some(pair.master)),
        writer: Mutex::new(Some(writer)),
        killer: Mutex::new(Some(killer)),
    });

    let (tx, rx) = mpsc::unbounded_channel();

    let reader_tx = tx.clone();
    let reader_state = state.clone();
    let reader_handle = thread::Builder::new()
        .name("outpost-pty-read".to_owned())
        .spawn(move || {
            let mut buf = [0_u8; 4096];
            let mut decoder = Utf8StreamDecoder::new();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        if reader_state.closed.load(Ordering::Acquire) {
                            break;
                        }
                        let text = decoder.push(&buf[..n]);
                        if !text.is_empty() && reader_tx.send(PtyEvent::Data(text)).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            if !reader_state.closed.load(Ordering::Acquire) {
                let tail = decoder.finish();
                if !tail.is_empty() {
                    let _ = reader_tx.send(PtyEvent::Data(tail));
                }
            }
        })
        .map_err(|err| format!("Could not spawn PTY reader thread: {err}"))?;

    let wait_state = state.clone();
    thread::Builder::new()
        .name("outpost-pty-wait".to_owned())
        .spawn(move || {
            let wait_result = child.wait();
            wait_state.alive.store(false, Ordering::Release);

            // Dropping master/writer closes Windows ConPTY's write pipe so the reader drains and reaches EOF.
            if let Ok(mut writer) = wait_state.writer.lock() {
                writer.take();
            }
            if let Ok(mut master) = wait_state.master.lock() {
                master.take();
            }
            if let Ok(mut killer) = wait_state.killer.lock() {
                killer.take();
            }

            let _ = reader_handle.join();

            if wait_state.closed.load(Ordering::Acquire) {
                return;
            }

            let event = match wait_result {
                Ok(status) => {
                    let code = status.exit_code();
                    let message = if status.success() {
                        "SSH session closed normally.".to_owned()
                    } else {
                        format!("SSH session exited ({status}).")
                    };
                    SshExitEvent {
                        code: Some(code),
                        message,
                    }
                }
                Err(err) => SshExitEvent {
                    code: None,
                    message: format!("SSH process wait failed: {err}"),
                },
            };
            let _ = tx.send(PtyEvent::Exit(event));
        })
        .map_err(|err| format!("Could not spawn PTY wait thread: {err}"))?;

    Ok((PtySessionHandle { state }, rx))
}

#[cfg(test)]
mod tests {
    use std::{sync::mpsc, thread, time::Duration};

    use super::{PtyEvent, spawn_pty_command};

    #[test]
    fn spawns_local_command_and_streams_output_then_exit() {
        #[cfg(windows)]
        let (program, args) = (
            "cmd.exe",
            vec!["/c".to_owned(), "echo hello-outpost-pty".to_owned()],
        );
        #[cfg(not(windows))]
        let (program, args) = (
            "sh",
            vec![
                "-c".to_owned(),
                "printf 'hello-outpost-pty'".to_owned(),
            ],
        );

        let (handle, mut rx) = spawn_pty_command(program, &args, 80, 24).unwrap();
        let (test_tx, test_rx) = mpsc::channel();
        let writer_handle = handle.clone();
        thread::spawn(move || {
            while let Some(ev) = rx.blocking_recv() {
                if let PtyEvent::Data(ref chunk) = ev
                    && chunk.contains("\x1b[6n")
                {
                    let _ = writer_handle.write("\x1b[1;1R");
                }
                let is_exit = matches!(ev, PtyEvent::Exit(_));
                if test_tx.send(ev).is_err() || is_exit {
                    break;
                }
            }
        });

        let mut output = String::new();
        let exit_code: Option<u32>;
        let deadline = std::time::Instant::now() + Duration::from_secs(15);

        loop {
            let remaining = deadline.saturating_duration_since(std::time::Instant::now());
            assert!(!remaining.is_zero(), "timed out waiting for PTY output: {output:?}");
            match test_rx.recv_timeout(remaining) {
                Ok(PtyEvent::Data(chunk)) => output.push_str(&chunk),
                Ok(PtyEvent::Exit(ev)) => {
                    exit_code = ev.code;
                    break;
                }
                Err(_) => panic!("timed out or disconnected waiting for PTY exit: {output:?}"),
            }
        }

        handle.close();
        assert!(
            output.contains("hello-outpost-pty"),
            "unexpected PTY output: {output:?}"
        );
        assert_eq!(exit_code, Some(0));
    }
}
