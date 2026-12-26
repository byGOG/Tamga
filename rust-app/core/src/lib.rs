pub mod execution;
pub mod inventory;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use url::Url;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Catalog {
    pub schema_version: u32,
    pub updated_at: String,
    pub categories: Vec<Category>,
    pub applications: Vec<Application>,
    pub official_websites: BTreeMap<String, String>,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Category {
    pub name: String,
    pub display: String,
    pub glyph: String,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Application {
    pub name: String,
    pub description: String,
    pub category: String,
    pub initial: String,
    pub color: String,
    pub id: Option<String>,
    pub action: Option<String>,
    pub url: Option<String>,
    pub logo_key: Option<String>,
    #[serde(default)]
    pub install_arguments: Vec<String>,
    #[serde(default)]
    pub additional_packages: Vec<Dependency>,
    // Keep legacy data readable, but never export or execute script text.
    #[serde(skip_serializing)]
    pub command: Option<String>,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Dependency {
    pub name: String,
    pub id: String,
    pub version: Option<String>,
    pub description: Option<String>,
    #[serde(default)]
    pub skip_state_verification: bool,
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Operation {
    Install,
    Upgrade,
    Uninstall,
    Download,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Plan {
    pub id: String,
    pub source: String,
    pub name: String,
    pub args: Vec<String>,
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b))
}
pub fn safe_url(value: &str) -> bool {
    Url::parse(value).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host_str().is_some()
            && u.username().is_empty()
            && u.password().is_none()
    })
}
impl Application {
    pub fn package_source(&self) -> Result<&'static str, String> {
        if !matches!(self.action.as_deref(), None | Some("Winget")) {
            return Err("Bu kayıt WinGet paketi değil.".into());
        }
        let id = self
            .id
            .as_deref()
            .filter(|id| valid_id(id))
            .ok_or("Geçersiz paket kimliği")?;
        // The legacy catalog currently contains only these explicit forms.
        // Never forward catalog-provided flags or accept a frontend-provided source.
        let args = self
            .install_arguments
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>();
        match args.as_slice() {
            [] => Ok("winget"),
            ["install", "-e" | "--exact", "--id", given] if *given == id => Ok("winget"),
            ["install", "-e" | "--exact", "--id", given, "--source", "msstore"] if *given == id => {
                Ok("msstore")
            }
            ["install", "-e" | "--exact", "--id", given, "--source", "winget"] if *given == id => {
                Ok("winget")
            }
            _ => Err("Desteklenmeyen katalog kurulum parametreleri.".into()),
        }
    }
}
impl Catalog {
    pub fn parse(data: &str) -> Result<Self, String> {
        let parsed: Self =
            serde_json::from_str(data.trim_start_matches('\u{feff}')).map_err(|e| e.to_string())?;
        if parsed.schema_version != 1
            || parsed.categories.is_empty()
            || parsed.applications.is_empty()
        {
            return Err("Desteklenmeyen veya boş katalog.".into());
        }
        let mut cats = HashSet::new();
        for cat in &parsed.categories {
            if cat.name.trim().is_empty() || !cats.insert(cat.name.as_str()) {
                return Err("Geçersiz kategori.".into());
            }
        }
        let mut names = HashSet::new();
        let mut ids = HashSet::new();
        for app in &parsed.applications {
            if app.name.trim().is_empty()
                || !names.insert(app.name.to_lowercase())
                || !cats.contains(app.category.as_str())
            {
                return Err(format!("Geçersiz uygulama: {}", app.name));
            }
            match app.action.as_deref() {
                Some("Url" | "PowerShell") => {
                    if app.id.is_some()
                        || !app.install_arguments.is_empty()
                        || !app.additional_packages.is_empty()
                        || !app.url.as_deref().is_some_and(safe_url)
                    {
                        return Err(format!("Geçersiz kaynak: {}", app.name));
                    }
                }
                None | Some("Winget") => {
                    app.package_source()?;
                    if !ids.insert(app.id.as_ref().unwrap().to_ascii_lowercase()) {
                        return Err("Yinelenen paket kimliği.".into());
                    }
                    if app
                        .additional_packages
                        .iter()
                        .any(|d| !valid_id(&d.id) || d.name.trim().is_empty())
                    {
                        return Err("Geçersiz ek paket.".into());
                    }
                }
                _ => return Err(format!("Bilinmeyen kayıt türü: {}", app.name)),
            }
        }
        if parsed.official_websites.values().any(|s| !safe_url(s)) {
            return Err("Geçersiz resmi site.".into());
        }
        Ok(parsed)
    }
    pub fn bundled() -> Result<Self, String> {
        Self::parse(include_str!("../../../catalog.json"))
    }
    pub fn website(&self, name: &str) -> Result<&str, String> {
        let app = self
            .applications
            .iter()
            .find(|a| a.name == name)
            .ok_or("Kayıt bulunamadı")?;
        app.url
            .as_deref()
            .or_else(|| self.official_websites.get(name).map(String::as_str))
            .filter(|u| safe_url(u))
            .ok_or("Geçerli site yok".into())
    }
    pub fn plan(
        &self,
        names: &[String],
        operation: Operation,
        download_dir: &Path,
    ) -> Result<Vec<Plan>, String> {
        if names.is_empty() || names.len() > self.applications.len() {
            return Err("Geçersiz seçim.".into());
        }
        let mut seen = HashSet::new();
        let mut plans = Vec::new();
        for name in names {
            let app = self
                .applications
                .iter()
                .find(|a| &a.name == name)
                .ok_or("Kayıt bulunamadı")?;
            let source = app.package_source()?;
            let id = app.id.as_deref().ok_or("Paket kimliği yok")?;
            if seen.insert(id.to_ascii_lowercase()) {
                plans.push(package_plan(
                    &app.name,
                    id,
                    source,
                    operation,
                    download_dir,
                )?);
            }
            if operation == Operation::Install {
                for dep in &app.additional_packages {
                    if seen.insert(dep.id.to_ascii_lowercase()) {
                        plans.push(package_plan(
                            &dep.name,
                            &dep.id,
                            "winget",
                            operation,
                            download_dir,
                        )?);
                    }
                }
            }
        }
        Ok(plans)
    }
}
fn package_plan(
    name: &str,
    id: &str,
    source: &str,
    op: Operation,
    dir: &Path,
) -> Result<Plan, String> {
    if !valid_id(id) || !matches!(source, "winget" | "msstore") {
        return Err("Geçersiz paket veya kaynak.".into());
    }
    let verb = match op {
        Operation::Install => "install",
        Operation::Upgrade => "upgrade",
        Operation::Uninstall => "uninstall",
        Operation::Download => "download",
    };
    let mut args = vec![verb.into(), "--id".into(), id.into(), "--exact".into()];
    args.extend(["--source".into(), source.into()]);
    if op == Operation::Download {
        args.extend([
            "--download-directory".into(),
            dir.join(id).to_str().ok_or("Geçersiz dizin")?.into(),
        ]);
    }
    if op == Operation::Install {
        args.push("--no-upgrade".into());
    }
    args.push("--disable-interactivity".into());
    Ok(Plan {
        id: id.into(),
        source: source.into(),
        name: name.into(),
        args,
    })
}

#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum ReadOperation {
    Version,
    Installed,
    Updates,
}

pub fn read_args(op: ReadOperation) -> &'static [&'static str] {
    match op {
        ReadOperation::Version => &["--version"],
        ReadOperation::Installed => &["list", "--disable-interactivity"],
        ReadOperation::Updates => &[
            "list",
            "--upgrade-available",
            "--include-unknown",
            "--disable-interactivity",
        ],
    }
}
#[derive(Debug, Serialize)]
pub struct ReadResult {
    pub success: bool,
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}
pub fn read_winget(op: ReadOperation) -> Result<ReadResult, String> {
    run_winget(read_args(op))
}

pub(crate) fn run_winget(args: &[&str]) -> Result<ReadResult, String> {
    #[cfg(not(windows))]
    {
        let _ = args;
        Err("WinGet yalnızca Windows üzerinde kullanılabilir.".into())
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let exe = winget_path()?;
        let mut command = std::process::Command::new(exe);
        command.args(args).creation_flags(0x08000000);
        let seconds = if args.starts_with(&["list", "--id"]) { 15 } else { 45 };
        read_with_timeout(&mut command, std::time::Duration::from_secs(seconds))
    }
}
pub fn download_directory() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("%LOCALAPPDATA%"))
        .join("Tamga")
        .join("packages")
}

#[cfg(any(windows, test))]
fn read_with_timeout(command: &mut std::process::Command, timeout: std::time::Duration) -> Result<ReadResult, String> {
    use std::{io::Read, process::Stdio, sync::mpsc, thread, time::Instant};
    let mut child = command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => "WinGet bulunamadı.".to_string(),
            _ => format!("WinGet açılamadı: {e}"),
        })?;
    let deadline = Instant::now() + timeout;
    // Drain both streams concurrently, even when output exceeds the OS pipe buffer.
    let (tx, rx) = mpsc::channel();
    let streams: [Box<dyn Read + Send>; 2] = [
        Box::new(child.stdout.take().unwrap()), Box::new(child.stderr.take().unwrap())
    ];
    for (index, mut stream) in streams.into_iter().enumerate() {
        let sender = tx.clone();
        thread::spawn(move || {
            let mut bytes = Vec::new();
            let result = stream.read_to_end(&mut bytes).map(|_| String::from_utf8_lossy(&bytes).into_owned());
            let _ = sender.send((index, result));
        });
    }
    drop(tx);
    let mut read = || -> Result<ReadResult, String> {
        let mut output = [String::new(), String::new()];
        for _ in 0..2 {
            let (index, result) = rx.recv_timeout(deadline.saturating_duration_since(Instant::now()))
                .map_err(|_| "WinGet sorgusu zaman aşımına uğradı.")?;
            output[index] = result.map_err(|e| e.to_string())?;
        }
        let status = loop {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? { break status; }
            if Instant::now() >= deadline { return Err("WinGet sorgusu zaman aşımına uğradı.".into()); }
            thread::sleep(std::time::Duration::from_millis(20));
        };
        let [stdout, stderr] = output;
        Ok(ReadResult { success: status.success(), code: status.code(), stdout, stderr })
    };
    let result = read();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

#[cfg(all(test, unix))]
#[test]
fn query_deadline_and_output() {
    use std::{process::Command, time::Duration};
    let result = read_with_timeout(Command::new("printf").arg("ok"), Duration::from_secs(5)).unwrap();
    assert_eq!(result.stdout, "ok");
    assert!(result.success);
    let error = read_with_timeout(Command::new("sleep").arg("5"), Duration::from_millis(100)).unwrap_err();
    assert!(error.contains("zaman aşımı"));
}

#[cfg(windows)]
fn winget_path() -> Result<PathBuf, String> {
    // Resolve the installed App Installer alias; never search the working directory/PATH.
    let local = std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA bulunamadı")?;
    let exe = PathBuf::from(local)
        .join("Microsoft")
        .join("WindowsApps")
        .join("winget.exe");
    if !exe.is_absolute() {
        return Err("WinGet yolu geçersiz.".into());
    }
    Ok(exe)
}
