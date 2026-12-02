use super::MAX_MARKDOWN_BYTES;
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Component, Path},
};

const SAVE_FAILED: &str = "webpage_save_failed";

fn save(root: &Path, names: &[String], markdown: &str) -> Result<String, &'static str> {
    let (file, folders) = names.split_last().ok_or(SAVE_FAILED)?;
    if !root.is_absolute()
        || names.len() > 13
        || !file.ends_with(".md")
        || markdown.len() > MAX_MARKDOWN_BYTES
        || markdown.trim().is_empty()
        || names.iter().any(|name| {
            !matches!(
                Path::new(name).components().next(),
                Some(Component::Normal(_))
            ) || name.len() > 248
                || name.ends_with([' ', '.'])
                || name
                    .chars()
                    .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        })
    {
        return Err(SAVE_FAILED);
    }

    let mut directory = root.canonicalize().map_err(|_| SAVE_FAILED)?;
    for name in folders {
        let next = directory.join(name);
        if let Err(error) = fs::create_dir(&next) {
            if error.kind() != ErrorKind::AlreadyExists {
                return Err(SAVE_FAILED);
            }
        }
        let meta = fs::symlink_metadata(&next).map_err(|_| SAVE_FAILED)?;
        if !meta.is_dir()
            || meta.is_symlink()
            || next.canonicalize().map_err(|_| SAVE_FAILED)? != next
        {
            return Err(SAVE_FAILED);
        }
        directory = next;
    }

    let mut temporary = tempfile::NamedTempFile::new_in(&directory).map_err(|_| SAVE_FAILED)?;
    temporary
        .write_all(markdown.as_bytes())
        .map_err(|_| SAVE_FAILED)?;
    let stem = file.strip_suffix(".md").ok_or(SAVE_FAILED)?;
    for index in 1..=1000 {
        let name = if index == 1 {
            file.clone()
        } else {
            format!("{stem} ({index}).md")
        };
        match temporary.persist_noclobber(directory.join(&name)) {
            Ok(_) => {
                let mut relative = folders.join("/");
                if !relative.is_empty() {
                    relative.push('/');
                }
                relative.push_str(&name);
                return Ok(relative);
            }
            Err(error) if error.error.kind() == ErrorKind::AlreadyExists => temporary = error.file,
            Err(_) => return Err(SAVE_FAILED),
        }
    }
    Err(SAVE_FAILED)
}

#[tauri::command]
pub async fn save_webpage_import(
    root: String,
    names: Vec<String>,
    markdown: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || save(Path::new(&root), &names, &markdown))
        .await
        .map_err(|_| SAVE_FAILED.to_owned())?
        .map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 网页整篇保存到菜单目录但不覆盖已有文件() {
        let root = tempfile::tempdir().unwrap();
        let names = ["预定 API".into(), "价格查询.md".into()];
        assert_eq!(
            save(root.path(), &names, "旧内容"),
            Ok("预定 API/价格查询.md".into())
        );
        let text = "# 价格查询\n\n## 最低价\n\n## 实时价";
        assert_eq!(
            save(root.path(), &names, text),
            Ok("预定 API/价格查询 (2).md".into())
        );
        assert_eq!(
            fs::read_to_string(root.path().join("预定 API/价格查询.md")).unwrap(),
            "旧内容"
        );
        assert_eq!(
            fs::read_to_string(root.path().join("预定 API/价格查询 (2).md")).unwrap(),
            text
        );
    }

    #[test]
    fn 拒绝跨目录文件名() {
        let root = tempfile::tempdir().unwrap();
        for name in ["..", "../other", "..\\other", "C:other", "."] {
            assert_eq!(
                save(root.path(), &[name.into(), "page.md".into()], "正文"),
                Err(SAVE_FAILED)
            );
        }
    }
}
