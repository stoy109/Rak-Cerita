#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

use std::{
    env, fs,
    io::{self, BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

// Keep stdin open for the lifetime of the app. Bun also exits on EOF if the host crashes.
struct Server(Child);
impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn resources() -> io::Result<PathBuf> {
    let exe = env::current_exe()?;
    Ok(exe.parent().unwrap().join(if cfg!(windows) { "panggung" } else { "../lib/panggung" }))
}

fn main() {
    let app = tauri::Builder::default()
        .setup(move |app| {
            let data = app.path().app_data_dir()?;
            fs::create_dir_all(&data)?;
            let guard = fs::OpenOptions::new().write(true).create(true).truncate(false)
                .open(data.join("desktop.lock"))?;
            guard.try_lock().map_err(|_| io::Error::other("Panggung Cerita sudah berjalan"))?;
            let base = resources()?;
            #[cfg(not(windows))]
            let base = base.canonicalize()?;
            let mut cmd = Command::new(base.join(if cfg!(windows) { "bun.exe" } else { "bun" }));
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
            }
            cmd.args(["--no-env-file", "--no-install", "desktop.ts"]).current_dir(&base)
                .env("STORY_DIR", data.join("library"))
                .env("PANGGUNG_PREBUILT", "1")
                .env("PANGGUNG_CODEXBAR", base.join("codexbar/CodexBarCLI"))
                .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit());
            for name in ["LAN_HOST","LAN_INTERFACE","LAN_PASSWORD","TAILSCALE_ORIGIN","TAILSCALE_USER",
                         "BUN_OPTIONS","BUN_INSTALL","STORY_GENRES_PATH","DESIGNER_SKILL_PATH","STORY_CRAFT_PATH"] {
                cmd.env_remove(name);
            }
            let mut server = Server(cmd.spawn()?);
            let stdout = server.0.stdout.take().unwrap();
            let (tx, rx) = mpsc::channel();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    if let Some(port) = line.strip_prefix("READY ").and_then(|s| s.parse::<u16>().ok()) {
                        let _ = tx.send(port);
                    }
                }
            });
            let port = rx.recv_timeout(Duration::from_secs(30))?;
            let url: tauri::Url = format!("http://127.0.0.1:{port}/").parse()?;
            let origin = url.origin();
            let smoke = env::var_os("PANGGUNG_DESKTOP_SMOKE").is_some();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Panggung Cerita").inner_size(1280., 840.).min_inner_size(360., 480.)
                .on_navigation(move |dest| dest.origin() == origin || dest.as_str() == "about:blank")
                .on_page_load(move |window, payload| {
                    if smoke && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                        if window.eval(include_str!("smoke.js")).is_err() {
                            window.app_handle().exit(1);
                        }
                    }
                })
                .on_document_title_changed(move |window, title| {
                    if smoke && title == "PANGGUNG_SMOKE_FAILED" {
                        window.app_handle().exit(1);
                    } else if smoke && title == "PANGGUNG_SMOKE_OK" {
                        println!("PANGGUNG_SMOKE_OK");
                        window.app_handle().exit(0);
                    }
                })
                .build()?;
            app.manage(Mutex::new(Some((server, guard))));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Gagal membuka Panggung Cerita");
    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app.try_state::<Mutex<Option<(Server, fs::File)>>>() {
                if let Ok(mut slot) = state.lock() { drop(slot.take()); }
            }
        }
    });
}
