use crate::{inventory, Catalog, Operation, Plan, ReadResult};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Outcome {
    pub name: String,
    pub verified: bool,
    pub message: String,
    pub code: Option<i32>,
}

fn known(version: &str) -> bool {
    !matches!(version.trim().to_lowercase().as_str(),
        "" | "unknown" | "<unknown>" | "bilinmiyor" | "belirsiz" | "n/a" | "-" | "—")
}

// Drain both pipes while the process runs. Preserve split UTF-8 characters and
// keep only the tail for error diagnostics. The UI maintains its own scrollback.
#[cfg(any(windows, test))]
fn drain(mut stream: impl std::io::Read, emit: impl Fn(&str)) -> std::io::Result<String> {
    let mut buffer = [0u8; 4096];
    let mut pending = 0;
    let mut tail = String::new();
    loop {
        let count = stream.read(&mut buffer[pending..])?;
        let end = pending + count;
        let mut split = end;
        if count > 0 {
            // Preserve an incomplete final character even after invalid bytes.
            for start in (end.saturating_sub(3)..end).rev() {
                if buffer[start] < 128 { break; }
                if buffer[start] >= 192 {
                    if let Err(err) = std::str::from_utf8(&buffer[start..end]) {
                        if err.error_len().is_none() { split = start; }
                    }
                    break;
                }
            }
        }
        if split > 0 {
            let text = String::from_utf8_lossy(&buffer[..split]);
            emit(&text);
            tail.push_str(&text);
            if tail.len() > 16384 {
                let mut cut = tail.len() - 8192;
                while !tail.is_char_boundary(cut) { cut += 1; }
                tail.drain(..cut);
            }
        }
        if count == 0 { break; }
        buffer.copy_within(split..end, 0);
        pending = end - split;
    }
    Ok(tail)
}

#[cfg(windows)]
fn run(plan: &Plan, emit: &(impl Fn(String) + Sync)) -> Result<ReadResult, String> {
    use std::{os::windows::process::CommandExt, process::Stdio, thread};
    let cache = crate::download_directory().join(&plan.id);
    let download = plan.args[0] == "download";
    if download {
        if !cache.is_absolute() { return Err("Önbellek yolu geçersiz.".into()); }
        std::fs::create_dir_all(&cache).map_err(|e| format!("Önbellek oluşturulamadı: {e}"))?;
    }
    let args = plan.args.iter().map(|a| if a.contains(' ') { format!(r#""{a}""#) } else { a.clone() })
        .collect::<Vec<_>>().join(" ");
    emit(format!("\n> winget {args}\n"));
    let mut child = std::process::Command::new(crate::winget_path()?)
        .args(&plan.args).creation_flags(0x08000000)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("WinGet başlatılamadı: {e}"))?;
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let (status, stdout, stderr) = thread::scope(|scope| {
        let a = scope.spawn(move || drain(out, |s| emit(s.to_owned())));
        let b = scope.spawn(move || drain(err, |s| emit(s.to_owned())));
        (child.wait(), a.join(), b.join())
    });
    let status = status.map_err(|e| e.to_string())?;
    let stdout = stdout.map_err(|_| "Çıktı okunamadı")?.map_err(|e| e.to_string())?;
    let stderr = stderr.map_err(|_| "Hata çıktısı okunamadı")?.map_err(|e| e.to_string())?;
    emit(format!("\nÇıkış kodu: {}\n", status.code().map(|c| c.to_string()).unwrap_or_default()));
    if download && status.success() && !has_payload(&cache) {
        return Err("WinGet tamamlandı ancak indirilen dosya bulunamadı.".into());
    }
    Ok(ReadResult { success: status.success(), code: status.code(), stdout, stderr })
}

#[cfg(any(windows, test))]
fn has_payload(dir: &std::path::Path) -> bool {
    dir.read_dir().is_ok_and(|mut entries| entries.any(|entry| {
        let Ok(entry) = entry else { return false };
        let path = entry.path();
        entry.file_type().is_ok_and(|kind| kind.is_file())
            && entry.metadata().is_ok_and(|m| m.len() > 0)
            && !matches!(path.extension().and_then(|s| s.to_str()), Some("yaml" | "yml" | "xml" | "tmp"))
    }))
}

#[cfg(not(windows))]
fn run(_: &Plan, _: &(impl Fn(String) + Sync)) -> Result<ReadResult, String> {
    Err("Yalnızca Windows üzerinde kullanılabilir.".into())
}

fn apply(
    plan: &Plan,
    operation: Operation,
    lookup: &mut impl FnMut(&str, &str) -> Result<Option<inventory::Package>, String>,
    runner: &mut impl FnMut(&Plan) -> Result<ReadResult, String>,
) -> Outcome {
    let result = |verified, message: String, code| Outcome {
        name: plan.name.clone(), verified, message, code,
    };
    // Only plans produced by Catalog::plan reach this private function.
    let mut check = || lookup(&plan.id, &plan.source);
    let before = match if operation == Operation::Download { Ok(None) } else { check() } {
        Ok(p) => p,
        Err(e) => return result(false, format!("İşlem başlatılmadı. {e}"), None),
    };
    match (operation, &before) {
        (Operation::Install, Some(_)) => return result(true, "Zaten kurulu, atlandı.".into(), None),
        (Operation::Uninstall, None) => return result(true, "Kurulu bulunamadı, atlandı.".into(), None),
        (Operation::Upgrade, Some(p)) if known(&p.installed) => {}
        (Operation::Upgrade, _) => return result(false, "Kurulu sürüm doğrulanamadı.".into(), None),
        _ => {}
    }
    let output = match runner(plan) {
        Ok(r) => r,
        Err(e) => return result(false, e, None),
    };
    if !output.success {
        let text = if output.stderr.trim().is_empty() { output.stdout } else { output.stderr };
        let tail = text.lines().rev().filter(|s| !s.trim().is_empty()).take(3)
            .collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
        return result(false, format!("WinGet işlemi tamamlayamadı. {}", tail.chars().take(900).collect::<String>()), output.code);
    }
    if operation == Operation::Download {
        return result(true, format!("Önbelleğe indirildi · {}", plan.id), output.code);
    }
    let after = check();
    let message = match (operation, before, after) {
        (Operation::Install, _, Ok(Some(p))) => format!("Kuruldu · {}", p.installed),
        (Operation::Uninstall, _, Ok(None)) => "Kaldırıldı".into(),
        (Operation::Upgrade, Some(old), Ok(Some(p))) if known(&p.installed) && p.installed != old.installed =>
            format!("Güncellendi · {} → {}", old.installed, p.installed),
        _ => return result(false, "WinGet tamamlandı, sonuç doğrulanamadı. Yeniden tarayın.".into(), output.code),
    };
    result(true, message, output.code)
}

pub fn execute(
    names: &[String],
    operation: Operation,
    confirm: impl FnOnce(&[Plan]) -> bool,
    progress: impl FnMut(usize) -> bool,
    emit: impl Fn(String) + Sync,
) -> Result<Vec<Outcome>, String> {
    queue(names, operation, confirm, progress, inventory::check_id, |p| run(p, &emit))
}

fn queue(
    names: &[String],
    operation: Operation,
    confirm: impl FnOnce(&[Plan]) -> bool,
    mut progress: impl FnMut(usize) -> bool,
    mut lookup: impl FnMut(&str, &str) -> Result<Option<inventory::Package>, String>,
    mut runner: impl FnMut(&Plan) -> Result<ReadResult, String>,
) -> Result<Vec<Outcome>, String> {
    let plans = Catalog::bundled()?.plan(names, operation, &crate::download_directory())?;
    if !confirm(&plans) {
        return Ok(Vec::new());
    }
    let mut results = Vec::new();
    for (index, plan) in plans.iter().enumerate() {
        if !progress(index) { break; }
        let outcome = apply(plan, operation, &mut lookup, &mut runner);
        let stop = !outcome.verified;
        results.push(outcome);
        // Do not run a dependent package after its parent fails.
        if stop { break; }
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use Operation::*;

    fn package(version: &str) -> inventory::Package {
        inventory::Package {
            name: "7-Zip".into(), id: "7zip.7zip".into(), installed: version.into(),
            available: None, source: Some("winget".into()),
        }
    }
    fn fake(ok: bool) -> ReadResult {
        ReadResult { success: ok, code: Some(if ok { 0 } else { 1 }),
            stdout: String::new(), stderr: "test".into() }
    }

    #[test]
    fn requires_valid_selection_and_confirmation() {
        for (name, op, rejected) in [("7-Zip", Download, false), ("--all", Install, true),
            ("CTT WinUtil", Install, true), ("7-Zip", Uninstall, false)] {
            let r = queue(&[name.into()], op, |_| false, |_| panic!(),
                |_, _| panic!(), |_| panic!());
            assert_eq!(r.is_err(), rejected);
        }
    }

    #[test]
    fn verifies_all_three_changes() {
        for (op, old, new, verb) in [
            (Install, None, Some("1"), "install"),
            (Upgrade, Some("1"), Some("2"), "upgrade"),
            (Uninstall, Some("1"), None, "uninstall"),
        ] {
            let mut checks = [old, new].into_iter();
            let r = queue(&["7-Zip".into()], op, |_| true, |_| true,
                |id, source| {
                    assert_eq!((id, source), ("7zip.7zip", "winget"));
                    Ok(checks.next().unwrap().map(package))
                },
                |p| {
                    assert_eq!(p.args[0], verb);
                    assert!(!p.args.iter().any(|a| a.starts_with("--accept") || a == "--force"));
                    Ok(fake(true))
                }).unwrap();
            assert!(r[0].verified);
            assert_eq!(r[0].code, Some(0));
        }
    }

    #[test]
    fn refuses_unknown_state_and_stops_on_failure_or_cancel() {
        let names = ["7-Zip".into(), "Google Chrome".into()];
        for value in [Err("timeout".to_string()), Ok(None), Ok(Some(package("Unknown")))] {
            let r = queue(&names, Upgrade, |_| true, |_| true,
                |_, _| value.clone(), |_| panic!()).unwrap();
            assert_eq!(r.len(), 1);
            assert!(!r[0].verified);
        }
        for ok in [true, false] {
            let r = queue(&names, Install, |_| true, |_| true,
                |_, _| Ok(None), |_| Ok(fake(ok))).unwrap();
            assert_eq!(r.len(), 1);
            assert!(!r[0].verified);
        }
        let r = queue(&names, Install, |_| true, |i| i == 0,
            |_, _| Ok(Some(package("1"))), |_| panic!()).unwrap();
        assert_eq!(r.len(), 1);
        assert!(r[0].verified);
    }
}

#[cfg(test)]
mod streaming_tests {
    use super::*;

    #[test]
    fn handles_split_turkish_output_progress_and_long_logs() {
        let text = format!("{}ş\r%90\nBitti", "a".repeat(4095));
        let capture = std::cell::RefCell::new(String::new());
        let tail = drain(text.as_bytes(), |s| capture.borrow_mut().push_str(s)).unwrap();
        assert_eq!(capture.into_inner(), text);
        assert_eq!(tail, text);
        let large = "ö".repeat(50000);
        let tail = drain(large.as_bytes(), |_| {}).unwrap();
        assert!(tail.len() <= 16384 && large.ends_with(&tail));
    }

    #[test]
    fn download_does_not_read_or_change_installed_state() {
        let result = queue(&["7-Zip".into()], Operation::Download, |_| true,
            |_| true, |_, _| panic!("Unexpected list"), |p| {
                assert_eq!(p.args[0], "download");
                assert!(std::path::Path::new(&p.args[7]).ends_with("Tamga/packages/7zip.7zip"));
                Ok(ReadResult { success: true, code: Some(0), stdout: String::new(), stderr: String::new() })
            }).unwrap();
        assert!(result[0].verified);
    }

    #[test]
    fn empty_directory_or_manifest_alone_is_not_a_download() {
        let root = std::env::temp_dir().join(format!("tamga-payload-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        std::fs::write(root.join("manifest.yaml"), "test").unwrap();
        std::fs::write(root.join("installer.bin"), "").unwrap();
        assert!(!has_payload(&root));
        std::fs::write(root.join("installer.bin"), "test").unwrap();
        assert!(has_payload(&root));
        std::fs::remove_dir_all(root).unwrap();
    }
}
