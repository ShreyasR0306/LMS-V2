use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use tauri::{Manager, State};

struct BackendProcess(Mutex<Option<Child>>);
struct PythonBackendProcess(Mutex<Option<Child>>);

#[cfg(windows)]
fn hide_console(command: &mut Command) {
    use std::os::windows::process::CommandExt;

    command.creation_flags(0x08000000);
}

fn api_is_healthy() -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], 5000));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    if stream
        .write_all(b"GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .is_err()
    {
        return false;
    }

    let mut response = String::new();
    stream.read_to_string(&mut response).is_ok()
        && response.starts_with("HTTP/1.1 200")
        && response.contains("\"service\":\"lms-api\"")
}

fn python_api_is_healthy() -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], 8000));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    if stream
        .write_all(b"GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .is_err()
    {
        return false;
    }

    let mut response = String::new();
    stream.read_to_string(&mut response).is_ok()
        && response.starts_with("HTTP/1.1 200")
}

fn resolve_packaged_paths(resource_dir: &Path) -> Result<(PathBuf, PathBuf), io::Error> {
    let candidates = [resource_dir.to_path_buf(), resource_dir.join("resources")];
    let mut searched = Vec::new();

    for backend_dir in candidates {
        let node = backend_dir.join("node.exe");
        let server = backend_dir.join("lms-backend").join("src").join("server.js");
        searched.push(format!("Node: {}, API: {}", node.display(), server.display()));
        if node.is_file() && server.is_file() {
            return Ok((node, backend_dir));
        }
    }

    Err(io::Error::new(
        io::ErrorKind::NotFound,
        format!(
            "Bundled LMS backend runtime is missing. Checked: {}",
            searched.join("; ")
        ),
    ))
}

fn resolve_python_backend(resource_dir: &Path) -> Result<(PathBuf, PathBuf), io::Error> {
    let candidates = [
        resource_dir.join("lms-python-backend"),
        resource_dir.join("resources").join("lms-python-backend"),
    ];
    let mut searched = Vec::new();

    for backend_dir in candidates {
        let executable = backend_dir.join("lms-backend.exe");
        searched.push(executable.display().to_string());
        if executable.is_file() {
            return Ok((executable, backend_dir));
        }
    }

    Err(io::Error::new(
        io::ErrorKind::NotFound,
        format!(
            "Bundled LMS v2 Python backend is missing. Checked: {}",
            searched.join("; ")
        ),
    ))
}

fn start_backend(app: &tauri::App) -> Result<Child, Box<dyn std::error::Error>> {
    let resource_dir = app.path().resource_dir()?;
    let (node, backend_dir) = resolve_packaged_paths(&resource_dir)?;

    let data_dir = app.path().app_data_dir()?;
    fs::create_dir_all(&data_dir)?;
    let config_path = data_dir.join(".env");
    let log_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(data_dir.join("backend.log"))?;
    writeln!(
        &log_file,
        "Starting bundled LMS API from {} with Node at {}",
        backend_dir.display(),
        node.display()
    )?;
    let stderr = log_file.try_clone()?;

    let mut command = Command::new(node);
    command
        .arg(PathBuf::from("lms-backend").join("src").join("server.js"))
        .current_dir(&backend_dir)
        .env("HOST", "127.0.0.1")
        .env("PORT", "5000")
        .env("LMS_CONFIG_PATH", config_path)
        .env_remove("TOOLCRIB_LICENSE_PRIVATE_KEY")
        .env_remove("ED25519_PRIVATE_KEY")
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(stderr));
    #[cfg(windows)]
    hide_console(&mut command);

    Ok(command.spawn()?)
}

fn start_python_backend(app: &tauri::App) -> Result<Child, Box<dyn std::error::Error>> {
    let resource_dir = app.path().resource_dir()?;
    let (executable, backend_dir) = resolve_python_backend(&resource_dir)?;
    let data_dir = app.path().app_data_dir()?;
    fs::create_dir_all(&data_dir)?;
    let log_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(data_dir.join("python-backend.log"))?;
    let stderr = log_file.try_clone()?;

    let mut command = Command::new(executable);
    command
        .current_dir(&backend_dir)
        .env("JWT_SECRET_FILE", data_dir.join("jwt.secret"))
        .env("DATABASE_URL", format!("sqlite:///{}/license_management.db", data_dir.to_string_lossy().replace('\\', "/").trim_start_matches('/')))
        .env("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174")
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(stderr));
    #[cfg(windows)]
    hide_console(&mut command);

    Ok(command.spawn()?)
}

fn wait_for_backend(child: &mut Child) -> io::Result<()> {
    let deadline = Instant::now() + Duration::from_secs(45);
    while Instant::now() < deadline {
        if let Some(status) = child.try_wait()? {
            return Err(io::Error::other(format!(
                "The LMS API exited during startup with status {status}. Check backend.log in the app data folder."
            )));
        }
        if api_is_healthy() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(250));
    }

    Err(io::Error::new(
        io::ErrorKind::TimedOut,
        "The LMS API did not start within 45 seconds. Check backend.log in the app data folder.",
    ))
}

fn wait_for_python_backend(child: &mut Child) -> io::Result<()> {
    let deadline = Instant::now() + Duration::from_secs(45);
    while Instant::now() < deadline {
        if let Some(status) = child.try_wait()? {
            return Err(io::Error::other(format!(
                "The LMS v2 Python API exited during startup with status {status}. Check python-backend.log in the app data folder."
            )));
        }
        if python_api_is_healthy() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(250));
    }

    Err(io::Error::new(
        io::ErrorKind::TimedOut,
        "The LMS v2 Python API did not start within 45 seconds. Check python-backend.log in the app data folder.",
    ))
}

fn show_startup_error(message: &str) {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;

        unsafe extern "system" {
            fn MessageBoxW(
                window: *mut std::ffi::c_void,
                text: *const u16,
                caption: *const u16,
                kind: u32,
            ) -> i32;
        }

        let text: Vec<u16> = OsStr::new(message).encode_wide().chain(Some(0)).collect();
        let caption: Vec<u16> = OsStr::new("License Management System")
            .encode_wide()
            .chain(Some(0))
            .collect();
        unsafe {
            MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), 0x10);
        }
    }
    #[cfg(not(windows))]
    eprintln!("{message}");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
                return Ok(());
            }

            let mut node_backend = None;
            let mut python_backend = None;
            let mut startup_errors = Vec::<String>::new();

            if !api_is_healthy() {
                match (|| -> Result<Child, Box<dyn std::error::Error>> {
                    let mut backend = start_backend(app)?;
                    if let Err(error) = wait_for_backend(&mut backend) {
                        let _ = backend.kill();
                        let _ = backend.wait();
                        return Err(error.into());
                    }
                    Ok(backend)
                })() {
                    Ok(backend) => node_backend = Some(backend),
                    Err(error) => {
                        startup_errors.push(format!("Node LMS API: {error}"));
                    }
                }
            }

            if !python_api_is_healthy() {
                match (|| -> Result<Child, Box<dyn std::error::Error>> {
                    let mut backend = start_python_backend(app)?;
                    if let Err(error) = wait_for_python_backend(&mut backend) {
                        let _ = backend.kill();
                        let _ = backend.wait();
                        return Err(error.into());
                    }
                    Ok(backend)
                })() {
                    Ok(backend) => python_backend = Some(backend),
                    Err(error) => {
                        startup_errors.push(format!("LMS v2 Python API: {error}"));
                    }
                }
            }

            app.manage(BackendProcess(Mutex::new(node_backend)));
            app.manage(PythonBackendProcess(Mutex::new(python_backend)));

            if !startup_errors.is_empty() {
                let message = format!(
                    "The LMS window will stay open, but one or more APIs did not start.\n\n{}\n\nCheck backend.log and python-backend.log in %APPDATA%\\com.prometrix.lms.",
                    startup_errors.join("\n")
                );
                show_startup_error(&message);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                if let Some(backend) = window.app_handle().try_state::<BackendProcess>() {
                    stop_backend(backend);
                }
                if let Some(backend) = window.app_handle().try_state::<PythonBackendProcess>() {
                    stop_python_backend(backend);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

fn stop_backend(backend: State<'_, BackendProcess>) {
    if let Ok(mut child) = backend.0.lock() {
        if let Some(child) = child.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn stop_python_backend(backend: State<'_, PythonBackendProcess>) {
    if let Ok(mut child) = backend.0.lock() {
        if let Some(child) = child.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::resolve_packaged_paths;
    use std::{
        fs,
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };

    fn temporary_directory() -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("lms-resource-layout-{}-{nonce}", std::process::id()))
    }

    fn create_layout(root: &PathBuf) {
        fs::create_dir_all(root.join("lms-backend").join("src")).unwrap();
        fs::write(root.join("node.exe"), b"").unwrap();
        fs::write(root.join("lms-backend").join("src").join("server.js"), b"").unwrap();
    }

    #[test]
    fn resolves_resources_at_the_tauri_resource_root() {
        let resource_dir = temporary_directory();
        create_layout(&resource_dir);

        let resolved = resolve_packaged_paths(&resource_dir).unwrap();
        assert_eq!(resolved.0, resource_dir.join("node.exe"));
        assert_eq!(resolved.1, resource_dir);

        fs::remove_dir_all(resource_dir).unwrap();
    }

    #[test]
    fn resolves_resources_nested_under_a_resources_directory() {
        let resource_dir = temporary_directory();
        let packaged_resources = resource_dir.join("resources");
        create_layout(&packaged_resources);

        let resolved = resolve_packaged_paths(&resource_dir).unwrap();
        assert_eq!(resolved.0, packaged_resources.join("node.exe"));
        assert_eq!(resolved.1, packaged_resources);

        fs::remove_dir_all(resource_dir).unwrap();
    }
}
