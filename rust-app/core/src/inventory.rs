use crate::{read_winget, run_winget, Catalog, ReadOperation, ReadResult};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Package {
    pub name: String,
    pub id: String,
    pub installed: String,
    pub available: Option<String>,
    pub source: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Inventory {
    pub winget_version: Option<String>,
    pub packages: Vec<Package>,
    pub complete: bool,
    pub error: Option<String>,
    pub reboot_pending: Option<bool>,
    pub reboot_reasons: Vec<String>,
    pub uac_enabled: Option<bool>,
}

fn clean(input: &str) -> String {
    let mut result = String::new();
    let mut iter = input.chars().peekable();
    while let Some(c) = iter.next() {
        if c == '\x1b' && iter.peek() == Some(&'[') {
            iter.next();
            for next in iter.by_ref() {
                if ('@'..='~').contains(&next) {
                    break;
                }
            }
        } else if c == '\r' {
            if iter.peek() == Some(&'\n') {
                iter.next();
            }
            result.push('\n');
        } else if c != '\x08' {
            result.push(c);
        }
    }
    result
}

fn starts(header: &str) -> Vec<(usize, String)> {
    let mut result = Vec::new();
    let mut pos = 0;
    let mut prev_space = true;
    for ch in header.chars() {
        if !ch.is_whitespace() {
            if prev_space {
                result.push((pos, String::new()));
            }
            if let Some((_, word)) = result.last_mut() {
                word.push(ch);
            }
        }
        prev_space = ch.is_whitespace();
        pos += 1;
    }
    result
}
fn cell(line: &[char], from: usize, to: usize) -> String {
    if from >= line.len() || to <= from {
        return String::new();
    }
    line[from..to.min(line.len())]
        .iter()
        .collect::<String>()
        .trim()
        .to_string()
}
fn has_truncation(s: &str) -> bool {
    s.contains('…') || s.contains("...")
}

/// Parse the column positions rather than matching arbitrary substrings in WinGet output.
/// Unexpected or truncated identifiers make absence uncertain, not "not installed".
pub fn parse_list(output: &str) -> (Vec<Package>, bool) {
    let text = clean(output);
    let lines: Vec<&str> = text.lines().collect();
    let mut found = false;
    let mut complete = true;
    let mut rows = BTreeMap::<String, Package>::new();
    for i in 0..lines.len().saturating_sub(1) {
        let header = starts(lines[i]);
        let id = header
            .iter()
            .find(|(_, s)| matches!(s.to_lowercase().as_str(), "id" | "kimlik"))
            .map(|v| v.0);
        let version = header
            .iter()
            .find(|(_, s)| matches!(s.to_lowercase().as_str(), "version" | "sürüm"))
            .map(|v| v.0);
        let available = header
            .iter()
            .find(|(_, s)| {
                matches!(
                    s.to_lowercase().as_str(),
                    "available" | "kullanılabilir" | "mevcut"
                )
            })
            .map(|v| v.0);
        let source = header
            .iter()
            .find(|(_, s)| matches!(s.to_lowercase().as_str(), "source" | "kaynak"))
            .map(|v| v.0);
        let (Some(id), Some(version)) = (id, version) else {
            continue;
        };
        let sep = lines[i + 1].trim();
        if sep.len() < 8
            || !sep.chars().all(|c| c == '-' || c.is_whitespace())
            || id == 0
            || version <= id
            || available.is_some_and(|p| p <= version)
            || source.is_some_and(|p| p <= available.unwrap_or(version))
        {
            continue;
        }
        found = true;
        for row in &lines[i + 2..] {
            let trim = row.trim();
            if trim.is_empty() {
                break;
            }
            let lower = trim.to_lowercase();
            if lower.starts_with("the following")
                || lower.starts_with("aşağıdaki")
                || lower.starts_with("no installed")
                || lower.starts_with("yüklü paket")
                || (trim.chars().next().is_some_and(|c| c.is_ascii_digit())
                    && (lower.contains("upgrade")
                        || lower.contains("güncelleştirme")
                        || lower.contains("güncelleme")))
            {
                break;
            }
            let chars: Vec<char> = row.chars().collect();
            let name = cell(&chars, 0, id);
            let package_id = cell(&chars, id, version);
            let installed = cell(&chars, version, available.or(source).unwrap_or(chars.len()));
            if name.is_empty()
                || package_id.is_empty()
                || installed.is_empty()
                || package_id.chars().any(char::is_whitespace)
                || has_truncation(&package_id)
            {
                complete = false;
                continue;
            }
            // IDs parsed from a shifted/garbled column must never accidentally match catalog IDs.
            if !row
                .chars()
                .nth(id.saturating_sub(1))
                .is_some_and(char::is_whitespace)
            {
                complete = false;
                continue;
            }
            let available = available
                .map(|start| cell(&chars, start, source.unwrap_or(chars.len())))
                .filter(|s| !s.is_empty() && !has_truncation(s));
            let source = source
                .map(|start| cell(&chars, start, chars.len()))
                .filter(|s| !s.is_empty());
            let key = package_id.to_ascii_lowercase();
            let p = Package {
                name,
                id: package_id,
                installed,
                available,
                source,
            };
            if let Some(previous) = rows.get(&key) {
                if previous.installed != p.installed {
                    complete = false;
                }
            } else {
                rows.insert(key, p);
            }
        }
    }
    (rows.into_values().collect(), found && complete)
}

pub fn scan() -> Inventory {
    let (reboot_pending, reboot_reasons) = reboot_status();
    let mut result = Inventory {
        winget_version: None,
        packages: vec![],
        complete: false,
        error: None,
        reboot_pending,
        reboot_reasons,
        uac_enabled: uac_enabled(),
    };
    match read_winget(ReadOperation::Version) {
        Ok(v) if v.success && !v.stdout.trim().is_empty() => {
            result.winget_version = Some(v.stdout.trim().to_owned())
        }
        Ok(v) => {
            result.error = Some(format!(
                "WinGet sürümü alınamadı: {:?} {}",
                v.code,
                v.stderr.trim()
            ));
            return result;
        }
        Err(e) => {
            result.error = Some(e);
            return result;
        }
    }
    match read_winget(ReadOperation::Installed) {
        Ok(v) if v.success => {
            let (packages, complete) = parse_list(&v.stdout);
            result.packages = packages;
            let lower = v.stdout.to_lowercase() + &v.stderr.to_lowercase();
            result.complete = complete
                && !["failed to", "error when", "başarısız", "kaynak hatası"]
                    .iter()
                    .any(|s| lower.contains(s));
            if !result.complete {
                result.error = Some("WinGet listesinin bir kısmı doğrulanamadı. Eşleşmeyen kayıtlar bilinmiyor olarak gösteriliyor.".into());
            }
        }
        Ok(v) => {
            result.error = Some(format!(
                "WinGet listesi alınamadı (kod {:?}): {}",
                v.code,
                [v.stderr.trim(), v.stdout.trim()].join("\n")
            ))
        }
        Err(e) => result.error = Some(e),
    }
    // The dedicated update list includes packages whose installed version is unknown.
    // If the query fails, keep confirmed updates from the main list.
    if result.winget_version.is_some() && !result.packages.is_empty() {
        if let Ok(updates) = read_winget(ReadOperation::Updates) {
            if updates.success {
                let (rows, _) = parse_list(&updates.stdout);
                for update in rows.into_iter().filter(|p| p.available.is_some()) {
                    if let Some(existing) = result
                        .packages
                        .iter_mut()
                        .find(|p| p.id.eq_ignore_ascii_case(&update.id))
                    {
                        existing.available = update.available;
                    } else {
                        result.packages.push(update);
                    }
                }
            }
        }
    }
    result
}

// Only query a validated package from the bundled catalog. No user-supplied CLI flags.
pub fn check_package(name: &str) -> Result<Option<Package>, String> {
    let catalog = Catalog::bundled()?;
    let app = catalog.applications.iter().find(|a| a.name == name).ok_or("Kayıt bulunamadı")?;
    let source = app.package_source()?;
    let id = app.id.as_deref().ok_or("Paket kimliği yok")?;
    check_id(id, source)
}

pub(crate) fn check_id(id: &str, source: &str) -> Result<Option<Package>, String> {
    let result = run_winget(&["list", "--id", id, "--exact", "--source", source, "--disable-interactivity"])?;
    exact_result(id, result)
}

fn exact_result(id: &str, result: ReadResult) -> Result<Option<Package>, String> {
    // APPINSTALLER_CLI_ERROR_NO_APPLICATIONS_FOUND
    if !result.success && result.code.map(|c| c as u32) == Some(0x8A150014)
        && result.stderr.trim().is_empty() {
        return Ok(None);
    }
    if result.success {
        let (rows, _) = parse_list(&result.stdout);
        if let Some(package) = rows.into_iter().find(|p| p.id.eq_ignore_ascii_case(id)) {
            return Ok(Some(package));
        }
    }
    Err("WinGet kurulum durumunu doğrulayamadı.".into())
}

pub fn package_details(name: &str) -> Result<ReadResult, String> {
    let catalog = Catalog::bundled()?;
    let app = catalog
        .applications
        .iter()
        .find(|a| a.name == name)
        .ok_or("Kayıt bulunamadı")?;
    let source = app.package_source()?;
    let id = app.id.as_deref().ok_or("Paket kimliği yok")?;
    run_winget(&[
        "show",
        "--id",
        id,
        "--exact",
        "--source",
        source,
        "--disable-interactivity",
    ])
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SystemShortcut {
    Defender,
    Uac,
    Cache,
    #[serde(rename = "winget", alias = "win_get")]
    WinGet,
}

pub fn shortcut_target(target: SystemShortcut) -> Result<PathBuf, String> {
    match target {
        SystemShortcut::Cache => {
            let path = crate::download_directory();
            if path.is_dir() {
                Ok(path)
            } else {
                Err("Henüz yerel paket önbelleği oluşturulmadı.".into())
            }
        }
        SystemShortcut::Uac => {
            let path = system_exe("UserAccountControlSettings.exe")?;
            if path.is_file() {
                Ok(path)
            } else {
                Err("UAC ayarları bulunamadı.".into())
            }
        }
        _ => Err("Bu kısayol bir dosya değil.".into()),
    }
}

fn system_exe(name: &str) -> Result<PathBuf, String> {
    let win = std::env::var_os("SystemRoot").ok_or("Windows dizini bulunamadı")?;
    Ok(PathBuf::from(win).join("System32").join(name))
}

#[cfg(windows)]
fn reg_query(key: &str, value: Option<&str>) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let mut cmd = std::process::Command::new(system_exe("reg.exe").ok()?);
    cmd.args(["query", key]).creation_flags(0x08000000);
    if let Some(value) = value {
        cmd.args(["/v", value]);
    }
    let out = cmd.output().ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}
fn reboot_status() -> (Option<bool>, Vec<String>) {
    #[cfg(windows)]
    {
        let mut reasons = Vec::new();
        for (key, reason) in [
            (r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending", "Windows bileşen hizmeti (CBS): RebootPending kaydı var."),
            (r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired", "Windows Update: RebootRequired kaydı var."),
        ] {
            if reg_query(key, None).is_some() {
                reasons.push(reason.to_owned());
            }
        }
        let confirmed = !reasons.is_empty();
        // Absence and inaccessible keys are indistinguishable with reg.exe.
        (confirmed.then_some(true), reasons)
    }
    #[cfg(not(windows))]
    {
        (None, Vec::new())
    }
}
fn uac_enabled() -> Option<bool> {
    #[cfg(windows)]
    {
        let out = reg_query(
            r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System",
            Some("EnableLUA"),
        )?;
        match out.split_whitespace().last()? {
            "0x1" => Some(true),
            "0x0" => Some(false),
            _ => None,
        }
    }
    #[cfg(not(windows))]
    {
        None
    }
}

pub fn launch_target(name: &str) -> Result<PathBuf, String> {
    let catalog = Catalog::bundled()?;
    let app = catalog
        .applications
        .iter()
        .find(|a| a.name == name)
        .ok_or("Kayıt bulunamadı")?;
    app.package_source()?;
    #[cfg(not(windows))]
    {
        Err("Uygulama açma yalnızca Windows üzerinde kullanılabilir.".into())
    }
    #[cfg(windows)]
    {
        fn visit(dir: &std::path::Path, names: &[String], depth: u8) -> Option<PathBuf> {
            if depth == 0 {
                return None;
            }
            for entry in std::fs::read_dir(dir).ok()?.flatten() {
                let ty = match entry.file_type() {
                    Ok(ty) => ty,
                    Err(_) => continue,
                };
                if ty.is_symlink() {
                    continue;
                }
                let path = entry.path();
                if ty.is_dir() {
                    if let Some(p) = visit(&path, names, depth - 1) {
                        return Some(p);
                    }
                } else if ty.is_file()
                    && path
                        .extension()
                        .and_then(|s| s.to_str())
                        .is_some_and(|s| s.eq_ignore_ascii_case("lnk"))
                    && path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .is_some_and(|s| names.iter().any(|n| n.eq_ignore_ascii_case(s)))
                {
                    return Some(path);
                }
            }
            None
        }
        let mut names = vec![app.name.clone()];
        match app.name.as_str() {
            "Mozilla Firefox" => names.push("Firefox".into()),
            "Zen Browser" => names.push("Zen".into()),
            "Google Chrome" => names.push("Chrome".into()),
            "Telegram" => names.push("Telegram Desktop".into()),
            _ => {}
        }
        for root in ["APPDATA", "ProgramData"] {
            if let Some(base) = std::env::var_os(root) {
                let programs = PathBuf::from(base)
                    .join("Microsoft")
                    .join("Windows")
                    .join("Start Menu")
                    .join("Programs");
                if let Some(path) = visit(&programs, &names, 6) {
                    return Ok(path);
                }
            }
        }
        Err("Başlat menüsünde bu uygulamanın kısayolu bulunamadı.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn winget_shortcut_matches_frontend() {
        for target in [r#""winget""#, r#""win_get""#] {
            assert!(matches!(serde_json::from_str::<SystemShortcut>(target), Ok(SystemShortcut::WinGet)));
        }
        assert!(serde_json::from_str::<SystemShortcut>(r#""arbitrary""#).is_err());
    }

    #[test]
    fn exact_lookup_does_not_treat_errors_as_absence() {
        let response = |code: u32| ReadResult {
            success: code == 0, code: Some(code as i32), stdout: String::new(), stderr: String::new()
        };
        assert_eq!(exact_result("Example.App", response(0x8A150014)).unwrap(), None);
        assert!(exact_result("Example.App", response(1)).is_err());
        assert!(exact_result("Example.App", response(0)).is_err());
    }
    fn row(name: &str, id: &str, version: &str, available: &str, source: &str) -> String {
        format!("{name:24}{id:32}{version:17}{available:17}{source}")
    }
    #[test]
    fn parses_english_and_turkish_columns() {
        for header in [
            row("Name", "Id", "Version", "Available", "Source"),
            row("Ad", "Kimlik", "Sürüm", "Kullanılabilir", "Kaynak"),
        ] {
            let text = [
                header,
                "-".repeat(100),
                row("Google Chrome", "Google.Chrome", "159.0", "", "winget"),
                row("Brave", "Brave.Brave", "1.0", "1.1", "winget"),
                row("WhatsApp", "9NKSQGP7F2NH", "2.0", "", "msstore"),
            ]
            .join("\n");
            let (list, complete) = parse_list(&text);
            assert!(complete);
            assert_eq!(list.len(), 3);
            assert_eq!(
                list.iter()
                    .find(|p| p.id == "Brave.Brave")
                    .unwrap()
                    .available
                    .as_deref(),
                Some("1.1")
            );
            assert_eq!(
                list.iter()
                    .find(|p| p.id == "Google.Chrome")
                    .unwrap()
                    .available,
                None
            );
        }
    }
    #[test]
    fn parses_windows_crlf_and_ansi_progress() {
        let text = [
            "\x1b[2K\r-".into(),
            row("Name", "Id", "Version", "Available", "Source"),
            "-".repeat(100),
            row("Google Chrome", "Google.Chrome", "159.0", "", "winget"),
        ]
        .join("\r\n");
        let (rows, complete) = parse_list(&text);
        assert!(complete);
        assert_eq!(rows[0].id, "Google.Chrome");
    }
    #[test]
    fn fails_closed_for_truncation_and_unrecognized_output() {
        let text = [
            row("Name", "Id", "Version", "Available", "Source"),
            "-".repeat(100),
            row("Example", "Example…", "1", "", "winget"),
        ]
        .join("\n");
        assert!(!parse_list(&text).1);
        assert!(!parse_list("Source agreement required").1);
    }
    #[test]
    fn never_matches_substrings_or_names_as_ids() {
        let text = [
            row("Name", "Id", "Version", "Available", "Source"),
            "-".repeat(100),
            row("Google.Chrome", "Other.Google.Chrome", "1", "", "winget"),
        ]
        .join("\n");
        let (rows, complete) = parse_list(&text);
        assert!(complete);
        assert_eq!(rows[0].id, "Other.Google.Chrome");
    }
}
