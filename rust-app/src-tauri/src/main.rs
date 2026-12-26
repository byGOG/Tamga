#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod packages;
use tamga_core::inventory::{self, Inventory, SystemShortcut};
use tamga_core::{Catalog, Operation, Plan, ReadOperation, ReadResult};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
fn catalog() -> Result<Catalog, String> {
    Catalog::bundled()
}

#[tauri::command]
fn plan_packages(names: Vec<String>, operation: Operation) -> Result<Vec<Plan>, String> {
    Catalog::bundled()?.plan(&names, operation, &tamga_core::download_directory())
}

#[tauri::command]
async fn read_winget(operation: ReadOperation) -> Result<ReadResult, String> {
    tauri::async_runtime::spawn_blocking(move || tamga_core::read_winget(operation))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_website(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let catalog = Catalog::bundled()?;
    let url = catalog.website(&name)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn scan_system() -> Result<Inventory, String> {
    tauri::async_runtime::spawn_blocking(inventory::scan)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn check_package(name: String) -> Result<Option<inventory::Package>, String> {
    tauri::async_runtime::spawn_blocking(move || inventory::check_package(&name))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn package_details(name: String) -> Result<ReadResult, String> {
    tauri::async_runtime::spawn_blocking(move || inventory::package_details(&name))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn launch_application(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let path = inventory::launch_target(&name)?;
    app.opener()
        .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_system_tool(app: tauri::AppHandle, target: SystemShortcut) -> Result<(), String> {
    match target {
        SystemShortcut::Defender => app.opener().open_url("windowsdefender:", None::<&str>),
        SystemShortcut::WinGet => app.opener().open_url(
            "https://learn.microsoft.com/windows/package-manager/winget/",
            None::<&str>,
        ),
        target => {
            let path = inventory::shortcut_target(target)?;
            app.opener()
                .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        }
    }
    .map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            catalog,
            plan_packages,
            packages::execute_packages,
            packages::stop_packages,
            read_winget,
            open_website,
            scan_system,
            check_package,
            package_details,
            launch_application,
            open_system_tool
        ])
        .run(tauri::generate_context!())
        .expect("Tamga başlatılamadı");
}
