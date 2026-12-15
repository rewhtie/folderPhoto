use std::{
    collections::HashSet,
    fs,
    path::{Component, Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::{
    commands::image_library::{ImageAsset, ScanImagesResult},
    state::AppState,
};

const IMAGE_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp"];
const MAX_FILE_NAME_CHARS: usize = 120;

fn is_image_file(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    IMAGE_EXTENSIONS.contains(&extension.as_str())
}

/// 类型总结图的素材文件夹按子目录分类（例如 碎片/联机/2622380.jpg），
/// 文件名不固定为 Steam librarycache 的那些资源前缀，所以这里只按扩展名过滤。
fn app_id_from_relative_path(relative: &Path) -> String {
    if let Some(name) = relative.file_name().and_then(|value| value.to_str()) {
        let stem = Path::new(name)
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or_default();
        if !stem.is_empty() && stem.chars().all(|character| character.is_ascii_digit()) {
            return stem.to_string();
        }
    }
    relative
        .components()
        .filter_map(|component| match component {
            Component::Normal(value) => value.to_str(),
            _ => None,
        })
        .find(|segment| {
            !segment.is_empty() && segment.chars().all(|character| character.is_ascii_digit())
        })
        .map(str::to_string)
        .unwrap_or_default()
}

fn folder_image_asset(
    root: &Path,
    canonical_path: &Path,
    metadata: &fs::Metadata,
) -> Result<ImageAsset, String> {
    let relative = canonical_path
        .strip_prefix(root)
        .map_err(|_| "无法计算图片相对路径".to_string())?;
    let components = relative
        .components()
        .filter_map(|component| match component {
            Component::Normal(value) => Some(value.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect::<Vec<_>>();
    let group_name = if components.len() > 1 {
        components[0].clone()
    } else {
        String::new()
    };
    let name = components.last().cloned().unwrap_or_default();
    let extension = canonical_path
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy().to_ascii_lowercase()))
        .unwrap_or_default();

    Ok(ImageAsset {
        name,
        absolute_path: canonical_path.to_string_lossy().into_owned(),
        file_url: String::new(),
        extension,
        size_bytes: metadata.len(),
        relative_path: relative.to_string_lossy().into_owned(),
        group_name,
        app_id: app_id_from_relative_path(relative),
        app_name: String::new(),
    })
}

fn collect_folder_images(
    root: &Path,
    current: &Path,
    visited: &mut HashSet<PathBuf>,
    images: &mut Vec<ImageAsset>,
) -> Result<(), String> {
    let current = current
        .canonicalize()
        .map_err(|_| "无法读取目录，请检查权限".to_string())?;
    if !current.starts_with(root) || !visited.insert(current.clone()) {
        return Ok(());
    }
    let mut entries = fs::read_dir(&current)
        .map_err(|_| "无法读取目录，请检查权限".to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| "无法读取目录，请检查权限".to_string())?;
    entries.sort_by_key(|entry| entry.file_name().to_string_lossy().into_owned());

    for entry in entries {
        let path = entry.path();
        let metadata = entry
            .metadata()
            .map_err(|_| "无法读取目录，请检查权限".to_string())?;
        if metadata.is_dir() {
            collect_folder_images(root, &path, visited, images)?;
            continue;
        }
        if !metadata.is_file() || !is_image_file(&path) {
            continue;
        }
        let canonical_path = path
            .canonicalize()
            .map_err(|_| "无法读取目录，请检查权限".to_string())?;
        if !canonical_path.starts_with(root) {
            continue;
        }
        images.push(folder_image_asset(root, &canonical_path, &metadata)?);
    }
    Ok(())
}

/// 扫描任意「类型总结图」图片文件夹：子目录名作为分组，纯数字文件名作为 AppID。
/// 不做 librarycache 资源前缀过滤，也不改写最近 librarycache 记录。
#[tauri::command]
pub async fn scan_image_folder(
    state: State<'_, AppState>,
    directory_path: String,
) -> Result<ScanImagesResult, String> {
    let trimmed = directory_path.trim();
    if trimmed.is_empty() {
        return Err("请输入目录路径".to_string());
    }
    let requested = PathBuf::from(trimmed);
    if !requested.exists() {
        return Err("目录不存在".to_string());
    }
    if !requested.is_dir() {
        return Err("路径不是文件夹".to_string());
    }
    let root = requested
        .canonicalize()
        .map_err(|_| "无法读取目录，请检查权限".to_string())?;
    let mut images = Vec::new();
    let mut visited = HashSet::new();
    collect_folder_images(&root, &root, &mut visited, &mut images)?;
    state.image_access().authorize_root(&root)?;
    images.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));
    Ok(ScanImagesResult { images })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SummaryImageFile {
    /// 导出文件名（可带 .png 后缀；非法字符会被替换）。
    pub name: String,
    /// 图片二进制数据的 base64（可带 data:image/png;base64, 前缀）。
    pub data_base64: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSummaryImagesResult {
    pub saved: usize,
    pub failed: Vec<String>,
}

fn base64_value(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let trimmed = input.trim();
    let payload = trimmed
        .strip_prefix("data:")
        .and_then(|rest| rest.split_once(',').map(|(_, data)| data))
        .unwrap_or(trimmed);
    let mut output = Vec::with_capacity(payload.len() / 4 * 3);
    let mut buffer = 0_u32;
    let mut bits = 0_u32;
    for byte in payload.bytes() {
        if byte == b'=' || byte.is_ascii_whitespace() {
            continue;
        }
        let Some(value) = base64_value(byte) else {
            return Err("图片数据不是有效的 base64".to_string());
        };
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push((buffer >> bits) as u8);
            buffer &= (1 << bits) - 1;
        }
    }
    if output.is_empty() {
        return Err("图片数据为空".to_string());
    }
    Ok(output)
}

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

/// 把类型名/文件名清洗成安全的 .png 文件名，避免路径穿越与 Windows 保留名。
fn safe_png_name(value: &str) -> String {
    let trimmed = value.trim();
    let base = if trimmed.to_ascii_lowercase().ends_with(".png") {
        &trimmed[..trimmed.len() - 4]
    } else {
        trimmed
    };
    let sanitized = base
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
        .trim()
        .to_string();
    let truncated: String = sanitized.chars().take(MAX_FILE_NAME_CHARS).collect();
    sanitized = truncated.trim_end_matches('.').trim().to_string();
    if sanitized.is_empty() || matches!(sanitized.as_str(), "." | "..") {
        sanitized = "type-summary".to_string();
    }
    if is_windows_device_name(&sanitized) {
        sanitized.push('_');
    }
    format!("{sanitized}.png")
}

fn write_summary_images(
    target_directory: &Path,
    files: &[SummaryImageFile],
) -> SaveSummaryImagesResult {
    let mut saved = 0;
    let mut failed = Vec::new();
    for file in files {
        let name = safe_png_name(&file.name);
        match decode_base64(&file.data_base64) {
            Ok(bytes) => match fs::write(target_directory.join(&name), bytes) {
                Ok(_) => saved += 1,
                Err(_) => failed.push(file.name.clone()),
            },
            Err(_) => failed.push(file.name.clone()),
        }
    }
    SaveSummaryImagesResult { saved, failed }
}

/// 把前端渲染好的多张类型总结图 PNG 一次写入已授权的导出目录。
#[tauri::command]
pub fn save_summary_images(
    state: State<'_, AppState>,
    target_directory: String,
    files: Vec<SummaryImageFile>,
) -> Result<SaveSummaryImagesResult, String> {
    let target = state.authorized_export_directory(Path::new(&target_directory))?;
    Ok(write_summary_images(&target, &files))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn decodes_plain_and_data_url_base64() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(
            decode_base64("data:image/png;base64,aGVsbG8=").unwrap(),
            b"hello",
        );
        assert_eq!(decode_base64("aGVs bG8=").unwrap(), b"hello");
        assert!(decode_base64("***").is_err());
        assert!(decode_base64("").is_err());
    }

    #[test]
    fn sanitizes_png_file_names() {
        assert_eq!(safe_png_name("01-联机游戏"), "01-联机游戏.png");
        assert_eq!(safe_png_name("03-肉鸽 / 卡牌游戏.png"), "03-肉鸽 _ 卡牌游戏.png");
        assert_eq!(safe_png_name(".."), "type-summary.png");
        assert_eq!(safe_png_name("CON"), "CON_.png");
        assert_eq!(safe_png_name("   "), "type-summary.png");
    }

    #[test]
    fn writes_images_and_reports_failures() {
        let temp = tempdir().unwrap();
        let result = write_summary_images(
            temp.path(),
            &[
                SummaryImageFile {
                    name: "01-联机游戏".to_string(),
                    data_base64: "aGVsbG8=".to_string(),
                },
                SummaryImageFile {
                    name: "02-bad".to_string(),
                    data_base64: "not base64 ***".to_string(),
                },
            ],
        );
        assert_eq!(result.saved, 1);
        assert_eq!(result.failed, vec!["02-bad".to_string()]);
        assert_eq!(fs::read(temp.path().join("01-联机游戏.png")).unwrap(), b"hello");
    }

    #[test]
    fn scans_folders_grouping_by_sub_directory_and_app_id() {
        let temp = tempdir().unwrap();
        let root = temp.path();
        fs::create_dir_all(root.join("联机")).unwrap();
        fs::create_dir_all(root.join("galgame")).unwrap();
        fs::write(root.join("联机").join("2622380.jpg"), b"a").unwrap();
        fs::write(root.join("galgame").join("79b796e240e8fe4baf0061fc155bd741.jpg"), b"b").unwrap();
        fs::write(root.join("galgame").join("notes.txt"), b"c").unwrap();
        fs::write(root.join("root-cover.jpg"), b"d").unwrap();

        let canonical_root = root.canonicalize().unwrap();
        let mut images = Vec::new();
        let mut visited = HashSet::new();
        collect_folder_images(&canonical_root, &canonical_root, &mut visited, &mut images).unwrap();
        images.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));

        let relative_paths = images
            .iter()
            .map(|image| {
                let path = Path::new(&image.relative_path);
                path.components()
                    .filter_map(|component| match component {
                        Component::Normal(value) => Some(value.to_string_lossy().into_owned()),
                        _ => None,
                    })
                    .collect::<Vec<_>>()
                    .join("/")
            })
            .collect::<Vec<_>>();
        assert_eq!(
            relative_paths,
            vec![
                "galgame/79b796e240e8fe4baf0061fc155bd741.jpg",
                "root-cover.jpg",
                "联机/2622380.jpg",
            ]
        );

        let online = images
            .iter()
            .find(|image| image.name == "2622380.jpg")
            .unwrap();
        assert_eq!(online.group_name, "联机");
        assert_eq!(online.app_id, "2622380");

        let hash_cover = images
            .iter()
            .find(|image| image.name.starts_with("79b796"))
            .unwrap();
        assert_eq!(hash_cover.group_name, "galgame");
        assert_eq!(hash_cover.app_id, "");

        let root_cover = images
            .iter()
            .find(|image| image.name == "root-cover.jpg")
            .unwrap();
        assert_eq!(root_cover.group_name, "");
        assert_eq!(root_cover.app_id, "");
    }
}
