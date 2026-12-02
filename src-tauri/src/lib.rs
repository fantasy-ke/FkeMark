// FkeMark 应用模块声明
mod document_import;
mod file_system;
mod jump_list;
mod markdown;
mod session;
mod settings;
mod updater;

use settings::AppSettings;

use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::Emitter;

// Manager trait 提供 get_webview_window / emit 等方法
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

// ── 系统“打开方式”参数解析 ──
const OPEN_FILES_EVENT: &str = "app://open-files";
const LOG_FILE_STEM: &str = "FkeMark";

fn app_install_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(Path::to_path_buf))
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."))
}

fn collect_open_file_paths<I>(args: I, cwd: &Path) -> Vec<String>
where
    I: IntoIterator<Item = String>,
{
    let mut seen = HashSet::new();

    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .filter_map(|arg| {
            let path = PathBuf::from(arg);
            let absolute = if path.is_absolute() {
                path
            } else {
                cwd.join(path)
            };
            let extension = absolute.extension()?.to_str()?;
            if !matches!(extension.to_ascii_lowercase().as_str(), "md" | "markdown")
                || !absolute.is_file()
            {
                return None;
            }

            let normalized = absolute.canonicalize().unwrap_or(absolute);
            seen.insert(normalized.clone())
                .then(|| normalized.to_string_lossy().into_owned())
        })
        .collect()
}

#[tauri::command]
fn sync_recent_folders(folders: Vec<jump_list::RecentFolder>) -> Result<(), String> {
    jump_list::save_recent_folders(folders)
}

#[tauri::command]
fn get_startup_open_folder(window: tauri::WebviewWindow) -> Option<String> {
    if window.label() != "main" {
        return None;
    }
    jump_list::startup_open_folder()
}

#[tauri::command]
fn get_startup_open_files(window: tauri::WebviewWindow) -> Vec<String> {
    if window.label() != "main" {
        return Vec::new();
    }

    let cwd = std::env::current_dir().unwrap_or_default();
    collect_open_file_paths(std::env::args(), &cwd)
}

#[cfg(test)]
mod open_file_tests {
    use super::collect_open_file_paths;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn 仅提取存在的_markdown_文件并去重() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "fkemark-open-files-{}-{unique}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        let markdown = dir.join("目标文件.MD");
        let image = dir.join("忽略.png");
        fs::write(&markdown, "# test").unwrap();
        fs::write(&image, b"test").unwrap();

        let paths = collect_open_file_paths(
            vec![
                "fkemark.exe".into(),
                "--flag".into(),
                "目标文件.MD".into(),
                "忽略.png".into(),
                "不存在.md".into(),
                "目标文件.MD".into(),
            ],
            &dir,
        );

        assert_eq!(
            paths,
            vec![markdown
                .canonicalize()
                .unwrap()
                .to_string_lossy()
                .into_owned()]
        );
        fs::remove_dir_all(dir).unwrap();
    }
}

// 读取文件
#[tauri::command]
fn read_file_command(path: String) -> Result<String, String> {
    file_system::read_file(&path)
}

#[tauri::command]
fn read_binary_file(path: String) -> Result<Vec<u8>, String> {
    file_system::read_binary_file(&path)
}

// 写入文件
#[tauri::command]
async fn write_file_command(
    path: String,
    content: String,
    snapshot_limit: Option<usize>,
) -> Result<file_system::FileWriteMetrics, String> {
    let cache_path = path.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        file_system::write_file_with_snapshot(&path, content.as_bytes(), snapshot_limit)
    })
    .await
    .map_err(|error| format!("保存任务执行失败: {error}"))?;
    // 保存成功后让搜索索引丢弃该文件的缓存，避免修改时间精度不足时读到旧内容。
    if result.is_ok() {
        file_system::invalidate_path(std::path::Path::new(&cache_path));
    }
    result
}

#[tauri::command]
fn create_version_snapshot(
    path: String,
    content: String,
    snapshot_limit: Option<usize>,
) -> Result<file_system::VersionSnapshot, String> {
    file_system::create_snapshot(&path, &content, snapshot_limit)
}

#[tauri::command]
fn list_version_snapshots(path: String) -> Result<Vec<file_system::VersionSnapshot>, String> {
    file_system::list_snapshots(&path)
}

#[tauri::command]
fn read_version_snapshot(path: String, snapshot_id: String) -> Result<String, String> {
    file_system::read_snapshot(&path, &snapshot_id)
}

// 获取文件信息
#[tauri::command]
fn get_file_info(path: String) -> Result<file_system::FileMetadata, String> {
    file_system::get_file_info(&path)
}

// 在系统文件管理器中显示文件或文件夹
#[tauri::command]
fn reveal_in_file_manager(file_path: String) -> Result<(), String> {
    file_system::reveal_in_file_manager(&file_path)
}

#[tauri::command]
fn open_system_terminal(directory: Option<String>) -> Result<(), String> {
    file_system::open_system_terminal(directory.as_deref())
}

#[tauri::command]
fn rename_path(path: String, new_name: String) -> Result<String, String> {
    file_system::rename_path(&path, &new_name)
}

#[tauri::command]
fn duplicate_path(path: String) -> Result<String, String> {
    file_system::duplicate_path(&path)
}

// 列出目录
#[tauri::command]
fn list_directory(path: String) -> Result<Vec<file_system::FileEntry>, String> {
    file_system::list_directory(&path)
}

// 递归扫描目录（返回文件树，只含 .md 文件）
#[tauri::command]
fn scan_directory(path: String) -> Result<Vec<file_system::FileTreeNode>, String> {
    file_system::scan_directory(&path)
}

// 复制图片资源到文档同级 assets 目录
#[tauri::command]
fn copy_asset_to_assets(src: String, doc_dir: String) -> Result<String, String> {
    file_system::copy_asset_to_assets(&src, &doc_dir)
}

// 获取设置
#[tauri::command]
fn get_settings() -> Result<AppSettings, String> {
    settings::load_settings()
}

// 保存设置
#[tauri::command]
fn save_settings(settings: AppSettings) -> Result<(), String> {
    settings::save_settings(&settings)
}

// 读取启动会话（上次打开的文件夹与标签页）
#[tauri::command]
fn load_session_state() -> Result<Option<session::SessionState>, String> {
    session::load_session_state()
}

// 保存启动会话
#[tauri::command]
fn save_session_state(session: session::SessionState) -> Result<(), String> {
    session::save_session_state(session)
}

// 清除启动会话
#[tauri::command]
fn clear_session_state() -> Result<(), String> {
    session::clear_session_state()
}

// 枚举本机已安装字体家族（用于字体切换）
#[tauri::command]
fn get_system_fonts() -> Result<Vec<String>, String> {
    font_kit::source::SystemSource::new()
        .all_families()
        .map_err(|e| e.to_string())
}

// 获取当前应用版本号（从 Cargo.toml 编译时注入）
#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

// 全文搜索：在指定目录中搜索可读文本文件内容
#[tauri::command]
async fn search_in_files(
    dir_path: String,
    query: String,
    case_sensitive: bool,
    use_regex: bool,
    whole_word: bool,
) -> Result<file_system::SearchResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        file_system::search_in_files(&dir_path, &query, case_sensitive, use_regex, whole_word)
    })
    .await
    .map_err(|error| format!("全文搜索任务执行失败: {error}"))?
}

// 在指定目录中的文本文件执行批量替换。
#[tauri::command]
async fn replace_in_files_command(
    dir_path: String,
    query: String,
    replacement: String,
    case_sensitive: bool,
    use_regex: bool,
    whole_word: bool,
    snapshot_limit: usize,
) -> Result<file_system::ReplaceResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        file_system::replace_in_files(
            &dir_path,
            &query,
            &replacement,
            case_sensitive,
            use_regex,
            whole_word,
            snapshot_limit,
        )
    })
    .await
    .map_err(|error| format!("批量替换任务执行失败: {error}"))?
}
// 将当前文档通过 WebDAV PUT 推送到指定远端文件。
#[tauri::command]
async fn push_webdav_file(
    url: String,
    username: String,
    password: String,
    content: String,
) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|error| format!("创建 WebDAV 客户端失败: {error}"))?;
    let mut request = client
        .put(url)
        .header(
            reqwest::header::CONTENT_TYPE,
            "text/markdown; charset=utf-8",
        )
        .body(content);
    if !username.trim().is_empty() {
        request = request.basic_auth(username, Some(password));
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("WebDAV 请求失败: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("WebDAV 返回 HTTP {}", response.status()));
    }
    Ok(())
}

// ── 回收站（软删除）──
#[tauri::command]
fn move_to_trash(file_path: String) -> Result<(), String> {
    file_system::move_to_trash(&file_path)
}

#[tauri::command]
fn list_trash() -> Result<Vec<file_system::TrashItem>, String> {
    file_system::list_trash()
}

#[tauri::command]
fn restore_from_trash(trash_path: String, restore_path: String) -> Result<(), String> {
    file_system::restore_from_trash(&trash_path, &restore_path)
}

#[tauri::command]
fn purge_from_trash(trash_path: String) -> Result<(), String> {
    file_system::purge_from_trash(&trash_path)
}

#[tauri::command]
fn empty_trash() -> Result<(), String> {
    file_system::empty_trash()
}

// ── 图片管理 ──
#[tauri::command]
fn rename_image_asset(source_path: String, new_name: String) -> Result<String, String> {
    file_system::rename_image_asset(&source_path, &new_name)
}

#[tauri::command]
fn export_image_asset(
    source_path: String,
    destination_dir: String,
    file_name: String,
) -> Result<String, String> {
    file_system::export_image_asset(&source_path, &destination_dir, &file_name)
}

#[tauri::command]
fn write_exported_image(
    destination_dir: String,
    file_name: String,
    data: Vec<u8>,
) -> Result<String, String> {
    file_system::write_exported_image(&destination_dir, &file_name, data)
}

// ── 二进制文件写入（粘贴截图自动落盘）──
#[tauri::command]
fn write_binary_file(file_path: String, data: Vec<u8>) -> Result<(), String> {
    file_system::write_binary_file(&file_path, data)
}

// ── 图片上传（分块复制 + 进度事件）──
// 将磁盘源文件复制到文档同级 assets/ 目录，分块读取并实时 emit 上传进度。
#[tauri::command]
async fn upload_asset(
    app: tauri::AppHandle,
    src: String,
    doc_dir: String,
    id: String,
) -> Result<String, String> {
    use std::path::{Path, PathBuf};
    let src_path = Path::new(&src);
    let file_name = src_path
        .file_name()
        .ok_or_else(|| "无效的源文件路径".to_string())?
        .to_string_lossy()
        .to_string();
    let assets_dir = Path::new(&doc_dir).join("assets");
    std::fs::create_dir_all(&assets_dir).map_err(|e| e.to_string())?;

    // 重名处理：存在则追加 _1 / _2 ...
    let mut dest: PathBuf = assets_dir.join(&file_name);
    if dest.exists() {
        let stem = Path::new(&file_name)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "image".to_string());
        let ext = Path::new(&file_name)
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy()))
            .unwrap_or_default();
        let mut i = 1u32;
        loop {
            let candidate = assets_dir.join(format!("{}_{}{}", stem, i, ext));
            if !candidate.exists() {
                dest = candidate;
                break;
            }
            i += 1;
        }
    }

    let total = std::fs::metadata(&src_path)
        .map_err(|e| e.to_string())?
        .len();
    let mut reader = std::fs::File::open(&src_path).map_err(|e| e.to_string())?;
    let mut writer = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
    let mut buf = [0u8; 65536];
    let mut loaded: u64 = 0;
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        loaded += n as u64;
        let _ = app.emit(
            "asset://upload-progress",
            serde_json::json!({ "id": id, "loaded": loaded, "total": total, "status": "uploading" }),
        );
    }

    let rel = format!("./assets/{}", dest.file_name().unwrap().to_string_lossy());
    let _ = app.emit(
        "asset://upload-progress",
        serde_json::json!({ "id": id, "loaded": total, "total": total, "status": "done", "src": rel }),
    );
    Ok(rel)
}

// ── 隐藏窗口至系统托盘 ──
// 使用 window 参数（调用者所在窗口）而非硬编码 "main"，
// 确保每个窗口只隐藏自身
#[tauri::command]
fn hide_to_tray(window: tauri::WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())?;
    Ok(())
}

// ── 显示窗口（从托盘恢复）──
// 使用 window 参数（调用者所在窗口），确保次窗口也能恢复自身
#[tauri::command]
fn show_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

/// 从托盘恢复应用：显示所有被隐藏的窗口，并聚焦主窗口（或任意可用窗口）。
/// 解决次窗口被 hide_to_tray 隐藏后无法通过托盘恢复的问题。
/// 1. 遍历所有窗口，show() 恢复被 hide_to_tray 隐藏的窗口
/// 2. 优先 set_focus 主窗口；主窗口不存在时聚焦最后一个窗口
fn show_app_windows(app: &tauri::AppHandle) {
    let windows = app.webview_windows();
    let mut main_win: Option<&tauri::WebviewWindow> = None;
    for (_, w) in &windows {
        let _ = w.show();
        let _ = w.unminimize();
        if w.label() == "main" {
            main_win = Some(w);
        }
    }
    // 优先聚焦主窗口
    if let Some(main) = main_win {
        let _ = main.set_focus();
    } else if let Some((_, last)) = windows.iter().last() {
        let _ = last.set_focus();
    }
}

// ── 新建一个独立窗口（与主窗口共用同一前端）──
// ⚠️ 必须为 async 命令：Tauri v2 在 Windows 上，同步命令中调用
// WebviewWindowBuilder::new().build() 会死锁 WebView2，导致新窗口白屏冻结、
// 无法关闭（官方 Issue #13092）。改为 async 后窗口在独立线程创建，避免死锁。
#[tauri::command]
async fn new_window(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri::WebviewWindowBuilder;
    let idx = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let label = format!("main-{}", idx);
    // URL 携带 win=secondary 参数，前端据此跳过更新检查等主窗口专属逻辑，
    // 避免新窗口重复发起网络请求与全局副作用，减少初始化负担
    WebviewWindowBuilder::new(
        &app_handle,
        &label,
        tauri::WebviewUrl::App("index.html?win=secondary".into()),
    )
    .title("FkeMark")
    .inner_size(1200.0, 800.0)
    .min_inner_size(800.0, 600.0)
    .resizable(true)
    .decorations(false)
    // 与主窗口配置保持一致：transparent
    .transparent(true)
    .center()
    // 窗口创建时不可见，前端渲染完成后由前端调用 show() 显示，
    // 避免 index.html 的 splash 启动画面在新窗口中短暂可见造成闪烁
    .visible(false)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

// ── 使用配置文件新建窗口 ──
// 接受一个 JSON 配置文件路径，读取后作为新窗口的初始化参数。
// 配置结构（可选字段）：
//   { "width": 1200, "height": 800, "title": "FkeMark", "fullscreen": false }
// ⚠️ 同 new_window：必须为 async 命令，否则 Windows 上会死锁
#[tauri::command]
async fn new_window_with_config(
    app_handle: tauri::AppHandle,
    config_path: String,
) -> Result<(), String> {
    use tauri::WebviewWindowBuilder;
    let content =
        std::fs::read_to_string(&config_path).map_err(|e| format!("读取配置文件失败: {}", e))?;
    let cfg: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| format!("解析配置文件失败: {}", e))?;

    let width = cfg.get("width").and_then(|v| v.as_f64()).unwrap_or(1200.0);
    let height = cfg.get("height").and_then(|v| v.as_f64()).unwrap_or(800.0);
    let title = cfg
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("FkeMark")
        .to_string();
    let fullscreen = cfg
        .get("fullscreen")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let idx = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let label = format!("main-cfg-{}", idx);
    let mut builder = WebviewWindowBuilder::new(
        &app_handle,
        &label,
        tauri::WebviewUrl::App("index.html?win=secondary".into()),
    )
    .title(&title)
    .inner_size(width, height)
    .min_inner_size(800.0, 600.0)
    .resizable(true)
    .decorations(false)
    .transparent(true)
    .center()
    // 窗口创建时不可见，前端渲染完成后由前端调用 show() 显示，避免 splash 闪烁
    .visible(false);
    if fullscreen {
        builder = builder.fullscreen(true);
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

// ── 打开开发者工具（等同浏览器 F12）──
// 仅 dev 通道且设置开关启用时允许，release 包不编译 DevTools 能力。
fn is_devtools_build_allowed() -> bool {
    cfg!(feature = "devtools") && option_env!("UPDATE_CHANNEL") == Some("dev")
}

#[tauri::command]
fn open_devtools(window: tauri::WebviewWindow) -> Result<(), String> {
    if !is_devtools_build_allowed() {
        return Err("当前构建未允许开发者工具".to_string());
    }

    let settings = settings::load_settings()?;
    if !settings.devtools_access_enabled {
        return Err("开发者工具入口已在设置中禁用".to_string());
    }

    open_window_devtools(window)
}

#[cfg(feature = "devtools")]
fn open_window_devtools(window: tauri::WebviewWindow) -> Result<(), String> {
    window.open_devtools();
    Ok(())
}

#[cfg(not(feature = "devtools"))]
fn open_window_devtools(_window: tauri::WebviewWindow) -> Result<(), String> {
    Err("当前构建不包含开发者工具".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let log_dir = app_install_dir();
    let log_file = log_dir.join(format!("{LOG_FILE_STEM}.log"));

    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([Target::new(TargetKind::Folder {
                    path: log_dir.clone(),
                    file_name: Some(LOG_FILE_STEM.into()),
                })])
                .level(log::LevelFilter::Info)
                .level_for("tao", log::LevelFilter::Warn)
                .level_for("wry", log::LevelFilter::Warn)
                .rotation_strategy(RotationStrategy::KeepSome(5))
                .timezone_strategy(TimezoneStrategy::UseLocal)
                .max_file_size(2 * 1024 * 1024)
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            // 已有实例运行时恢复主窗口，并转发本次“打开方式”选择的文件。
            log::info!("single instance open request: argv={:?}, cwd={}", argv, cwd);
            if let Some(folder) = jump_list::folder_from_args(&argv) {
                jump_list::request_folder_window(app, folder);
                return;
            }
            let paths = collect_open_file_paths(argv, Path::new(&cwd));
            show_app_windows(app);
            if !paths.is_empty() {
                let _ = app.emit_to("main", OPEN_FILES_EVENT, paths);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            log::info!("FkeMark started, log file: {}", log_file.display());
            jump_list::save_recent_folders(jump_list::load_recent_folders()).ok();

            // ── 构建系统托盘菜单 ──
            let show_item = MenuItemBuilder::with_id("show", "显示主窗口").build(app)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "退出").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&separator)
                .item(&quit_item)
                .build()?;

            // ── 构建托盘图标 ──
            // 注意：tauri.conf.json 的 app.trayIcon 配置会自动创建一个无菜单/无事件的托盘实例，
            // 与此处代码创建的托盘叠加会出现"两个托盘图标"（Tauri 官方 Issue #8982）。
            // 因此已移除配置中的 trayIcon，统一在代码中创建唯一托盘并显式设置图标。
            let _tray = TrayIconBuilder::with_id("main-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("FkeMark")
                .menu(&tray_menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        show_app_windows(app);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        show_app_windows(app);
                    }
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            document_import::webpage::on_window_event(window, event);
        })
        .invoke_handler(tauri::generate_handler![
            get_startup_open_files,
            document_import::convert_document,
            #[cfg(desktop)]
            document_import::webpage::open_webpage_import,
            #[cfg(desktop)]
            document_import::webpage::capture_webpage_import,
            #[cfg(desktop)]
            document_import::webpage::close_webpage_import,
            #[cfg(desktop)]
            document_import::webpage::batch::scan_webpage_menu,
            #[cfg(desktop)]
            document_import::webpage::batch::capture_webpage_menu_page,
            #[cfg(desktop)]
            document_import::website_files::save_webpage_import,
            document_import::component::install_converter_component,
            document_import::component::is_converter_component_installed,
            document_import::component::check_converter_component_update,
            document_import::wechat_ocr::is_wechat_ocr_installed,
            document_import::wechat_ocr::install_wechat_ocr,
            read_file_command,
            read_binary_file,
            write_file_command,
            create_version_snapshot,
            list_version_snapshots,
            read_version_snapshot,
            get_file_info,
            reveal_in_file_manager,
            open_system_terminal,
            sync_recent_folders,
            get_startup_open_folder,
            rename_path,
            duplicate_path,
            list_directory,
            scan_directory,
            copy_asset_to_assets,
            get_settings,
            save_settings,
            load_session_state,
            save_session_state,
            clear_session_state,
            get_system_fonts,
            get_app_version,
            search_in_files,
            replace_in_files_command,
            push_webdav_file,
            move_to_trash,
            list_trash,
            restore_from_trash,
            purge_from_trash,
            empty_trash,
            rename_image_asset,
            export_image_asset,
            write_exported_image,
            write_binary_file,
            upload_asset,
            hide_to_tray,
            show_window,
            new_window,
            new_window_with_config,
            open_devtools,
            // ── 应用内更新 ──
            updater::get_download_state,
            updater::download_update,
            updater::cancel_download,
            updater::verify_update_package,
            updater::install_update,
            updater::finalize_update,
            updater::rollback_update,
        ])
        .run(tauri::generate_context!())
        .expect("启动 FkeMark 时出错");
}
