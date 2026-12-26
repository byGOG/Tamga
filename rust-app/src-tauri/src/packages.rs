use std::sync::atomic::{AtomicU8, Ordering::SeqCst};
use tamga_core::{execution::{execute, Outcome}, Operation, Plan};

const IDLE: u8 = 0;
const ACTIVE: u8 = 1;
const STOP: u8 = 2;
static STATE: AtomicU8 = AtomicU8::new(IDLE);

struct QueueGuard;
impl Drop for QueueGuard {
    fn drop(&mut self) { STATE.store(IDLE, SeqCst); }
}

#[tauri::command]
pub fn stop_packages() {
    let _ = STATE.compare_exchange(ACTIVE, STOP, SeqCst, SeqCst);
}

#[cfg(windows)]
fn confirm(window: &tauri::WebviewWindow, plans: &[Plan], op: Operation) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(owner: isize, text: *const u16, caption: *const u16, flags: u32) -> i32;
    }
    let Ok(handle) = window.hwnd() else { return false };
    let action = match op {
        Operation::Install => "Kurulum",
        Operation::Upgrade => "Güncelleme",
        Operation::Uninstall => "Kaldırma",
        Operation::Download => "Önbelleğe indir · Kurulum yapılmayacak",
    };
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
    let title = wide("Tamga · WinGet onayı");
    for (page, chunk) in plans.chunks(10).enumerate() {
        let mut message = format!("{action} · {} paket · Sayfa {}/{}\n\n", plans.len(), page + 1, plans.len().div_ceil(10));
        for p in chunk {
            message.push_str(&format!("{}  [{} · {}]\n", p.name, p.id, p.source));
        }
        message.push_str("\nBu işlem bilgisayarınızda değişiklik yapacak.");
        if op == Operation::Uninstall {
            message.push_str(" Uygulama verileri silinebilir.");
        }
        message.push_str("\nTüm sayfalar onaylandığında işlem başlayacak. Onaylıyor musunuz?");
        let text = wide(&message);
        // Both UTF-16 buffers live through the synchronous call. Yes/No, warning, default No.
        if unsafe { MessageBoxW(handle.0 as isize, text.as_ptr(), title.as_ptr(), 0x124) } != 6 {
            return false;
        }
    }
    true
}

#[cfg(not(windows))]
fn confirm(_: &tauri::WebviewWindow, _: &[Plan], _: Operation) -> bool { false }

#[tauri::command]
pub async fn execute_packages(
    window: tauri::WebviewWindow,
    names: Vec<String>,
    operation: Operation,
    progress: tauri::ipc::Channel<usize>,
    output: tauri::ipc::Channel<String>,
) -> Result<Vec<Outcome>, String> {
    STATE.compare_exchange(IDLE, ACTIVE, SeqCst, SeqCst)
        .map_err(|_| "Başka bir paket işlemi devam ediyor.".to_string())?;
    let guard = QueueGuard;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        execute(&names, operation, |plans| confirm(&window, plans, operation),
            |index| STATE.load(SeqCst) == ACTIVE && progress.send(index).is_ok(),
            |chunk| { let _ = output.send(chunk); })
    }).await.map_err(|e| e.to_string())?
}
