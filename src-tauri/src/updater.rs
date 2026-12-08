use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub const UPDATE_MANIFEST_URL: &str =
    "https://github.com/Pi0up/ai-studio/releases/latest/download/latest.json";
pub const RELEASES_TAG_BASE: &str = "https://github.com/Pi0up/ai-studio/releases/tag/";

const ALLOWED_DOWNLOAD_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
];

#[derive(Debug, Clone, Deserialize)]
pub struct PlatformUpdate {
    pub url: String,
    pub sha256: String,
    #[serde(default)]
    pub size: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateManifest {
    pub version: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub platforms: HashMap<String, PlatformUpdate>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub available: bool,
    pub current_version: String,
    pub latest_version: String,
    pub notes: String,
    pub download_url: String,
    pub size: u64,
    pub release_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: u64,
    pub percent: u8,
}

pub fn current_platform_key() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "windows-x86_64"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "darwin-aarch64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "darwin-x86_64"
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64")
    )))]
    {
        "unsupported"
    }
}

pub fn normalize_version_str(raw: &str) -> &str {
    raw.trim().strip_prefix('v').unwrap_or(raw.trim())
}

pub fn is_newer_version(current: &str, latest: &str) -> Result<bool, String> {
    let cur = semver::Version::parse(normalize_version_str(current))
        .map_err(|e| format!("Version courante invalide ({current}): {e}"))?;
    let lat = semver::Version::parse(normalize_version_str(latest))
        .map_err(|e| format!("Version distante invalide ({latest}): {e}"))?;
    Ok(lat > cur)
}

pub fn validate_download_url(raw_url: &str) -> Result<(), String> {
    let parsed =
        reqwest::Url::parse(raw_url).map_err(|e| format!("URL de mise à jour invalide: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("Le téléchargement de mise à jour doit utiliser HTTPS.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Hôte manquant dans l'URL de mise à jour.".to_string())?
        .to_ascii_lowercase();

    if !ALLOWED_DOWNLOAD_HOSTS.contains(&host.as_str()) {
        return Err(format!(
            "Origine non autorisée pour le téléchargement de mise à jour : {host}"
        ));
    }
    Ok(())
}

pub fn verify_sha256_hex(actual_hex: &str, expected_hex: &str) -> bool {
    let expected = expected_hex.trim().to_ascii_lowercase();
    let actual = actual_hex.trim().to_ascii_lowercase();
    expected.len() == 64 && actual.len() == 64 && actual == expected
}

#[cfg(test)]
pub fn verify_sha256_bytes(bytes: &[u8], expected_hex: &str) -> bool {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hex::encode(hasher.finalize());
    verify_sha256_hex(&digest, expected_hex)
}

fn build_http_client(current_version: &str, timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(format!("information-architecture-studio/{current_version}"))
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Impossible d'initialiser le client HTTP: {e}"))
}

async fn fetch_manifest(current_version: &str) -> Result<UpdateManifest, String> {
    let client = build_http_client(current_version, 15)?;
    let resp = client
        .get(UPDATE_MANIFEST_URL)
        .send()
        .await
        .map_err(|e| format!("Échec de connexion au serveur de mises à jour : {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Réponse inattendue du serveur de mises à jour (HTTP {})",
            resp.status()
        ));
    }

    resp.json::<UpdateManifest>()
        .await
        .map_err(|e| format!("Manifeste de mise à jour invalide : {e}"))
}

fn probe_dir_writable(dir: &Path) -> Result<(), String> {
    let probe = dir.join(format!(".ia-studio-write-probe-{}", std::process::id()));
    match File::create(&probe) {
        Ok(mut f) => {
            let _ = f.write_all(b"ok");
            drop(f);
            let _ = fs::remove_file(&probe);
            Ok(())
        }
        Err(e) => Err(format!(
            "Droits d'écriture insuffisants dans « {} » : {e}. Déplacez l'application dans un dossier utilisateur ou téléchargez la mise à jour depuis GitHub.",
            dir.display()
        )),
    }
}

#[cfg(target_os = "macos")]
fn resolve_install_target() -> Result<PathBuf, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("Impossible de localiser l'exécutable courant : {e}"))?;
    let app_bundle = exe
        .ancestors()
        .find(|p| p.extension().and_then(|s| s.to_str()) == Some("app"))
        .map(|p| p.to_path_buf())
        .ok_or_else(|| {
            "L'auto-mise à jour macOS nécessite d'exécuter le bundle .app compilé.".to_string()
        })?;

    let app_str = app_bundle.to_string_lossy();
    if app_str.starts_with("/Volumes/") || app_str.contains("/AppTranslocation/") {
        return Err(
            "Déplacez d'abord « Information Architecture Studio.app » dans votre dossier Applications avant d'installer la mise à jour."
                .to_string(),
        );
    }

    let parent = app_bundle
        .parent()
        .ok_or_else(|| "Répertoire parent du bundle .app introuvable.".to_string())?;
    probe_dir_writable(parent)?;
    Ok(app_bundle)
}

#[cfg(not(target_os = "macos"))]
fn resolve_install_target() -> Result<PathBuf, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("Impossible de localiser l'exécutable courant : {e}"))?;
    let parent = exe
        .parent()
        .ok_or_else(|| "Répertoire parent de l'exécutable introuvable.".to_string())?;
    probe_dir_writable(parent)?;
    Ok(exe)
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    let manifest = fetch_manifest(&current_version).await?;
    let latest_clean = normalize_version_str(&manifest.version).to_string();
    let release_url = format!("{RELEASES_TAG_BASE}v{latest_clean}");

    let platform_key = current_platform_key();
    let entry = match manifest.platforms.get(platform_key) {
        Some(e) => e,
        None => {
            return Ok(UpdateCheckResult {
                available: false,
                current_version,
                latest_version: latest_clean,
                notes: manifest.notes,
                download_url: String::new(),
                size: 0,
                release_url,
            });
        }
    };

    validate_download_url(&entry.url)?;
    let newer = is_newer_version(&current_version, &latest_clean)?;

    Ok(UpdateCheckResult {
        available: newer,
        current_version,
        latest_version: latest_clean,
        notes: manifest.notes,
        download_url: entry.url.clone(),
        size: entry.size,
        release_url,
    })
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    project_path: Option<String>,
) -> Result<(), String> {
    let target_path = resolve_install_target()?;
    let current_version = app.package_info().version.to_string();

    // Toujours re-valider le manifeste et les empreintes depuis GitHub (jamais depuis JS)
    let manifest = fetch_manifest(&current_version).await?;
    let latest_clean = normalize_version_str(&manifest.version).to_string();
    if !is_newer_version(&current_version, &latest_clean)? {
        return Err("L'application est déjà à jour.".to_string());
    }

    let platform_key = current_platform_key();
    let entry = manifest
        .platforms
        .get(platform_key)
        .ok_or_else(|| format!("Aucun binaire disponible pour la plateforme {platform_key}."))?;

    validate_download_url(&entry.url)?;

    let client = build_http_client(&current_version, 300)?;
    let resp = client
        .get(&entry.url)
        .send()
        .await
        .map_err(|e| format!("Échec du téléchargement de la mise à jour : {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Échec du téléchargement (HTTP {})",
            resp.status()
        ));
    }

    // Re-vérifier l'URL finale après redirections éventuelles
    validate_download_url(resp.url().as_str())?;

    let total = resp.content_length().unwrap_or(entry.size);
    let temp_dir = std::env::temp_dir();
    let ext = if cfg!(target_os = "macos") {
        "app.zip"
    } else {
        "exe"
    };
    let temp_file = temp_dir.join(format!("ia-studio-update-{}.{ext}", std::process::id()));

    let mut out = File::create(&temp_file)
        .map_err(|e| format!("Impossible de créer le fichier temporaire : {e}"))?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    let mut last_percent: u8 = 0;

    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                drop(out);
                let _ = fs::remove_file(&temp_file);
                return Err(format!("Erreur pendant le téléchargement : {e}"));
            }
        };

        if let Err(e) = out.write_all(&chunk) {
            drop(out);
            let _ = fs::remove_file(&temp_file);
            return Err(format!("Erreur d'écriture disque : {e}"));
        }

        hasher.update(&chunk);
        downloaded += chunk.len() as u64;

        let percent = if total > 0 {
            ((downloaded.saturating_mul(100)) / total).min(100) as u8
        } else {
            0
        };

        if percent != last_percent && (last_emit.elapsed() >= Duration::from_millis(80) || percent == 100)
        {
            last_percent = percent;
            last_emit = Instant::now();
            let _ = app.emit(
                "update-progress",
                UpdateProgress {
                    downloaded,
                    total,
                    percent,
                },
            );
        }
    }

    if let Err(e) = out.flush() {
        drop(out);
        let _ = fs::remove_file(&temp_file);
        return Err(format!("Erreur de finalisation du fichier temporaire : {e}"));
    }
    drop(out);

    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            downloaded,
            total: total.max(downloaded),
            percent: 100,
        },
    );

    let actual_hex = hex::encode(hasher.finalize());
    if !verify_sha256_hex(&actual_hex, &entry.sha256) {
        let _ = fs::remove_file(&temp_file);
        return Err(
            "Échec de vérification d'intégrité SHA-256 : le fichier téléchargé est corrompu."
                .to_string(),
        );
    }

    apply_platform_update(&app, &target_path, &temp_file, project_path.as_deref())
}

#[cfg(target_os = "windows")]
fn apply_platform_update(
    app: &AppHandle,
    target_exe: &Path,
    temp_exe: &Path,
    project_path: Option<&str>,
) -> Result<(), String> {
    if let Err(e) = self_replace::self_replace(temp_exe) {
        let _ = fs::remove_file(temp_exe);
        return Err(format!("Impossible de remplacer l'exécutable : {e}"));
    }
    let _ = fs::remove_file(temp_exe);

    let mut cmd = Command::new(target_exe);
    if let Some(proj) = project_path.filter(|p| !p.trim().is_empty()) {
        cmd.arg(proj);
    }
    cmd.spawn()
        .map_err(|e| format!("Mise à jour installée, mais échec du redémarrage : {e}"))?;

    app.exit(0);
    Ok(())
}

#[cfg(target_os = "macos")]
fn apply_platform_update(
    app: &AppHandle,
    target_app: &Path,
    temp_zip: &Path,
    project_path: Option<&str>,
) -> Result<(), String> {
    let parent_dir = target_app
        .parent()
        .ok_or_else(|| "Répertoire parent de l'application introuvable.".to_string())?;
    let extract_dir = parent_dir.join(format!(".ia-studio-extract-{}", std::process::id()));
    let backup_app = parent_dir.join(format!(".ia-studio-backup-{}.app", std::process::id()));

    if extract_dir.exists() {
        let _ = fs::remove_dir_all(&extract_dir);
    }
    fs::create_dir_all(&extract_dir)
        .map_err(|e| format!("Impossible de créer le dossier d'extraction : {e}"))?;

    let status = Command::new("ditto")
        .args([
            "-x",
            "-k",
            temp_zip.to_string_lossy().as_ref(),
            extract_dir.to_string_lossy().as_ref(),
        ])
        .status()
        .map_err(|e| format!("Impossible d'exécuter ditto : {e}"))?;

    let _ = fs::remove_file(temp_zip);

    if !status.success() {
        let _ = fs::remove_dir_all(&extract_dir);
        return Err("Échec de l'extraction de l'archive macOS.".to_string());
    }

    let extracted_app = fs::read_dir(&extract_dir)
        .map_err(|e| format!("Erreur lecture dossier extrait : {e}"))?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .find(|p| p.extension().and_then(|s| s.to_str()) == Some("app"))
        .ok_or_else(|| "Aucun bundle .app trouvé dans l'archive téléchargée.".to_string())?;

    if !extracted_app.join("Contents").join("MacOS").is_dir() {
        let _ = fs::remove_dir_all(&extract_dir);
        return Err("Structure Contents/MacOS invalide dans la mise à jour.".to_string());
    }

    if backup_app.exists() {
        let _ = fs::remove_dir_all(&backup_app);
    }

    fs::rename(target_app, &backup_app).map_err(|e| {
        let _ = fs::remove_dir_all(&extract_dir);
        format!("Impossible de sauvegarder l'ancienne version : {e}")
    })?;

    if let Err(e) = fs::rename(&extracted_app, target_app) {
        let _ = fs::rename(&backup_app, target_app);
        let _ = fs::remove_dir_all(&extract_dir);
        return Err(format!("Impossible d'installer la nouvelle version : {e}"));
    }

    let _ = fs::remove_dir_all(&backup_app);
    let _ = fs::remove_dir_all(&extract_dir);

    let target_str = target_app.to_string_lossy().to_string();
    let mut cmd = Command::new("sh");
    if let Some(proj) = project_path.filter(|p| !p.trim().is_empty()) {
        cmd.args([
            "-c",
            "sleep 1; open -n \"$1\" --args \"$2\"",
            "_",
            &target_str,
            proj,
        ]);
    } else {
        cmd.args(["-c", "sleep 1; open -n \"$1\"", "_", &target_str]);
    }
    cmd.spawn()
        .map_err(|e| format!("Mise à jour installée, mais échec du redémarrage : {e}"))?;

    app.exit(0);
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn apply_platform_update(
    _app: &AppHandle,
    _target_path: &Path,
    temp_file: &Path,
    _project_path: Option<&str>,
) -> Result<(), String> {
    let _ = fs::remove_file(temp_file);
    Err("L'auto-mise à jour portable n'est prise en charge que sur Windows et macOS.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_manifest_and_compares_semver() {
        let raw = r###"{
          "version": "1.4.0",
          "notes": "## Nouveautés\n- Export natif",
          "platforms": {
            "windows-x86_64": {
              "url": "https://github.com/Pi0up/ai-studio/releases/download/v1.4.0/app.exe",
              "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              "size": 10485760
            }
          }
        }"###;
        let parsed: UpdateManifest = serde_json::from_str(raw).unwrap();
        assert_eq!(parsed.version, "1.4.0");
        assert!(is_newer_version("1.3.0", &parsed.version).unwrap());
        assert!(!is_newer_version("1.4.0", "1.4.0").unwrap());
        assert!(!is_newer_version("1.5.0", "1.4.0").unwrap());
        assert!(is_newer_version("1.3.0", "v1.4.0").unwrap());
    }

    #[test]
    fn validates_allowed_download_urls() {
        assert!(validate_download_url(
            "https://github.com/Pi0up/ai-studio/releases/download/v1.4.0/app.exe"
        )
        .is_ok());
        assert!(validate_download_url(
            "https://objects.githubusercontent.com/github-production-release-asset/foo"
        )
        .is_ok());
        assert!(validate_download_url(
            "http://github.com/Pi0up/ai-studio/releases/download/v1.4.0/app.exe"
        )
        .is_err());
        assert!(validate_download_url("https://evil.example.com/app.exe").is_err());
    }

    #[test]
    fn verifies_sha256_integrity() {
        let payload = b"hello ai-studio";
        let expected = "95cb860cb0ef01d07407f95a939a4094e877e1b18259f473f28eb6f99f62f262";
        // Calculons dynamiquement pour vérifier la logique exacte + un cas faux
        let mut hasher = Sha256::new();
        hasher.update(payload);
        let actual = hex::encode(hasher.finalize());
        assert!(verify_sha256_bytes(payload, &actual.to_uppercase()));
        assert!(!verify_sha256_bytes(payload, expected));
        assert!(!verify_sha256_bytes(payload, "short"));
    }
}
