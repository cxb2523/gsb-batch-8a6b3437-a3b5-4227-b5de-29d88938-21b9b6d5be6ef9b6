use std::path::{Path, PathBuf};

use common::util::is_rnpf;
use tauri::{DragDropEvent, Manager, Window};
use tauri_specta::Event;

use crate::{
    assets::AssetStore,
    commands::open_and_emit_to,
    events::{DragDropFileEvent, DroppedFile, DroppedFiles},
    plugins,
    util::{
        dialog::{DialogType, show_dialog},
        display_error,
    },
};

/// The mime type of a file a drop can add to a note: an image or a PDF.
pub(crate) fn attachment_mime(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        _ => return None,
    })
}

/// The mime type a dropped file goes to the frontend with, or `None` for a
/// note (opened here) or a folder. Files that are neither images nor PDFs go
/// as `application/octet-stream`, for a plugin's importer to recognise by name.
pub(crate) fn dropped_mime(path: &Path) -> Option<&'static str> {
    if is_rnpf(path) || plugins::is_plugin_archive(path) || path.is_dir() {
        return None;
    }
    Some(attachment_mime(path).unwrap_or(OTHER_MIME))
}

const OTHER_MIME: &str = "application/octet-stream";

/// Stages foreign files (e.g. `.goodnotes`) into a temporary `AssetStore`
/// session and emits `DroppedFiles` to `label` so plugin importers can open them.
pub(crate) fn stage_foreign_files_to(handle: &tauri::AppHandle, label: String, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let handle = handle.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let store = handle.state::<AssetStore>();
        let session = format!("drop-{}", uuid::Uuid::new_v4());
        let mut files = Vec::new();
        for path in paths {
            let id = uuid::Uuid::new_v4().to_string();
            match store.add_file(&session, &id, &path, OTHER_MIME) {
                Ok(()) => files.push(DroppedFile {
                    id,
                    name: path
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                    mime: OTHER_MIME.to_string(),
                }),
                Err(e) => display_error(e.into()),
            }
        }
        if !files.is_empty() {
            DroppedFiles { session, files, x: 0.0, y: 0.0 }
                .emit_to(&handle, label.as_str())
                .ok();
        }
    });
}

/// Installs dropped or opened `.rnpp` plugin archives in the background and
/// notifies the user (plugins remain disabled until confirmed in Settings).
pub(crate) fn install_plugin_archives(handle: &tauri::AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let handle = handle.clone();
    tauri::async_runtime::spawn_blocking(move || {
        for path in paths {
            match plugins::install_plugin_archive(&handle, &path) {
                Ok(info) => show_dialog(
                    DialogType::Info,
                    format!(
                        "Installed plugin \"{}\". Enable it in Settings → Plugins.",
                        info.name
                    ),
                ),
                Err(e) => show_dialog(DialogType::Error, format!("Could not install plugin: {e}")),
            }
        }
    });
}

fn counts(paths: &[PathBuf]) -> DragDropFileEvent {
    let others = paths.iter().filter(|p| dropped_mime(p) == Some(OTHER_MIME)).count();
    DragDropFileEvent {
        notebooks: paths.iter().filter(|p| is_rnpf(p)).count() as u32,
        attachments: paths.iter().filter(|p| attachment_mime(p).is_some()).count() as u32,
        others: others as u32,
    }
}

const NONE: DragDropFileEvent = DragDropFileEvent { notebooks: 0, attachments: 0, others: 0 };

/// Notes dropped on the window open; any other files go to the frontend
/// (`DroppedFiles`), copied into a temporary asset session first: images
/// and PDFs for the editor, the rest for plugins' importers.
pub fn handle_drag_drop(window: &Window, event: &DragDropEvent) {
    // The audience window shows a page; nothing can be dropped there.
    if window.label() == crate::commands::AUDIENCE {
        return;
    }
    let handle = window.app_handle();
    let label = window.label().to_string();
    match event {
        DragDropEvent::Drop { paths, position } => {
            NONE.emit_to(handle, label.as_str()).ok();

            let rnpf: Vec<PathBuf> = paths.iter().filter(|p| is_rnpf(p)).cloned().collect();
            if !rnpf.is_empty() {
                open_and_emit_to(handle, &label, &rnpf);
            }

            let rnpp: Vec<PathBuf> = paths
                .iter()
                .filter(|p| plugins::is_plugin_archive(p))
                .cloned()
                .collect();
            if !rnpp.is_empty() {
                install_plugin_archives(handle, rnpp);
            }

            let dropped: Vec<(PathBuf, &str)> = paths
                .iter()
                .filter_map(|p| dropped_mime(p).map(|m| (p.clone(), m)))
                .collect();
            if dropped.is_empty() {
                return;
            }
            let scale = window.scale_factor().unwrap_or(1.0);
            let (x, y) = (position.x / scale, position.y / scale);
            let handle = handle.clone();
            // Copying a large PDF must not hold up the window's event loop.
            tauri::async_runtime::spawn_blocking(move || {
                let store = handle.state::<AssetStore>();
                let session = format!("drop-{}", uuid::Uuid::new_v4());
                let mut files = Vec::new();
                for (path, mime) in dropped {
                    let id = uuid::Uuid::new_v4().to_string();
                    match store.add_file(&session, &id, &path, mime) {
                        Ok(()) => files.push(DroppedFile {
                            id,
                            name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                            mime: mime.to_string(),
                        }),
                        Err(e) => display_error(e.into()),
                    }
                }
                if !files.is_empty() {
                    DroppedFiles { session, files, x, y }.emit_to(&handle, label.as_str()).ok();
                }
            });
        }
        DragDropEvent::Enter { paths, .. } => {
            counts(paths).emit_to(handle, label.as_str()).ok();
        }
        DragDropEvent::Leave => {
            NONE.emit_to(handle, label.as_str()).ok();
        }
        _ => (),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_images_and_pdfs() {
        assert_eq!(attachment_mime(Path::new("C:/x/Scan.PDF")), Some("application/pdf"));
        assert_eq!(attachment_mime(Path::new("photo.JPEG")), Some("image/jpeg"));
        assert_eq!(attachment_mime(Path::new("note.rnpf")), None);
        assert_eq!(attachment_mime(Path::new("README")), None);
    }

    #[test]
    fn passes_other_files_on_for_importers() {
        assert_eq!(dropped_mime(Path::new("photo.png")), Some("image/png"));
        assert_eq!(dropped_mime(Path::new("Notes.goodnotes")), Some(OTHER_MIME));
        assert_eq!(dropped_mime(Path::new("note.rnpf")), None);
    }

    #[test]
    fn copies_a_dropped_file_into_a_session() {
        let dir = std::env::temp_dir().join(format!("drop-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("diagram.png");
        std::fs::write(&src, b"png bytes").unwrap();
        let store = AssetStore::new(dir.join("cache"));
        store.add_file("drop-1", "a1", &src, "image/png").unwrap();
        let (mime, bytes) = store.read("drop-1", "a1").unwrap().unwrap();
        assert_eq!((mime.as_str(), bytes.as_slice()), ("image/png", &b"png bytes"[..]));
        assert!(src.exists(), "the dropped file itself is left alone");
        store.close("drop-1");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
