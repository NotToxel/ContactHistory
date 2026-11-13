mod core;
use core::{
    backup, capture, export, google, media, photo_export, scheduler,
    storage::{Account, Store},
};

fn store() -> Result<Store, String> {
    Store::new(core::storage::default_root().map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}
fn error<T>(result: anyhow::Result<T>) -> Result<T, String> {
    result.map_err(|e| format!("{e:#}"))
}

#[tauri::command]
fn list_accounts() -> Result<Vec<Account>, String> {
    error(store()?.accounts())
}
#[tauri::command]
async fn search_archive(request_id: String, query: core::archive_search::Query, offset: usize) -> Result<core::archive_search::Page, String> {
    let flag=error(core::archive_search::begin(&request_id))?;
    tauri::async_runtime::spawn_blocking(move || {
        let result=store().and_then(|s|error(core::archive_search::search(&s,&query,offset,flag.clone())));
        core::archive_search::finish(&request_id);
        if flag.load(std::sync::atomic::Ordering::Relaxed){Err("Search cancelled".into())}else{result}
    }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
fn cancel_archive_search(request_id: String) { core::archive_search::cancel(&request_id); }

#[tauri::command]
async fn map_snapshots(account_id: String) -> Result<Vec<capture::Capture>, String> {
    tauri::async_runtime::spawn_blocking(move || { let s=store()?;let a=error(s.account(&account_id))?;error(core::contact_map::snapshots(&s,&a)) }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn map_snapshot(account_id: String, sequence: i64) -> Result<Vec<core::contact_map::AddressRow>, String> {
    tauri::async_runtime::spawn_blocking(move || { let s=store()?;let a=error(s.account(&account_id))?;error(core::contact_map::snapshot(&s,&a,sequence)) }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn map_address_history(account_id: String, resource_name: String) -> Result<Vec<core::contact_map::AddressObservation>, String> {
    tauri::async_runtime::spawn_blocking(move || { let s=store()?;let a=error(s.account(&account_id))?;error(core::contact_map::history(&s,&a,&resource_name)) }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn map_save_location(account_id: String, address: String, location: Option<core::contact_map::Location>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || { let s=store()?;let a=error(s.account(&account_id))?;error(core::contact_map::save_location(&s,&a,&address,location)) }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn map_regeneration_addresses(account_id: String) -> Result<Vec<core::contact_map::AddressRow>, String> {
    tauri::async_runtime::spawn_blocking(move || { let s=store()?;let a=error(s.account(&account_id))?;error(core::contact_map::regeneration_addresses(&s,&a)) }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn map_lookup_address(account_id: String, address: String, endpoint: String, refresh: Option<bool>) -> Result<Vec<core::contact_map::LookupCandidate>, String> {
    tauri::async_runtime::spawn_blocking(move || { let s=store()?;let a=error(s.account(&account_id))?;error(core::contact_map::lookup(&s,&a,&address,&endpoint,refresh.unwrap_or(false))) }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn contact_photo_history(account_id: String, resource_name: String) -> Result<Vec<core::photo_history::PhotoHistoryEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || { let s=store()?;let a=error(s.account(&account_id))?;error(core::photo_history::for_contact(&s,&a,&resource_name)) }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn connect_google(client_id: String, client_secret: String) -> Result<Account, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Account, String> {
        let store = store()?;
        error(google::connect(
            &store,
            google::ClientConfig {
                client_id,
                client_secret,
            },
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn reconnect_google(account_id: String) -> Result<Account, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Account, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(google::reconnect(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn capture_now(
    app: tauri::AppHandle,
    account_id: String,
) -> Result<capture::CaptureOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<capture::CaptureOutcome, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        let app_handle = app.clone();
        let emit = move |p: &google::CaptureProgress| {
            use tauri::Emitter;
            let _ = app_handle.emit("capture-progress", p);
        };
        error(capture::capture_with_progress(
            &store,
            &account,
            "manual",
            |cancel| google::observe_with_progress(&store, &account, cancel, &emit),
            &emit,
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn import_csv(
    account_id: String,
    path: String,
) -> Result<capture::CaptureOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<capture::CaptureOutcome, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        let scan = error(core::import::parse_csv(std::path::Path::new(&path)))?;
        error(capture::publish(&store, &account, scan, "import"))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn cancel_capture(account_id: String) -> Result<bool, String> {
    Ok(capture::cancel(&account_id))
}
#[tauri::command]
async fn list_captures(account_id: String) -> Result<Vec<capture::Capture>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::Capture>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::captures(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn delete_snapshot(account_id: String, sequence: i64) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(core::archive_management::delete_snapshot(&store, &account, sequence))
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn reset_database() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = store()?;
        error(core::archive_management::reset_database(&store))
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn capture_at_time(account_id: String, time: String) -> Result<Option<capture::Capture>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Option<capture::Capture>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::capture_at(&store, &account, &time))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn list_changes(
    account_id: String,
    sequence: i64,
    offset: i64,
) -> Result<Vec<capture::ChangeRow>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::ChangeRow>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::changes(&store, &account, sequence, offset))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn list_all_changes(
    account_id: String,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<capture::ChangelogEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::ChangelogEntry>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::all_changes(&store, &account, limit, offset))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn list_groups(account_id: String, sequence: i64) -> Result<Vec<capture::GroupRow>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::GroupRow>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::groups(&store, &account, sequence))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn list_contacts(
    account_id: String,
    sequence: i64,
    search: String,
    group: Option<String>,
    offset: i64,
) -> Result<Vec<capture::ContactRow>, String> {
    if search.len() > 200 {
        return Err("search is too long".into());
    }
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::ContactRow>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::contacts(
            &store,
            &account,
            sequence,
            &search,
            group.as_deref(),
            offset,
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_avatars(
    account_id: String,
    sequence: i64,
) -> Result<std::collections::HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<std::collections::HashMap<String, String>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(media::avatars_for_capture(&store, &account, sequence))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn contact_history(account_id: String, resource_name: String) -> Result<Vec<capture::ContactHistoryEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::ContactHistoryEntry>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::contact_history(&store, &account, &resource_name))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn contact_at_snapshot(account_id: String, sequence: i64, resource_name: String) -> Result<Option<capture::ContactRow>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Option<capture::ContactRow>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::contact_at_snapshot(&store, &account, sequence, &resource_name))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn contact_snapshots(account_id: String, resource_name: String) -> Result<Vec<capture::ContactSnapshotEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::ContactSnapshotEntry>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::contact_snapshots(&store, &account, &resource_name))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn account_profile(account_id: String) -> Result<google::AccountProfile, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<google::AccountProfile, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(google::profile(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn account_health(account_id: String) -> Result<core::health::Health, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<core::health::Health, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(core::health::account_health(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn disconnect_account(account_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(google::disconnect(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn contact_media(
    account_id: String,
    sequence: i64,
    resource_name: String,
) -> Result<Vec<media::MediaView>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<media::MediaView>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(media::for_contact(
            &store,
            &account,
            sequence,
            &resource_name,
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn due_status(account_id: String) -> Result<scheduler::DueStatus, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<scheduler::DueStatus, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(scheduler::status(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn capture_if_due(account_id: String) -> Result<Option<capture::Capture>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Option<capture::Capture>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(scheduler::capture_due(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn retry_media(account_id: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<usize, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(media::retry_jobs(&store, &account))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn schedule_state() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let store = store()?;
        Ok(scheduler::load_config(&store).enabled)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn get_schedule_config() -> Result<scheduler::ScheduleConfig, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let store = store()?;
        Ok(scheduler::load_config(&store))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn save_schedule_config(config: scheduler::ScheduleConfig) -> Result<(), String> {
    let store = store()?;
    error(scheduler::apply_schedule(&store, &config))
}
#[tauri::command]
fn enable_schedule() -> Result<(), String> {
    let store = store()?;
    let mut config = scheduler::load_config(&store);
    config.enabled = true;
    error(scheduler::apply_schedule(&store, &config))
}
#[tauri::command]
fn disable_schedule() -> Result<(), String> {
    let store = store()?;
    let mut config = scheduler::load_config(&store);
    config.enabled = false;
    error(scheduler::apply_schedule(&store, &config))
}
#[tauri::command]
async fn export_capture(
    account_id: String,
    sequence: i64,
    format: String,
    destination: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(export::write_export(
            &store,
            &account,
            sequence,
            &format,
            std::path::Path::new(&destination),
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn save_contact_export(destination: String, content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::write(&destination, content)
            .map_err(|e| format!("Could not save export to {destination}: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn export_photos(
    app: tauri::AppHandle,
    account_id: String,
    sequence: i64,
    destination: String,
    format: String,
    include_default: bool,
    resource_names: Option<Vec<String>>,
    size: Option<u32>,
    image_format: Option<String>,
) -> Result<photo_export::PhotoExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<photo_export::PhotoExportResult, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        let app_handle = app.clone();
        let emit = move |done: usize, total: usize, name: &str| {
            use tauri::Emitter;
            let _ = app_handle.emit(
                "photo-export-progress",
                photo_export::PhotoExportProgress {
                    current: done,
                    total,
                    name: name.to_string(),
                },
            );
        };
        error(photo_export::export_contact_photos(
            &store,
            &account,
            sequence,
            std::path::Path::new(&destination),
            &format,
            include_default,
            resource_names.as_deref(),
            size,
            image_format.as_deref().unwrap_or("original"),
            emit,
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn export_single_photo(
    account_id: String,
    sequence: i64,
    photo_url: String,
    destination: String,
    size: Option<u32>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(photo_export::export_single_photo(
            &store, &account, sequence, &photo_url, std::path::Path::new(&destination), size,
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn single_photo_quality(
    account_id: String,
    sequence: i64,
    photo_url: String,
) -> Result<photo_export::PhotoQualityInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(photo_export::single_photo_quality(&store, &account, sequence, &photo_url))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn backup_account(
    account_id: String,
    destination: String,
    on_progress: tauri::ipc::Channel<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(backup::create_with_progress(
            &store,
            &account,
            std::path::Path::new(&destination),
            |message| {
                let _ = on_progress.send(message.to_owned());
            },
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn open_backup_dir(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = std::path::Path::new(&path).canonicalize().map_err(|e| e.to_string())?;
        if !path.is_dir() {
            return Err("The backup folder is no longer available.".to_owned());
        }
        open::that(path).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn restore_archive(source: String) -> Result<Account, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Account, String> {
        let store = store()?;
        error(backup::restore(&store, std::path::Path::new(&source)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn compare_snapshots(
    account_id: String,
    base_sequence: i64,
    target_sequence: i64,
) -> Result<Vec<capture::ChangeRow>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<capture::ChangeRow>, String> {
        let store = store()?;
        let account = error(store.account(&account_id))?;
        error(capture::compare_snapshots(
            &store,
            &account,
            base_sequence,
            target_sequence,
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    open::that(&url).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_storage_dir(account_id: Option<String>) -> Result<(), String> {
    let root = core::storage::default_root().map_err(|e| e.to_string())?;
    let path = if let Some(ref id) = account_id {
        if !id.trim().is_empty() {
            if let Ok(store) = store() {
                if let Ok(account) = store.account(id) {
                    store.account_dir(&account.id).unwrap_or_else(|_| root.clone())
                } else {
                    root.clone()
                }
            } else {
                root.clone()
            }
        } else {
            root
        }
    } else {
        root
    };
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    open::that(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_storage_path(account_id: Option<String>) -> Result<String, String> {
    let root = core::storage::default_root().map_err(|e| e.to_string())?;
    let path = if let Some(ref id) = account_id {
        if !id.trim().is_empty() {
            if let Ok(store) = store() {
                if let Ok(account) = store.account(id) {
                    store.account_dir(&account.id).unwrap_or_else(|_| root.clone())
                } else {
                    root.clone()
                }
            } else {
                root.clone()
            }
        } else {
            root
        }
    } else {
        root
    };
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn win_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_toggle_maximize(window: tauri::Window) -> Result<bool, String> {
    let is_max = window.is_maximized().map_err(|e| e.to_string())?;
    if is_max {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn win_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_is_maximized(window: tauri::Window) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            use tauri::Manager;
            for window in app.webview_windows().values() {
                let _ = window.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize {
                    width: 1050.0,
                    height: 600.0,
                })));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            map_snapshots,
            map_snapshot,
            map_address_history,
            map_save_location,
            map_lookup_address,
            map_regeneration_addresses,
            contact_photo_history,
            list_accounts,
            search_archive,
            cancel_archive_search,
            connect_google,
            reconnect_google,
            capture_now,
            cancel_capture,
            list_captures,
            delete_snapshot,
            reset_database,
            capture_at_time,
            list_changes,
            list_all_changes,
            compare_snapshots,
            list_groups,
            list_contacts,
            list_avatars,
            contact_history,
            contact_at_snapshot,
            contact_snapshots,
            account_profile,
            account_health,
            disconnect_account,
            contact_media,
            due_status,
            capture_if_due,
            retry_media,
            schedule_state,
            get_schedule_config,
            save_schedule_config,
            enable_schedule,
            disable_schedule,
            export_capture,
            save_contact_export,
            export_photos,
            export_single_photo,
            single_photo_quality,
            import_csv,
            backup_account,
            open_backup_dir,
            restore_archive,
            open_external_url,
            open_storage_dir,
            get_storage_path,
            win_minimize,
            win_toggle_maximize,
            win_close,
            win_is_maximized
        ])
        .run(tauri::generate_context!())
        .expect("error while running Contact History");
}

pub fn import_fixture(path: &std::path::Path, subject: &str, email: &str) -> anyhow::Result<()> {
    let store = Store::new(core::storage::default_root()?)?;
    let account = store.add_account(subject, email)?;
    let scan: capture::Scan = serde_json::from_slice(&std::fs::read(path)?)?;
    capture::publish(&store, &account, scan, "fixture")?;
    Ok(())
}

pub fn capture_due_headless() -> anyhow::Result<()> {
    let store = Store::new(core::storage::default_root()?)?;
    let mut failures = Vec::new();
    for account in store.accounts()? {
        let _ = media::retry_jobs(&store, &account);
        if let Err(error) = scheduler::capture_due(&store, &account) {
            failures.push(format!("{}: {error:#}", account.id));
        }
    }
    if failures.is_empty() {
        Ok(())
    } else {
        anyhow::bail!(failures.join("; "))
    }
}

pub fn backup_headless(id: &str, destination: &std::path::Path) -> anyhow::Result<()> {
    let store = Store::new(core::storage::default_root()?)?;
    let account = store.account(id)?;
    backup::create(&store, &account, destination)
}

pub fn restore_headless(source: &std::path::Path) -> anyhow::Result<()> {
    let store = Store::new(core::storage::default_root()?)?;
    backup::restore(&store, source)?;
    Ok(())
}

pub fn export_headless(
    id: &str,
    sequence: i64,
    format: &str,
    destination: &std::path::Path,
) -> anyhow::Result<()> {
    let store = Store::new(core::storage::default_root()?)?;
    let account = store.account(id)?;
    export::write_export(&store, &account, sequence, format, destination)
}
