use super::{
    evaluate, network, read_capture, webpage_url, WebpageSnapshot, BROWSERS, CLOSED, NOT_READY,
    PREFIX,
};
use serde::Deserialize;
use std::time::Duration;
use tauri::{Url, WebviewWindow};
use tokio::sync::oneshot;

fn page_url(value: &str) -> Result<Url, String> {
    let mut url = network::validate_url(value)?;
    if url.scheme() != "https" {
        return Err("webpage_https_required".into());
    }
    if let Some((_, route)) = value.split_once('#') {
        if route.starts_with('/') || route.starts_with("!/") {
            url.set_fragment(route.split('#').next());
        }
    }
    Ok(url)
}

#[derive(Deserialize)]
#[serde(untagged)]
enum ScanResult {
    Menu { url: String },
    Error { error: String },
}

#[tauri::command]
pub async fn scan_webpage_menu(
    window: WebviewWindow,
    selector: String,
) -> Result<serde_json::Value, String> {
    if selector.len() > 512 {
        return Err("webpage_menu_selector".into());
    }
    let selector = serde_json::to_string(&selector).map_err(|_| NOT_READY)?;
    let script = format!(
        "(() => {{ const scan = {{ result: null }}; window.__fkemarkMenuScan = scan; ({})({selector}).then(value => scan.result = value, () => scan.result = {{error: 'webpage_not_ready'}}); return location.href; }})()",
        include_str!("../scan_menu.js")
    );
    let (native_url, initial) = evaluate(&window, script).await?;
    let initial: String = serde_json::from_str(&initial).map_err(|_| NOT_READY)?;
    let expected = page_url(&initial)?;
    if page_url(native_url.as_str())? != expected {
        return Err(NOT_READY.into());
    }
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let (current, payload) =
                evaluate(&window, "window.__fkemarkMenuScan?.result ?? null".into()).await?;
            if page_url(current.as_str())? != expected || payload.len() > 512 * 1024 {
                return Err(NOT_READY.into());
            }
            match serde_json::from_str::<Option<ScanResult>>(&payload).map_err(|_| NOT_READY)? {
                Some(ScanResult::Menu { url }) if page_url(&url)? == expected => {
                    return serde_json::from_str(&payload).map_err(|_| NOT_READY.into());
                }
                Some(ScanResult::Error { error })
                    if matches!(
                        error.as_str(),
                        "webpage_sign_in"
                            | "webpage_menu_selector"
                            | "webpage_menu_limit"
                            | "webpage_menu_incomplete"
                    ) =>
                {
                    return Err(error)
                }
                Some(_) => return Err(NOT_READY.into()),
                None => tokio::time::sleep(Duration::from_millis(150)).await,
            }
        }
    })
    .await
    .map_err(|_| NOT_READY.to_string())?
}

async fn navigate(window: &WebviewWindow, expected: Url, origin: Url) -> Result<(), String> {
    if expected.origin() != origin.origin() {
        return Err(NOT_READY.into());
    }
    let label = format!("{PREFIX}{}", window.label());
    let (tx, rx) = oneshot::channel();
    window
        .run_on_main_thread(move || {
            let result = BROWSERS.with_borrow(|browsers| -> Result<(), &str> {
                let browser = browsers.get(&label).ok_or(CLOSED)?;
                let current =
                    page_url(&browser.view.url().map_err(|_| NOT_READY)?).map_err(|_| NOT_READY)?;
                if current.origin() != origin.origin() {
                    return Err(NOT_READY);
                }
                *browser.batch_origin.borrow_mut() = Some(origin);
                if current != expected {
                    browser
                        .view
                        .load_url(expected.as_str())
                        .map_err(|_| NOT_READY)?;
                }
                Ok(())
            });
            let _ = tx.send(result.map_err(str::to_owned));
        })
        .map_err(|_| CLOSED.to_string())?;
    rx.await.map_err(|_| CLOSED.to_string())?
}

#[tauri::command]
pub async fn capture_webpage_menu_page(
    window: WebviewWindow,
    url: String,
    menu_url: String,
) -> Result<WebpageSnapshot, String> {
    let expected = page_url(&url)?;
    let target = serde_json::to_string(expected.as_str()).map_err(|_| NOT_READY)?;
    // 哈希路由会先更新地址；同一文档中必须等正文变化才允许捕获。
    evaluate(&window, format!(
        "(() => {{ const current = new URL(location.href); const target = new URL({target});
            const route = /^#(?:\\/|!\\/)/.test(current.hash) ? current.hash.split('#').slice(0, 2).join('#') : '';
            if (route !== target.hash && current.origin === target.origin && current.pathname === target.pathname && current.search === target.search) {{
                window.__fkemarkPreviousArticle = (document.querySelector('.rm-Article, .content__default, main, article, [role=main]') || document.body)?.textContent;
            }} else {{ delete window.__fkemarkPreviousArticle; }}
            return true;
        }})()"
    )).await?;
    navigate(&window, expected.clone(), page_url(&menu_url)?).await?;
    let script = format!(
        "((expected) => {{
            if (document.readyState !== 'complete') return {{ error: 'webpage_not_ready' }};
            const current = new URL(location.href);
            if (/^#(?:\\/|!\\/)/.test(current.hash)) current.hash = current.hash.slice(1).split('#', 1)[0];
            else current.hash = '';
            if (current.href !== expected) {{
                const signIn = Array.from(document.querySelectorAll('input[type=password]')).some(input => input.getClientRects().length && getComputedStyle(input).visibility === 'visible');
                return {{ error: signIn ? 'webpage_sign_in' : 'webpage_not_ready' }};
            }}
            if (performance.getEntriesByType('navigation')[0]?.responseStatus >= 400) return {{ error: 'webpage_http_error' }};
            const previous = window.__fkemarkPreviousArticle;
            if (previous !== undefined && previous === (document.querySelector('.rm-Article, .content__default, main, article, [role=main]') || document.body)?.textContent) {{
                return {{ error: 'webpage_not_ready' }};
            }}
            delete window.__fkemarkPreviousArticle;
            const fkemarkIncludeTabPanels = true;
            return {};
        }})({target})",
        include_str!("../capture_page.js")
    );
    tokio::time::timeout(Duration::from_secs(12), async {
        loop {
            let (current, payload) = evaluate(&window, script.clone()).await?;
            // 浏览器报告的地址与快照内的地址都通过检查，避免转换导航前的旧页面。
            if let Ok(url) = webpage_url(current.as_str()) {
                match read_capture(url, payload) {
                    Ok(snapshot) if page_url(current.as_str())? == expected => return Ok(snapshot),
                    Ok(_) => {}
                    Err(error) if matches!(error.as_str(), NOT_READY | "empty_result") => {}
                    Err(error) => return Err(error),
                }
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    })
    .await
    .map_err(|_| NOT_READY.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 普通章节不改变页面身份但保留路径_查询与页面路由() {
        let url = "https://example.com/doc?lang=zh";
        assert_eq!(page_url(&format!("{url}#chapter")).unwrap().as_str(), url);
        assert_eq!(
            page_url(&format!("{url}#/page")).unwrap().as_str(),
            format!("{url}#/page")
        );
        assert_eq!(
            page_url(&format!("{url}#/page#chapter")).unwrap().as_str(),
            format!("{url}#/page")
        );
        assert_eq!(
            webpage_url(&format!("{url}#/page")).unwrap().as_str(),
            "https://example.com/doc"
        );
    }
}
