use std::{
    collections::HashSet,
    fs,
    path::{Component, Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct ExportImage {
    pub path: String,
    /// 导出文件名（不含扩展名）。由前端按游戏名 + 资源类型拼好，空值时退回 AppID 命名。
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub copied: usize,
    pub skipped: usize,
    pub failed: Vec<String>,
}

/// 文件名里游戏名的最长保留字符数，避免超长名字导致复制失败。
const MAX_NAME_CHARS: usize = 80;

fn is_windows_device_name(value: &str) -> bool {
    let base = value.split('.').next().unwrap_or(value);
    let upper = base.to_ascii_uppercase();
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || upper
            .strip_prefix("COM")
            .or_else(|| upper.strip_prefix("LPT"))
            .is_some_and(|suffix| {
                matches!(suffix, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9")
            })
}

fn safe_name_component(value: &str) -> String {
    let sanitized = value
        .chars()
        .map(|character| {
            if character.is_control()
                || matches!(
                    character,
                    '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
                )
            {
                '_'
            } else {
                character
            }
        })
        .collect::<String>();
    let mut sanitized = sanitized
        .trim()
        .trim_end_matches('.')
        .trim_end()
        .to_string();
    if sanitized.is_empty() || matches!(sanitized.as_str(), "." | "..") {
        return "image".to_string();
    }
    if is_windows_device_name(&sanitized) {
        if let Some(dot) = sanitized.find('.') {
            sanitized.insert(dot, '_');
        } else {
            sanitized.push('_');
        }
    }
    sanitized
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{value}"))
        .unwrap_or_default()
}

fn app_id_of(path: &Path) -> Option<String> {
    path.components()
        .filter_map(|component| match component {
            Component::Normal(value) => value.to_str(),
            _ => None,
        })
        .find(|segment| {
            !segment.is_empty() && segment.chars().all(|character| character.is_ascii_digit())
        })
        .map(str::to_string)
}

/// 有游戏名就用游戏名命名，导出目录里不用再对着 AppID 猜是哪款游戏；
/// 没有名字（例如非 Steam 目录里的图片）时保持原来的 AppID / 文件夹名兜底。
fn export_name_for(path: &Path, display_name: &str) -> String {
    let extension = extension_of(path);
    let trimmed = display_name.trim();

    if !trimmed.is_empty() {
        let base = safe_name_component(trimmed);
        let truncated: String = base.chars().take(MAX_NAME_CHARS).collect();
        let truncated = truncated.trim_end_matches('.').trim_end();
        if !truncated.is_empty() {
            return format!("{truncated}{extension}");
        }
    }

    let fallback = app_id_of(path)
        .or_else(|| {
            path.parent()
                .and_then(Path::file_name)
                .and_then(|value| value.to_str())
                .map(safe_name_component)
        })
        .unwrap_or_else(|| "image".to_string());
    format!("{fallback}{extension}")
}

fn unique_name(file_name: String, used: &mut HashSet<String>) -> String {
    if used.insert(file_name.clone()) {
        return file_name;
    }
    let path = Path::new(&file_name);
    let base = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("image");
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{value}"))
        .unwrap_or_default();
    let mut counter = 1;
    loop {
        let candidate = format!("{base}_{counter}{extension}");
        if used.insert(candidate.clone()) {
            return candidate;
        }
        counter += 1;
    }
}

struct ExportSource {
    original: String,
    display_name: String,
    path: PathBuf,
}

fn copy_authorized_images(target_directory: &Path, sources: &[ExportSource]) -> ExportResult {
    let mut result = ExportResult {
        copied: 0,
        skipped: 0,
        failed: Vec::new(),
    };
    let mut used_names = HashSet::new();

    for source in sources {
        let destination = target_directory.join(unique_name(
            export_name_for(&source.path, &source.display_name),
            &mut used_names,
        ));
        if destination.exists() {
            result.skipped += 1;
            continue;
        }
        match fs::copy(&source.path, destination) {
            Ok(_) => result.copied += 1,
            Err(_) => result.failed.push(source.original.clone()),
        }
    }
    result
}

#[tauri::command]
pub async fn choose_export_directory(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let selected = app
        .dialog()
        .file()
        .set_title("选择导出目录")
        .blocking_pick_folder();
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected
        .into_path()
        .map_err(|_| "无法读取所选导出目录".to_string())?;
    let canonical = state.authorize_export_directory(&path)?;
    Ok(Some(canonical.to_string_lossy().into_owned()))
}

#[tauri::command]
pub fn export_images(
    state: State<'_, AppState>,
    target_directory: String,
    images: Vec<ExportImage>,
) -> Result<ExportResult, String> {
    let target = state.authorized_export_directory(Path::new(&target_directory))?;
    let sources = images
        .into_iter()
        .map(|image| {
            state
                .image_access()
                .authorized_file(Path::new(&image.path))
                .map(|canonical| ExportSource {
                    original: image.path,
                    display_name: image.name,
                    path: canonical,
                })
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok(copy_authorized_images(&target, &sources))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn source(original: &Path, display_name: &str) -> ExportSource {
        ExportSource {
            original: original.to_string_lossy().into_owned(),
            display_name: display_name.to_string(),
            path: original.to_path_buf(),
        }
    }

    #[test]
    fn names_files_after_the_game_and_numbers_duplicates() {
        let mut used = HashSet::new();
        let first = unique_name(
            export_name_for(Path::new(r"C:\Steam\10\library_hero.jpg"), "传送门 2_背景"),
            &mut used,
        );
        let second = unique_name(
            export_name_for(Path::new(r"C:\Steam\10\library_600x900.jpg"), "传送门 2_背景"),
            &mut used,
        );
        assert_eq!(first, "传送门 2_背景.jpg");
        assert_eq!(second, "传送门 2_背景_1.jpg");
    }

    #[test]
    fn falls_back_to_app_id_when_no_name_is_given() {
        let mut used = HashSet::new();
        let first = unique_name(
            export_name_for(Path::new(r"C:\Steam\10\library_hero.jpg"), ""),
            &mut used,
        );
        let second = unique_name(
            export_name_for(Path::new(r"D:\Other\10\library_hero.jpg"), "   "),
            &mut used,
        );
        assert_eq!(first, "10.jpg");
        assert_eq!(second, "10_1.jpg");
    }

    #[test]
    fn falls_back_to_parent_name_when_no_app_id_exists() {
        assert_eq!(
            export_name_for(Path::new(r"C:\Images\Portal\cover.png"), ""),
            "Portal.png",
        );
    }

    #[test]
    fn sanitizes_reserved_characters_and_device_names_in_game_names() {
        assert_eq!(
            export_name_for(Path::new(r"C:\Steam\10\header.jpg"), "A/B: C?"),
            "A_B_ C_.jpg",
        );
        assert_eq!(
            export_name_for(Path::new(r"C:\Steam\10\header.jpg"), "CON"),
            "CON_.jpg",
        );
    }

    #[test]
    fn truncates_over_long_game_names() {
        let name = "长".repeat(200);
        let exported = export_name_for(Path::new(r"C:\Steam\10\header.jpg"), &name);
        assert_eq!(exported.chars().count(), MAX_NAME_CHARS + 4);
        assert!(exported.ends_with(".jpg"));
    }

    #[test]
    fn sanitizes_windows_reserved_fallback_names() {
        assert_eq!(safe_name_component("CON"), "CON_");
        assert_eq!(safe_name_component(".."), "image");
    }

    #[test]
    fn skips_existing_destination_without_overwriting_it() {
        let temp = tempdir().unwrap();
        let file = temp.path().join("source").join("10").join("cover.jpg");
        let target = temp.path().join("target");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::create_dir_all(&target).unwrap();
        fs::write(&file, b"new").unwrap();
        fs::write(target.join("Hades.jpg"), b"old").unwrap();

        let result = copy_authorized_images(&target, &[source(&file, "Hades")]);

        assert_eq!(result.copied, 0);
        assert_eq!(result.skipped, 1);
        assert!(result.failed.is_empty());
        assert_eq!(fs::read(target.join("Hades.jpg")).unwrap(), b"old");
    }

    #[test]
    fn one_copy_failure_does_not_stop_later_files() {
        let temp = tempdir().unwrap();
        let missing = temp.path().join("10").join("missing.jpg");
        let valid = temp.path().join("20").join("cover.jpg");
        let target = temp.path().join("target");
        fs::create_dir_all(valid.parent().unwrap()).unwrap();
        fs::create_dir_all(&target).unwrap();
        fs::write(&valid, b"image").unwrap();

        let result = copy_authorized_images(
            &target,
            &[source(&missing, "缺失游戏"), source(&valid, "有效游戏")],
        );

        assert_eq!(result.copied, 1);
        assert_eq!(result.skipped, 0);
        assert_eq!(result.failed, vec![missing.to_string_lossy().into_owned()]);
        assert_eq!(fs::read(target.join("有效游戏.jpg")).unwrap(), b"image");
    }
}
