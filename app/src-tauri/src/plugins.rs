//! Plugins: `<data>/plugins/<id>/manifest.json` plus a single-file ES module.
//!
//! An enabled plugin runs in the editor's webview with the app's full
//! access, so enabling one is the user's decision alone:
//!
//! - Nothing is ever enabled by default.
//! - Only `enable_plugin` enables, and only after the user says yes in the
//!   `plugin-consent` window. Rust opens that window, plugins never load in
//!   it, and an answer counts only when it comes from a window with that
//!   label, which webview code cannot fake. An editor window cannot reach
//!   into it either: the webview may not create, script or navigate windows.
//!   A plugin can call `enable_plugin`, but the user still has to say yes
//!   in a window it cannot touch.
//! - Consent is stored by Rust in `<data>/plugin-consent.json`, which no
//!   frontend API can write (the webview has no fs or store permission).
//! - Consent names the plugin's id **and** a hash of its manifest and main
//!   file: changed code is a different plugin and is off until confirmed.
//! - `--safe-mode` loads none.
//!
//! Files are served read-only from `rnplugin://localhost/<id>/<path>`, and
//! only for enabled plugins.

use std::{
    collections::BTreeMap,
    fs,
    io::Read,
    path::{Component, Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use specta::Type;
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    http::{Request, Response, StatusCode, header},
};
use tauri_plugin_dialog::DialogExt;
use tauri_specta::Event;
use zip::ZipArchive;

use crate::util::paths;

pub const SCHEME: &str = "rnplugin";
/// File extension for installable plugin zip archives (RedNotes Plus Plugin).
pub const PLUGIN_EXT: &str = "rnpp";
/// The plugin API this build offers; a manifest asking for another is refused.
pub const API_VERSION: u32 = 1;
const CONSENT_FILE: &str = "plugin-consent.json";
/// Label (and route) of the window that asks; see the module docs.
pub const CONSENT_WINDOW: &str = "plugin-consent";

/// The question the consent window is showing, and where its answer goes.
struct Pending {
    info: PluginInfo,
    answer: mpsc::Sender<bool>,
}

static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

fn pending() -> std::sync::MutexGuard<'static, Option<Pending>> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Sends `yes` to the waiting `enable_plugin`, once; later calls do nothing.
fn answer(yes: bool) {
    if let Some(p) = pending().take() {
        let _ = p.answer.send(yes);
    }
}

static SAFE_MODE: AtomicBool = AtomicBool::new(false);

/// Reads `--safe-mode` from the command line; call once at startup.
pub fn init_safe_mode() {
    SAFE_MODE.store(std::env::args().any(|a| a == "--safe-mode"), Ordering::Relaxed);
}

/// File format a plugin can open, declared in `manifest.json` so Rust can add
/// open-dialog filters and route "Open with" / CLI paths before JS runs.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, Type)]
#[serde(rename_all = "camelCase")]
pub struct FileHandler {
    pub label: String,
    pub extensions: Vec<String>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    id: String,
    name: String,
    version: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    author: String,
    api_version: u32,
    #[serde(default = "default_main")]
    main: String,
    #[serde(default)]
    file_handlers: Vec<FileHandler>,
}

fn default_main() -> String {
    "main.js".into()
}

/// One folder in the plugins directory, as Settings → Plugins lists it.
#[derive(Serialize, Deserialize, Debug, Clone, Type)]
pub struct PluginInfo {
    /// The folder name; also the manifest's id when it could be read.
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    /// The module to import, relative to the plugin folder.
    pub main: String,
    pub enabled: bool,
    /// Why the plugin cannot run (unreadable manifest, other API version, ...).
    pub error: Option<String>,
    /// Hash of its manifest and main file (what consent is bound to); a
    /// window reloads a plugin it has loaded when this changes.
    pub fingerprint: Option<String>,
    /// File extensions declared in `manifest.json` (`fileHandlers`).
    pub file_handlers: Vec<FileHandler>,
}

/// The enabled set changed; every window loads or unloads to match.
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct PluginsChanged;

fn plugins_dir(app: &AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|d| d.join("plugins"))
}

fn consent_path(app: &AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|d| d.join(CONSENT_FILE))
}

/// Plugin id → fingerprint of the code the user agreed to.
fn read_consent(app: &AppHandle) -> BTreeMap<String, String> {
    consent_path(app)
        .and_then(|p| fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn write_consent(app: &AppHandle, consent: &BTreeMap<String, String>) -> anyhow::Result<()> {
    let path = consent_path(app).ok_or_else(|| anyhow::anyhow!("no data folder"))?;
    fs::write(path, serde_json::to_vec_pretty(consent)?)?;
    Ok(())
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// `rel` inside `root`, refusing absolute paths and `..`.
fn inside(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    rel.components()
        .all(|c| matches!(c, Component::Normal(_)))
        .then(|| root.join(rel))
}

/// Hash of the manifest and the main module, the code consent applies to.
fn fingerprint(dir: &Path, main: &str) -> Option<String> {
    let mut hash = Sha256::new();
    hash.update(fs::read(dir.join("manifest.json")).ok()?);
    hash.update([0]);
    hash.update(fs::read(inside(dir, main)?).ok()?);
    Some(format!("{:x}", hash.finalize()))
}

/// A plugin folder read from disk, with its fingerprint when it is runnable.
struct Found {
    info: PluginInfo,
    fingerprint: Option<String>,
}

fn read_plugin(dir: &Path, consent: &BTreeMap<String, String>) -> Found {
    let id = dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut info = PluginInfo {
        id: id.clone(),
        name: id.clone(),
        version: String::new(),
        description: String::new(),
        author: String::new(),
        main: default_main(),
        enabled: false,
        error: None,
        fingerprint: None,
        file_handlers: Vec::new(),
    };
    let manifest = fs::read(dir.join("manifest.json"))
        .map_err(|e| format!("manifest.json could not be read: {e}"))
        .and_then(|b| {
            serde_json::from_slice::<Manifest>(&b).map_err(|e| format!("manifest.json is not valid: {e}"))
        });
    let m = match manifest {
        Ok(m) => m,
        Err(e) => {
            info.error = Some(e);
            return Found { info, fingerprint: None };
        }
    };
    info.name = m.name;
    info.version = m.version;
    info.description = m.description;
    info.author = m.author;
    info.main = m.main;
    info.file_handlers = m
        .file_handlers
        .into_iter()
        .map(|h| FileHandler {
            label: h.label,
            extensions: h
                .extensions
                .into_iter()
                .map(|e| e.trim_start_matches('.').to_ascii_lowercase())
                .filter(|e| !e.is_empty())
                .collect(),
        })
        .filter(|h| !h.extensions.is_empty())
        .collect();
    info.error = if !valid_id(&id) {
        Some("The folder name must be lowercase letters, digits and dashes.".into())
    } else if m.id != id {
        Some(format!("The manifest's id \"{}\" does not match its folder \"{id}\".", m.id))
    } else if m.api_version != API_VERSION {
        Some(format!(
            "Made for plugin API {}, but this version of RedNotes Plus offers {API_VERSION}.",
            m.api_version
        ))
    } else if inside(dir, &info.main).is_none_or(|p| !p.is_file()) {
        Some(format!("Its main file \"{}\" is missing.", info.main))
    } else {
        None
    };
    let fingerprint = info.error.is_none().then(|| fingerprint(dir, &info.main)).flatten();
    info.enabled = fingerprint.is_some() && consent.get(&id) == fingerprint.as_ref();
    info.fingerprint.clone_from(&fingerprint);
    Found { info, fingerprint }
}

fn scan(app: &AppHandle) -> Vec<Found> {
    let Some(root) = plugins_dir(app) else { return Vec::new() };
    let _ = fs::create_dir_all(&root);
    let consent = read_consent(app);
    let mut found: Vec<Found> = fs::read_dir(&root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        // Install staging and backup folders start with a dot.
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| read_plugin(&e.path(), &consent))
        .collect();
    found.sort_by_key(|f| f.info.name.to_lowercase());
    found
}

fn is_enabled(app: &AppHandle, id: &str) -> bool {
    let Some(dir) = plugins_dir(app).map(|r| r.join(id)) else { return false };
    valid_id(id) && read_plugin(&dir, &read_consent(app)).info.enabled
}

/// Every plugin folder, enabled or not.
#[tauri::command]
#[specta::specta]
pub async fn list_plugins(app: AppHandle) -> Vec<PluginInfo> {
    tauri::async_runtime::spawn_blocking(move || scan(&app).into_iter().map(|f| f.info).collect())
        .await
        .unwrap_or_default()
}

/// The plugins this window should load: none in safe mode.
#[tauri::command]
#[specta::specta]
pub async fn enabled_plugins(app: AppHandle) -> Vec<PluginInfo> {
    if safe_mode() {
        return Vec::new();
    }
    list_plugins(app).await.into_iter().filter(|p| p.enabled).collect()
}

#[tauri::command]
#[specta::specta]
pub fn safe_mode() -> bool {
    SAFE_MODE.load(Ordering::Relaxed)
}

/// The plugins folder, created if missing, for "Open plugins folder".
#[tauri::command]
#[specta::specta]
pub fn plugins_folder(app: AppHandle) -> Option<String> {
    let dir = plugins_dir(&app)?;
    fs::create_dir_all(&dir).ok()?;
    Some(dir.to_string_lossy().into_owned())
}

/// Asks the user in the consent window, then enables `id`. Returns whether
/// it is enabled now.
#[tauri::command]
#[specta::specta]
pub async fn enable_plugin(app: AppHandle, id: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(found) = scan(&app).into_iter().find(|f| f.info.id == id) else { return false };
        if found.info.enabled {
            return true;
        }
        let (Some(print), None) = (found.fingerprint, &found.info.error) else { return false };

        let (tx, rx) = mpsc::channel();
        {
            let mut p = pending();
            // One question at a time; a second request only brings it forward.
            if p.is_some() {
                if let Some(w) = app.get_webview_window(CONSENT_WINDOW) {
                    let _ = w.set_focus();
                }
                return false;
            }
            *p = Some(Pending { info: found.info.clone(), answer: tx });
        }
        if let Err(e) = open_consent_window(&app) {
            eprintln!("Could not ask about plugin {id}: {e}");
            answer(false);
        }
        if !rx.recv().unwrap_or(false) {
            return false;
        }
        let mut consent = read_consent(&app);
        consent.insert(id, print);
        if let Err(e) = write_consent(&app, &consent) {
            eprintln!("Could not save plugin consent: {e}");
            return false;
        }
        let _ = PluginsChanged.emit(&app);
        true
    })
    .await
    .unwrap_or(false)
}

fn open_consent_window(app: &AppHandle) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, CONSENT_WINDOW, WebviewUrl::App(CONSENT_WINDOW.into()))
        .title("Enable plugin?")
        .inner_size(480.0, 360.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .decorations(false)
        .always_on_top(true)
        .center()
        .focused(true);
    #[cfg(desktop)]
    let builder = if let Some(dir) = paths::webview_data_dir() {
        builder.data_directory(dir)
    } else {
        builder
    };
    let window = builder.build()?;
    // Closed without an answer (Alt+F4, the app quitting): that is a no.
    window.on_window_event(|e| {
        if matches!(e, WindowEvent::Destroyed) {
            answer(false);
        }
    });
    Ok(())
}

/// What the consent window should ask; `None` for any other window.
#[tauri::command]
#[specta::specta]
pub fn plugin_consent_request(window: WebviewWindow) -> Option<PluginInfo> {
    if window.label() != CONSENT_WINDOW {
        return None;
    }
    pending().as_ref().map(|p| p.info.clone())
}

/// The consent window's answer. Ignored from any other window, so code in
/// an editor window cannot answer for the user.
#[tauri::command]
#[specta::specta]
pub fn answer_plugin_consent(window: WebviewWindow, enable: bool) {
    if window.label() != CONSENT_WINDOW {
        return;
    }
    answer(enable);
    let _ = window.close();
}

/// Whether `path` is an installable `.rnpp` plugin package.
pub fn is_plugin_archive(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case(PLUGIN_EXT))
}

/// File handlers declared by enabled plugins (empty in safe mode).
pub fn enabled_file_handlers(app: &AppHandle) -> Vec<FileHandler> {
    if safe_mode() {
        return Vec::new();
    }
    scan(app)
        .into_iter()
        .filter(|f| f.info.enabled)
        .flat_map(|f| f.info.file_handlers)
        .collect()
}

/// Whether `path`'s extension matches an enabled plugin's `fileHandlers`.
pub fn matches_enabled_file_handler(app: &AppHandle, path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let ext = ext.to_ascii_lowercase();
    enabled_file_handlers(app)
        .iter()
        .any(|h| h.extensions.iter().any(|e| e == &ext))
}

/// Extracts a `.rnpp` zip archive into `<root>/<manifest.id>/`.
/// Accepts either `manifest.json` at archive root or inside a single top-level
/// directory. Never enables the plugin; consent is still required.
pub(crate) fn install_plugin_archive_into(
    root: &Path,
    archive_path: &Path,
    consent: &BTreeMap<String, String>,
) -> Result<PluginInfo, String> {
    let file = fs::File::open(archive_path)
        .map_err(|e| format!("Could not open plugin archive: {e}"))?;
    let mut zip = ZipArchive::new(file)
        .map_err(|e| format!("Not a valid .rnpp zip archive: {e}"))?;

    // Find manifest.json at root or one folder deep (store index so Windows
    // backslash entry names like `goodnotes\manifest.json` work too).
    let mut manifest_entry: Option<(usize, String)> = None; // (index, prefix)
    for i in 0..zip.len() {
        let entry = zip.by_index(i).map_err(|e| format!("Archive error: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry
            .name()
            .map_err(|e| format!("Archive entry name error: {e}"))?
            .replace('\\', "/");
        if name == "manifest.json" {
            manifest_entry = Some((i, String::new()));
            break;
        }
        if let Some((top, rest)) = name.split_once('/')
            && rest == "manifest.json"
            && !top.is_empty()
            && !top.contains("..")
        {
            manifest_entry = Some((i, format!("{top}/")));
        }
    }
    let (manifest_idx, prefix) = manifest_entry
        .ok_or_else(|| "Archive contains no manifest.json.".to_string())?;

    let mut manifest_bytes = Vec::new();
    zip.by_index(manifest_idx)
        .map_err(|e| format!("Could not read manifest.json: {e}"))?
        .read_to_end(&mut manifest_bytes)
        .map_err(|e| format!("Could not read manifest.json: {e}"))?;
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("manifest.json is not valid: {e}"))?;

    if !valid_id(&manifest.id) {
        return Err(format!(
            "Invalid plugin id \"{}\": must use lowercase letters, digits and dashes.",
            manifest.id
        ));
    }
    if manifest.api_version != API_VERSION {
        return Err(format!(
            "Made for plugin API {}, but this version of RedNotes Plus offers {API_VERSION}.",
            manifest.api_version
        ));
    }

    fs::create_dir_all(root).map_err(|e| format!("Could not create plugins folder: {e}"))?;
    let stage = root.join(format!(".install-{}-{}", manifest.id, uuid::Uuid::new_v4()));
    fs::create_dir_all(&stage).map_err(|e| format!("Could not stage plugin: {e}"))?;

    let extract_result = (|| -> Result<(), String> {
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).map_err(|e| format!("Archive error: {e}"))?;
            let raw_name = entry
                .name()
                .map_err(|e| format!("Archive entry name error: {e}"))?
                .replace('\\', "/");
            let rel = if prefix.is_empty() {
                raw_name.as_str()
            } else if let Some(stripped) = raw_name.strip_prefix(&prefix) {
                stripped
            } else {
                continue;
            };
            let rel = rel.trim_end_matches('/');
            if rel.is_empty() {
                continue;
            }
            let Some(dest) = inside(&stage, rel) else {
                return Err(format!("Refused unsafe path in archive: {raw_name}"));
            };
            if entry.is_dir() {
                fs::create_dir_all(&dest).map_err(|e| format!("Could not create folder: {e}"))?;
            } else {
                if let Some(parent) = dest.parent() {
                    fs::create_dir_all(parent)
                        .map_err(|e| format!("Could not create folder: {e}"))?;
                }
                let mut buf = Vec::new();
                entry
                    .read_to_end(&mut buf)
                    .map_err(|e| format!("Could not extract {rel}: {e}"))?;
                fs::write(&dest, buf).map_err(|e| format!("Could not write {rel}: {e}"))?;
            }
        }
        if inside(&stage, &manifest.main).is_none_or(|p| !p.is_file()) {
            return Err(format!("Archive is missing its main file \"{}\".", manifest.main));
        }
        Ok(())
    })();

    if let Err(e) = extract_result {
        let _ = fs::remove_dir_all(&stage);
        return Err(e);
    }

    let target = root.join(&manifest.id);
    // Preserve scoped plugin settings (`data.json`) across upgrades.
    let saved_data = fs::read(target.join("data.json")).ok();
    // The old version is moved aside, not deleted, until the new one is in
    // place: a failed rename (antivirus, indexer) must leave it installed.
    let backup = root.join(format!(".backup-{}-{}", manifest.id, uuid::Uuid::new_v4()));
    let had_old = target.exists();
    if had_old {
        fs::rename(&target, &backup).map_err(|e| {
            let _ = fs::remove_dir_all(&stage);
            format!("Could not replace existing plugin: {e}")
        })?;
    }
    if let Err(e) = fs::rename(&stage, &target) {
        let _ = fs::remove_dir_all(&stage);
        if had_old {
            let _ = fs::rename(&backup, &target);
        }
        return Err(format!("Could not install plugin: {e}"));
    }
    if had_old {
        let _ = fs::remove_dir_all(&backup);
    }
    if let Some(data) = saved_data {
        let _ = fs::write(target.join("data.json"), data);
    }

    Ok(read_plugin(&target, consent).info)
}

pub fn install_plugin_archive(app: &AppHandle, path: &Path) -> Result<PluginInfo, String> {
    let root = plugins_dir(app).ok_or_else(|| "No plugins folder available.".to_string())?;
    let consent = read_consent(app);
    let info = install_plugin_archive_into(&root, path, &consent)?;
    let _ = PluginsChanged.emit(app);
    Ok(info)
}

/// Picks a `.rnpp` plugin archive and installs it (disabled until confirmed).
#[tauri::command]
#[specta::specta]
pub async fn install_plugin_dialog(app: AppHandle) -> Result<Option<PluginInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("RedNotes Plus Plugin", &[PLUGIN_EXT])
            .set_picker_mode(tauri_plugin_dialog::PickerMode::Document)
            .blocking_pick_file();
        let Some(file) = picked else {
            return Ok(None);
        };
        let path = file
            .as_path()
            .ok_or_else(|| "Selected plugin cannot be read as a file.".to_string())?;
        install_plugin_archive(&app, path).map(Some)
    })
    .await
    .map_err(|e| format!("Install task failed: {e}"))?
}

/// Installs a `.rnpp` plugin archive from a file path (disabled until confirmed).
#[tauri::command]
#[specta::specta]
pub async fn install_plugin_file(app: AppHandle, path: String) -> Result<PluginInfo, String> {
    tauri::async_runtime::spawn_blocking(move || install_plugin_archive(&app, Path::new(&path)))
        .await
        .map_err(|e| format!("Install task failed: {e}"))?
}

fn plugin_data_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid plugin id.".into());
    }
    let dir = root.join(id);
    if !dir.is_dir() {
        return Err("Plugin is not installed.".into());
    }
    Ok(dir.join("data.json"))
}

/// Reads scoped JSON settings from `<data>/plugins/<id>/data.json`.
#[tauri::command]
#[specta::specta]
pub async fn get_plugin_data(app: AppHandle, id: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = plugins_dir(&app)?;
        let path = plugin_data_path(&root, &id).ok()?;
        fs::read_to_string(path).ok()
    })
    .await
    .ok()
    .flatten()
}

/// Writes scoped JSON settings to `<data>/plugins/<id>/data.json`.
#[tauri::command]
#[specta::specta]
pub async fn set_plugin_data(app: AppHandle, id: String, json: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _: serde_json::Value =
            serde_json::from_str(&json).map_err(|e| format!("Invalid JSON: {e}"))?;
        let root = plugins_dir(&app).ok_or_else(|| "No plugins folder available.".to_string())?;
        let path = plugin_data_path(&root, &id)?;
        fs::write(path, json).map_err(|e| format!("Could not save plugin settings: {e}"))
    })
    .await
    .map_err(|e| format!("Save task failed: {e}"))?
}

/// Turns `id` off. Needs no confirmation: it only takes access away.
#[tauri::command]
#[specta::specta]
pub async fn disable_plugin(app: AppHandle, id: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let mut consent = read_consent(&app);
        if consent.remove(&id).is_some() {
            if let Err(e) = write_consent(&app, &consent) {
                eprintln!("Could not save plugin consent: {e}");
            }
            let _ = PluginsChanged.emit(&app);
        }
    })
    .await;
}

/// Answers `rnplugin://localhost/<id>/<path>` from an enabled plugin's folder.
pub fn respond(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path().trim_start_matches('/');
    let file = path
        .split_once('/')
        .filter(|(id, _)| !safe_mode() && is_enabled(app, id))
        .and_then(|(id, rel)| inside(&plugins_dir(app)?.join(id), rel))
        .and_then(|p| Some((fs::read(&p).ok()?, p)));
    let Some((bytes, p)) = file else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new())
            .unwrap_or_default();
    };
    let mime = match p.extension().and_then(|e| e.to_str()) {
        Some("js" | "mjs") => "text/javascript",
        Some("css") => "text/css",
        Some("json") => "application/json",
        Some("wasm") => "application/wasm",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        _ => "application/octet-stream",
    };
    Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        // Reloading after an edit must not get the old module.
        .header(header::CACHE_CONTROL, "no-store")
        .body(bytes)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rn-plugin-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_plugin(root: &Path, id: &str, manifest_id: &str, api: u32) -> PathBuf {
        let dir = root.join(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("manifest.json"),
            format!(r#"{{"id":"{manifest_id}","name":"Test","version":"1.0.0","apiVersion":{api}}}"#),
        )
        .unwrap();
        fs::write(dir.join("main.js"), "export default () => {}").unwrap();
        dir
    }

    #[test]
    fn rejects_paths_leaving_the_folder() {
        let root = Path::new("/plugins/a");
        assert!(inside(root, "main.js").is_some());
        assert!(inside(root, "lib/x.js").is_some());
        assert!(inside(root, "../b/main.js").is_none());
        assert!(inside(root, "/etc/passwd").is_none());
    }

    #[test]
    fn plugins_are_off_without_consent() {
        let root = temp();
        let dir = write_plugin(&root, "hello", "hello", API_VERSION);
        let found = read_plugin(&dir, &BTreeMap::new());
        assert!(found.info.error.is_none());
        assert!(!found.info.enabled);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn consent_is_bound_to_the_code() {
        let root = temp();
        let dir = write_plugin(&root, "hello", "hello", API_VERSION);
        let print = read_plugin(&dir, &BTreeMap::new()).fingerprint.unwrap();
        let consent = BTreeMap::from([("hello".to_string(), print)]);
        assert!(read_plugin(&dir, &consent).info.enabled);

        fs::write(dir.join("main.js"), "export default () => { /* changed */ }").unwrap();
        assert!(!read_plugin(&dir, &consent).info.enabled);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_mismatched_ids_and_api_versions() {
        let root = temp();
        let wrong_id = write_plugin(&root, "a", "b", API_VERSION);
        assert!(read_plugin(&wrong_id, &BTreeMap::new()).info.error.is_some());
        let wrong_api = write_plugin(&root, "c", "c", API_VERSION + 1);
        assert!(read_plugin(&wrong_api, &BTreeMap::new()).info.error.is_some());
        let bad_name = write_plugin(&root, "Bad Name", "Bad Name", API_VERSION);
        assert!(read_plugin(&bad_name, &BTreeMap::new()).info.error.is_some());
        fs::remove_dir_all(root).unwrap();
    }

    fn make_rnpp(dir: &Path, entries: &[(&str, &str)]) -> PathBuf {
        let path = dir.join("test.rnpp");
        let f = fs::File::create(&path).unwrap();
        let mut w = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        for (name, body) in entries {
            w.start_file(*name, opts).unwrap();
            std::io::Write::write_all(&mut w, body.as_bytes()).unwrap();
        }
        w.finish().unwrap();
        path
    }

    #[test]
    fn installs_rnpp_archive_and_preserves_data_json() {
        let root = temp();
        let plugins = root.join("plugins");
        let manifest = r#"{"id":"demo","name":"Demo","version":"1.0.0","apiVersion":1,"fileHandlers":[{"label":"Demo","extensions":[".demo"]}]}"#;
        let rnpp = make_rnpp(&root, &[("demo/manifest.json", manifest), ("demo/main.js", "export default () => {}")]);

        let info = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap();
        assert_eq!(info.id, "demo");
        assert!(!info.enabled, "newly installed plugin must stay off until confirmed");
        assert_eq!(info.file_handlers.len(), 1);
        assert_eq!(info.file_handlers[0].extensions, vec!["demo"]);

        // Scoped data.json survives an upgrade install.
        let data_path = plugin_data_path(&plugins, "demo").unwrap();
        fs::write(&data_path, r#"{"k":1}"#).unwrap();
        let info2 = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap();
        assert_eq!(info2.id, "demo");
        assert_eq!(fs::read_to_string(&data_path).unwrap(), r#"{"k":1}"#);
        // The old version's backup and the staging folder are gone.
        let left: Vec<_> = fs::read_dir(&plugins).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(left, vec![std::ffi::OsString::from("demo")]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn installs_windows_backslash_rnpp_archive() {
        let root = temp();
        let plugins = root.join("plugins");
        let manifest = r#"{"id":"winplug","name":"WinPlug","version":"1.0.0","apiVersion":1}"#;
        let rnpp = make_rnpp(
            &root,
            &[("winplug\\manifest.json", manifest), ("winplug\\main.js", "export default () => {}")],
        );
        let info = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap();
        assert_eq!(info.id, "winplug");
        assert!(plugins.join("winplug").join("main.js").is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_zip_slip_in_rnpp_archive() {
        let root = temp();
        let plugins = root.join("plugins");
        let manifest = r#"{"id":"evil","name":"Evil","version":"1.0.0","apiVersion":1}"#;
        let rnpp = make_rnpp(
            &root,
            &[("manifest.json", manifest), ("main.js", "export default () => {}"), ("../escape.txt", "nope")],
        );
        let err = install_plugin_archive_into(&plugins, &rnpp, &BTreeMap::new()).unwrap_err();
        assert!(err.contains("unsafe path"));
        assert!(!root.join("escape.txt").exists());
        fs::remove_dir_all(root).unwrap();
    }
}
