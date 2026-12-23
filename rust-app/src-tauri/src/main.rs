#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            catalog,
            plan_packages,
            read_winget,
            open_website
        ])
        .run(tauri::generate_context!())
        .expect("Tamga başlatılamadı");
}
