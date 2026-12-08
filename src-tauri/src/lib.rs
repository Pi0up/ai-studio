mod updater;

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, State};
#[cfg(target_os = "macos")]
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

struct StartupState(Mutex<Option<String>>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFolder {
    pub path: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFileEntry {
    pub filename: String,
    pub content: String,
    pub last_modified: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSheetEntry {
    pub code: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPayload {
    pub dir_path: Option<String>,
    pub dir_name: Option<String>,
    pub diagrams: Vec<TextFileEntry>,
    pub metadata_files: Vec<TextFileEntry>,
    pub screen_sheets: Vec<ScreenSheetEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExportResult {
    pub saved: bool,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDiagramResult {
    pub ok: bool,
    pub mode: Option<String>,
    pub reason: Option<String>,
    pub last_modified: Option<u64>,
    pub disk_text: Option<String>,
    pub disk_last_modified: Option<u64>,
}

fn file_last_modified_ms(path: &Path) -> Option<u64> {
    fs::metadata(path)
        .ok()?
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as u64)
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn validate_mmd_filename(filename: &str) -> Result<(), String> {
    if filename.is_empty() || filename.contains('/') || filename.contains('\\') {
        return Err(format!("Nom de fichier .mmd invalide : {filename}"));
    }
    if !filename.ends_with(".mmd") {
        return Err(format!(
            "Seuls les fichiers .mmd peuvent être enregistrés dans le dossier projet : {filename}"
        ));
    }
    let components: Vec<Component<'_>> = Path::new(filename).components().collect();
    if components.len() != 1 || !matches!(components[0], Component::Normal(_)) {
        return Err(format!("Nom de fichier .mmd non autorisé : {filename}"));
    }
    Ok(())
}

fn is_metadata_filename(name: &str) -> bool {
    name == "metadata.json" || name.ends_with(".metadata.json")
}

fn extract_sheet_code(filename: &str) -> Option<String> {
    if !filename.ends_with(".md") {
        return None;
    }
    let stripped = filename
        .strip_prefix("screen-")
        .unwrap_or(filename)
        .strip_suffix(".md")?;
    if stripped.is_empty() {
        None
    } else {
        Some(stripped.to_string())
    }
}

pub fn resolve_directory_from_path(raw: &Path) -> Option<PathBuf> {
    if raw.is_dir() {
        return Some(raw.to_path_buf());
    }
    if raw.is_file() {
        return raw.parent().map(|p| p.to_path_buf());
    }
    None
}

pub fn read_project_dir_inner(dir_path: &Path) -> Result<ProjectPayload, String> {
    if !dir_path.is_dir() {
        return Err(format!(
            "Le chemin sélectionné n'est pas un dossier valide : {}",
            dir_path.display()
        ));
    }

    let mut diagrams = Vec::new();
    let mut metadata_files = Vec::new();
    let mut screen_sheets = Vec::new();

    let entries = fs::read_dir(dir_path)
        .map_err(|e| format!("Impossible de lire le dossier « {} » : {e}", dir_path.display()))?;

    for entry in entries.flatten() {
        let entry_path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if entry_path.is_file() {
            if name.ends_with(".mmd") {
                if let Ok(content) = fs::read_to_string(&entry_path) {
                    diagrams.push(TextFileEntry {
                        filename: name,
                        content,
                        last_modified: file_last_modified_ms(&entry_path),
                    });
                }
            } else if is_metadata_filename(&name) {
                if let Ok(content) = fs::read_to_string(&entry_path) {
                    metadata_files.push(TextFileEntry {
                        filename: name,
                        content,
                        last_modified: file_last_modified_ms(&entry_path),
                    });
                }
            }
        } else if entry_path.is_dir() && name == "screen-sheets" {
            if let Ok(sheet_entries) = fs::read_dir(&entry_path) {
                for sheet_entry in sheet_entries.flatten() {
                    let spath = sheet_entry.path();
                    if spath.is_file() {
                        let sname = sheet_entry.file_name().to_string_lossy().to_string();
                        if let Some(code) = extract_sheet_code(&sname) {
                            if let Ok(content) = fs::read_to_string(&spath) {
                                screen_sheets.push(ScreenSheetEntry { code, content });
                            }
                        }
                    }
                }
            }
        }
    }

    diagrams.sort_by(|a, b| a.filename.cmp(&b.filename));
    metadata_files.sort_by(|a, b| a.filename.cmp(&b.filename));
    screen_sheets.sort_by(|a, b| a.code.cmp(&b.code));

    let dir_name = dir_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.is_empty());

    Ok(ProjectPayload {
        dir_path: Some(dir_path.to_string_lossy().to_string()),
        dir_name,
        diagrams,
        metadata_files,
        screen_sheets,
    })
}

pub fn read_dropped_paths_inner(paths: &[String]) -> Result<ProjectPayload, String> {
    for raw in paths {
        let p = Path::new(raw);
        if p.is_dir() {
            return read_project_dir_inner(p);
        }
    }

    let mut diagrams = Vec::new();
    let mut metadata_files = Vec::new();
    let mut screen_sheets = Vec::new();

    for raw in paths {
        let p = Path::new(raw);
        if !p.is_file() {
            continue;
        }
        let name = match p.file_name() {
            Some(n) => n.to_string_lossy().to_string(),
            None => continue,
        };

        if name.ends_with(".mmd") {
            if let Ok(content) = fs::read_to_string(p) {
                diagrams.push(TextFileEntry {
                    filename: name,
                    content,
                    last_modified: file_last_modified_ms(p),
                });
            }
        } else if name.ends_with(".json") {
            if let Ok(content) = fs::read_to_string(p) {
                metadata_files.push(TextFileEntry {
                    filename: name,
                    content,
                    last_modified: file_last_modified_ms(p),
                });
            }
        } else if let Some(code) = extract_sheet_code(&name) {
            if let Ok(content) = fs::read_to_string(p) {
                screen_sheets.push(ScreenSheetEntry { code, content });
            }
        }
    }

    Ok(ProjectPayload {
        dir_path: None,
        dir_name: None,
        diagrams,
        metadata_files,
        screen_sheets,
    })
}

#[tauri::command]
async fn pick_project_dir(app: AppHandle) -> Result<Option<PickedFolder>, String> {
    let picked: Option<FilePath> = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Ouvrir un dossier de projet IA")
            .blocking_pick_folder()
    })
    .await
    .map_err(|e| format!("Erreur sélecteur de dossier : {e}"))?;

    match picked {
        Some(fp) => {
            let path_buf = fp
                .into_path()
                .map_err(|e| format!("Chemin de dossier non pris en charge : {e}"))?;
            let name = path_buf
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| path_buf.to_string_lossy().to_string());
            Ok(Some(PickedFolder {
                path: path_buf.to_string_lossy().to_string(),
                name,
            }))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn read_project_dir(path: String) -> Result<ProjectPayload, String> {
    read_project_dir_inner(Path::new(&path))
}

#[tauri::command]
fn read_dropped_paths(paths: Vec<String>) -> Result<ProjectPayload, String> {
    read_dropped_paths_inner(&paths)
}

#[tauri::command]
async fn save_export_file(
    app: AppHandle,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    data_base64: String,
) -> Result<SaveExportResult, String> {
    let decoded = BASE64_STANDARD
        .decode(data_base64.trim())
        .map_err(|e| format!("Données d'export invalides : {e}"))?;

    let picked: Option<FilePath> = tauri::async_runtime::spawn_blocking(move || {
        let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        let mut dialog = app
            .dialog()
            .file()
            .set_title("Enregistrer l'export")
            .set_file_name(&default_name);
        if !ext_refs.is_empty() {
            dialog = dialog.add_filter(&filter_name, &ext_refs);
        }
        dialog.blocking_save_file()
    })
    .await
    .map_err(|e| format!("Erreur dialogue d'enregistrement : {e}"))?;

    match picked {
        Some(fp) => {
            let path_buf = fp
                .into_path()
                .map_err(|e| format!("Chemin d'enregistrement invalide : {e}"))?;
            fs::write(&path_buf, &decoded)
                .map_err(|e| format!("Impossible d'écrire le fichier : {e}"))?;
            Ok(SaveExportResult {
                saved: true,
                path: Some(path_buf.to_string_lossy().to_string()),
            })
        }
        None => Ok(SaveExportResult {
            saved: false,
            path: None,
        }),
    }
}

pub fn save_project_diagram_inner(
    dir_path: &Path,
    filename: &str,
    text: &str,
    original_text: &str,
    expected_last_modified: Option<u64>,
    force_overwrite: bool,
) -> Result<SaveDiagramResult, String> {
    if !dir_path.is_dir() {
        return Err(format!(
            "Dossier projet introuvable : {}",
            dir_path.display()
        ));
    }
    validate_mmd_filename(filename)?;

    let target = dir_path.join(filename);
    if !force_overwrite && !original_text.is_empty() && target.is_file() {
        let disk_lm = file_last_modified_ms(&target);
        if expected_last_modified.is_some() && disk_lm != expected_last_modified {
            let disk_text = fs::read_to_string(&target)
                .map_err(|e| format!("Impossible de vérifier le fichier sur disque : {e}"))?;
            if disk_text != original_text {
                return Ok(SaveDiagramResult {
                    ok: false,
                    mode: None,
                    reason: Some("conflict".to_string()),
                    last_modified: None,
                    disk_text: Some(disk_text),
                    disk_last_modified: disk_lm,
                });
            }
        }
    }

    fs::write(&target, text)
        .map_err(|e| format!("Impossible d'écrire le fichier « {filename} » : {e}"))?;
    let updated_lm = file_last_modified_ms(&target).unwrap_or_else(current_epoch_ms);

    Ok(SaveDiagramResult {
        ok: true,
        mode: Some("fs".to_string()),
        reason: None,
        last_modified: Some(updated_lm),
        disk_text: None,
        disk_last_modified: None,
    })
}

#[tauri::command]
fn save_project_diagram(
    dir_path: String,
    filename: String,
    text: String,
    original_text: String,
    expected_last_modified: Option<u64>,
    force_overwrite: bool,
) -> Result<SaveDiagramResult, String> {
    save_project_diagram_inner(
        Path::new(&dir_path),
        &filename,
        &text,
        &original_text,
        expected_last_modified,
        force_overwrite,
    )
}

#[tauri::command]
fn get_startup_path(state: State<'_, StartupState>) -> Option<String> {
    state.0.lock().ok().and_then(|guard| guard.clone())
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = reqwest::Url::parse(&url).map_err(|e| format!("URL invalide : {e}"))?;
    if parsed.scheme() != "https" {
        return Err("Seules les URLs HTTPS sont autorisées.".to_string());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| format!("Impossible d'ouvrir le lien : {e}"))
}

fn build_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let open_item = MenuItemBuilder::with_id("open-folder", "Ouvrir un dossier…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let new_diagram_item = MenuItemBuilder::with_id("new-diagram", "Nouveau diagramme…")
        .accelerator("CmdOrCtrl+N")
        .build(app)?;
    let save_diagram_item = MenuItemBuilder::with_id("save-diagram", "Enregistrer")
        .accelerator("CmdOrCtrl+S")
        .build(app)?;
    let refresh_item = MenuItemBuilder::with_id("refresh", "Actualiser")
        .accelerator("CmdOrCtrl+R")
        .build(app)?;
    let export_svg = MenuItemBuilder::with_id("export-svg", "Exporter en SVG…").build(app)?;
    let export_png = MenuItemBuilder::with_id("export-png", "Exporter en PNG…").build(app)?;
    let export_hd = MenuItemBuilder::with_id("export-hd", "Exporter en PNG HD…").build(app)?;
    let print_item = MenuItemBuilder::with_id("print", "Imprimer…")
        .accelerator("CmdOrCtrl+P")
        .build(app)?;

    let mut file_sub = SubmenuBuilder::new(app, "Fichier")
        .item(&open_item)
        .item(&new_diagram_item)
        .item(&save_diagram_item)
        .item(&refresh_item)
        .separator()
        .item(&export_svg)
        .item(&export_png)
        .item(&export_hd)
        .separator()
        .item(&print_item);

    #[cfg(not(target_os = "macos"))]
    {
        file_sub = file_sub
            .separator()
            .item(&PredefinedMenuItem::quit(app, Some("Quitter"))?);
    }

    let file_menu = file_sub.build()?;

    let edit_menu = SubmenuBuilder::new(app, "Édition")
        .item(&PredefinedMenuItem::undo(app, Some("Annuler"))?)
        .item(&PredefinedMenuItem::redo(app, Some("Rétablir"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some("Couper"))?)
        .item(&PredefinedMenuItem::copy(app, Some("Copier"))?)
        .item(&PredefinedMenuItem::paste(app, Some("Coller"))?)
        .item(&PredefinedMenuItem::select_all(
            app,
            Some("Tout sélectionner"),
        )?)
        .build()?;

    let zoom_in = MenuItemBuilder::with_id("zoom-in", "Zoom avant")
        .accelerator("CmdOrCtrl+=")
        .build(app)?;
    let zoom_out = MenuItemBuilder::with_id("zoom-out", "Zoom arrière")
        .accelerator("CmdOrCtrl+-")
        .build(app)?;
    let zoom_fit = MenuItemBuilder::with_id("zoom-fit", "Ajuster à la vue")
        .accelerator("CmdOrCtrl+0")
        .build(app)?;
    let zoom_reset = MenuItemBuilder::with_id("zoom-reset", "Échelle 100 %").build(app)?;
    let toggle_sidebar = MenuItemBuilder::with_id("toggle-sidebar", "Afficher / Masquer panneau")
        .accelerator("CmdOrCtrl+B")
        .build(app)?;
    let toggle_theme = MenuItemBuilder::with_id("toggle-theme", "Basculer le thème").build(app)?;

    let view_menu = SubmenuBuilder::new(app, "Affichage")
        .item(&zoom_in)
        .item(&zoom_out)
        .item(&zoom_fit)
        .item(&zoom_reset)
        .separator()
        .item(&toggle_sidebar)
        .item(&toggle_theme)
        .build()?;

    let check_updates =
        MenuItemBuilder::with_id("check-updates", "Vérifier les mises à jour…").build(app)?;

    let mut menu_builder = MenuBuilder::new(app);

    #[cfg(target_os = "macos")]
    {
        let app_menu = SubmenuBuilder::new(app, "Information Architecture Studio")
            .item(&PredefinedMenuItem::about(app, None, None)?)
            .item(&check_updates)
            .separator()
            .item(&PredefinedMenuItem::hide(app, None)?)
            .item(&PredefinedMenuItem::hide_others(app, None)?)
            .item(&PredefinedMenuItem::show_all(app, None)?)
            .separator()
            .item(&PredefinedMenuItem::quit(app, Some("Quitter"))?)
            .build()?;
        menu_builder = menu_builder
            .item(&app_menu)
            .item(&file_menu)
            .item(&edit_menu)
            .item(&view_menu);
    }

    #[cfg(not(target_os = "macos"))]
    {
        let help_menu = SubmenuBuilder::new(app, "Aide")
            .item(&check_updates)
            .build()?;
        menu_builder = menu_builder
            .item(&file_menu)
            .item(&edit_menu)
            .item(&view_menu)
            .item(&help_menu);
    }

    menu_builder.build()
}

pub fn run() {
    let initial_cli_dir = std::env::args()
        .nth(1)
        .and_then(|arg| resolve_directory_from_path(Path::new(&arg)))
        .map(|p| p.to_string_lossy().to_string());

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(StartupState(Mutex::new(initial_cli_dir)))
        .setup(|app| {
            let menu = build_menu(app.handle())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let _ = app.emit("menu-action", event.id().as_ref());
        })
        .invoke_handler(tauri::generate_handler![
            pick_project_dir,
            read_project_dir,
            read_dropped_paths,
            save_export_file,
            save_project_diagram,
            get_startup_path,
            open_external_url,
            updater::check_for_update,
            updater::install_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Information Architecture Studio");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    if let Some(dir) = resolve_directory_from_path(&path) {
                        let dir_str = dir.to_string_lossy().to_string();
                        if let Some(state) = app_handle.try_state::<StartupState>() {
                            if let Ok(mut guard) = state.0.lock() {
                                *guard = Some(dir_str.clone());
                            }
                        }
                        let _ = app_handle.emit("open-project-path", dir_str);
                        break;
                    }
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_eco_stays_example_project_dir() {
        let example_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("examples")
            .join("eco-stays");
        assert!(example_dir.is_dir());

        let payload = read_project_dir_inner(&example_dir).unwrap();
        assert_eq!(payload.dir_name.as_deref(), Some("eco-stays"));
        assert!(!payload.diagrams.is_empty());
        assert!(!payload.metadata_files.is_empty());
    }

    #[test]
    fn reads_dropped_directory_and_individual_files() {
        let temp = std::env::temp_dir().join(format!("ia-studio-test-{}", std::process::id()));
        let sheets_dir = temp.join("screen-sheets");
        fs::create_dir_all(&sheets_dir).unwrap();
        fs::write(temp.join("sitemap.mmd"), "flowchart TD\n  A[Home]").unwrap();
        fs::write(temp.join("metadata.json"), "{\"entities\":{}}").unwrap();
        fs::write(sheets_dir.join("screen-A.md"), "# Screen A").unwrap();

        let dir_payload =
            read_dropped_paths_inner(&[temp.to_string_lossy().to_string()]).unwrap();
        assert_eq!(dir_payload.diagrams.len(), 1);
        assert_eq!(dir_payload.metadata_files.len(), 1);
        assert_eq!(dir_payload.screen_sheets.len(), 1);
        assert_eq!(dir_payload.screen_sheets[0].code, "A");

        let file_payload = read_dropped_paths_inner(&[
            temp.join("sitemap.mmd").to_string_lossy().to_string(),
            temp.join("metadata.json").to_string_lossy().to_string(),
        ])
        .unwrap();
        assert!(file_payload.dir_path.is_none());
        assert_eq!(file_payload.diagrams.len(), 1);
        assert_eq!(file_payload.metadata_files.len(), 1);

        let _ = fs::remove_dir_all(&temp);
    }

    #[test]
    fn saves_mmd_diagram_and_detects_disk_conflicts() {
        let temp =
            std::env::temp_dir().join(format!("ia-studio-save-test-{}", std::process::id()));
        fs::create_dir_all(&temp).unwrap();
        let file_path = temp.join("sm.mmd");
        fs::write(&file_path, "OLD").unwrap();
        let initial_lm = file_last_modified_ms(&file_path);

        // Écriture nominale sans modification externe
        let ok_res = save_project_diagram_inner(
            &temp,
            "sm.mmd",
            "NEW",
            "OLD",
            initial_lm,
            false,
        )
        .unwrap();
        assert!(ok_res.ok);
        assert_eq!(ok_res.mode.as_deref(), Some("fs"));
        assert_eq!(fs::read_to_string(&file_path).unwrap(), "NEW");

        // Simule une modification externe avec un timestamp différent
        std::thread::sleep(std::time::Duration::from_millis(25));
        fs::write(&file_path, "EXTERNAL_EDIT").unwrap();

        let conflict_res = save_project_diagram_inner(
            &temp,
            "sm.mmd",
            "LOCAL_EDIT",
            "NEW",
            ok_res.last_modified,
            false,
        )
        .unwrap();
        assert!(!conflict_res.ok);
        assert_eq!(conflict_res.reason.as_deref(), Some("conflict"));
        assert_eq!(conflict_res.disk_text.as_deref(), Some("EXTERNAL_EDIT"));

        // Force overwrite contourne le conflit
        let forced_res = save_project_diagram_inner(
            &temp,
            "sm.mmd",
            "LOCAL_EDIT",
            "NEW",
            ok_res.last_modified,
            true,
        )
        .unwrap();
        assert!(forced_res.ok);
        assert_eq!(fs::read_to_string(&file_path).unwrap(), "LOCAL_EDIT");

        // Sécurité : rejette traversée de chemin et extensions hors .mmd
        assert!(save_project_diagram_inner(&temp, "../evil.mmd", "X", "", None, false).is_err());
        assert!(save_project_diagram_inner(&temp, "sub/a.mmd", "X", "", None, false).is_err());
        assert!(save_project_diagram_inner(&temp, "metadata.json", "X", "", None, false).is_err());

        let _ = fs::remove_dir_all(&temp);
    }
}
