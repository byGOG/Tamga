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

// The CLI may launch an independent installer. Never kill it on a read-query timeout.
#[cfg(windows)]
fn run(plan: &Plan) -> Result<ReadResult, String> {
    use std::os::windows::process::CommandExt;
    let output = std::process::Command::new(crate::winget_path()?)
        .args(&plan.args)
        .creation_flags(0x08000000)
        .output()
        .map_err(|e| format!("WinGet başlatılamadı: {e}"))?;
    Ok(ReadResult {
        success: output.status.success(),
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

#[cfg(not(windows))]
fn run(_: &Plan) -> Result<ReadResult, String> {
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
    let before = match check() {
        Ok(p) => p,
        Err(e) => return result(false, format!("İşlem başlatılmadı. {e}"), None),
    };
    match (operation, &before) {
        (Operation::Install, Some(_)) => return result(true, "Zaten kurulu, atlandı.".into(), None),
        (Operation::Uninstall, None) => return result(true, "Kurulu bulunamadı, atlandı.".into(), None),
        (Operation::Upgrade, Some(p)) if known(&p.installed) => {}
        (Operation::Upgrade, _) => return result(false, "Kurulu sürüm doğrulanamadı.".into(), None),
        (Operation::Download, _) => return result(false, "İndirme kapalı.".into(), None),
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
) -> Result<Vec<Outcome>, String> {
    queue(names, operation, confirm, progress, inventory::check_id, run)
}

fn queue(
    names: &[String],
    operation: Operation,
    confirm: impl FnOnce(&[Plan]) -> bool,
    mut progress: impl FnMut(usize) -> bool,
    mut lookup: impl FnMut(&str, &str) -> Result<Option<inventory::Package>, String>,
    mut runner: impl FnMut(&Plan) -> Result<ReadResult, String>,
) -> Result<Vec<Outcome>, String> {
    if operation == Operation::Download {
        return Err("İndirme yalnızca önizlenebilir.".into());
    }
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
        for (name, op, rejected) in [("7-Zip", Download, true), ("--all", Install, true),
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
