import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEventHandler } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { TopBar } from '../components/TopBar'
import { Sidebar } from '../components/Sidebar'
import { Editor } from '../components/Editor'
import { WelcomeScreen } from '../components/WelcomeScreen'
import { SettingsPanel } from '../components/SettingsPanel'
import { CommandPalette } from '../components/CommandPalette'
import { TabBar } from '../components/TabBar'
import { RecycleBinPanel } from '../components/RecycleBinPanel'
import { ImageManagerPanel } from '../components/ImageManagerPanel'
import { LinkGraphPanel } from '../components/LinkGraphPanel'

import { SIDEBAR_RAIL_WIDTH } from '../components/sidebar/layout'
import { AiChatSidebar, type PendingAiContext } from '../components/ai/AiChatSidebar'
import { Onboarding } from '../components/Onboarding'
import { EmptyState } from '../components/EmptyState'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { UpdateDialog } from '../components/settings/UpdateDialog'
import { DocumentImportPanel } from '../components/DocumentImportPanel'
import type { DocumentImportControls } from './useDocumentImport'
import type { UpdateCenter } from './useAppUpdates'
import { ToastCenter } from '../components/ToastCenter'
import { I18nProvider, translate } from '../i18n'
import type { Lang } from '../i18n'
import { isTauri } from '../utils/tauri'
import { EXPORT_FORMATS } from '../utils/importExport'
import { findWikiNotePath } from '../utils/markdown/wikiLinks'
import { notifyError } from '../utils/toast'
import { isDevtoolsAccessAllowed, isDevtoolsShortcut, shouldBlockBrowserContextMenu } from '../utils/updater'
import type { DocumentSearchJump } from './useDocumentOpen'
import { EditorModeEnum } from '../types'

interface AppLayoutProps {
  _setSidebarCollapsed: any
  _setSidebarOpen: any
  activeSettingsSection: any
  activeTabId: any
  appVersion: any
  checkingUpdate: any
  closeAllTabs: any
  closeOtherTabs: any
  closeTab: any
  currentFile: any
  currentFolderPath: any
  displayName: any
  documentStats: any
  editorHandleRef: any
  editorMode: any
  editorScrollRef: any
  exportFormatPicker: any
  fileContent: any
  fileTree: any
  finalizeNotice: any
  findReplaceMode: any
  findReplaceVisible: any
  folderHistory: any
  handleCloseWindow: any
  handleCopyTreePath: any
  handleDeleteTreePath: any
  handleDocumentContentChange: any
  handleDocumentDirty: any
  handleDocumentLineCountChange: any
  handleEditorOutlineChange: any
  handleExport: any
  documentImport: DocumentImportControls
  handleGlobalReplace: any
  handleAgentFileWritten: any
  handleCreateFromTemplate: any
  handleDuplicateTreePath: any
  handleCreateExcalidrawInFolder: any
  handleCreateMarkdownInFolder: any
  handleCloseQuickStart: any
  handleNewFile: any
  handleNewWindow: any
  handleOpenFile: any
  handleOpenFileDialog: any
  handleOpenFolder: any
  handleRenameTreePath: any
  handleRevealTreePath: any
  handleSaveFile: any
  handleSearchResultClick: any
  handleSettingsChange: any
  handleTocJump: any
  handleToggleTheme: any
  imageManagerOpen: any
  isModified: any
  lastSavedLabel: any
  lineCount: any
  onResizeStart: PointerEventHandler<HTMLDivElement>
  paletteCommands: any
  paletteTab: any
  paletteVisible: any
  recentFiles: any
  recycleBinOpen: any
  removeFolderHistory: any
  reopenFolder: any
  rollbackAvailable: any
  saveStatus: any
  scanFolder: any
  setActiveSettingsSection: any
  setEditorMode: any
  setExportFormatPicker: any
  setFinalizeNotice: any
  setFindReplaceMode: any
  setFindReplaceVisible: any
  setImageManagerOpen: any
  setPaletteVisible: any
  setRecycleBinOpen: any
  setSettingsOpen: any
  setShowOnboarding: any
  setShowUpdateDialog: any
  setUpdateNotification: any
  settings: any
  settingsOpen: any
  systemDark: any
  quickStartOpen: any
  showOnboarding: any
  showUpdateDialog: any
  showWelcome: any
  sidebarOpen: any
  sidebarWidth: any
  switchToTab: any
  syncLabel: any
  tabs: any
  tabContentCache: any
  tocItems: any
  updateInfo: any
  updateCenter: UpdateCenter
  updateNotification: any
  updater: any
  windowMaximized: any
  openingFile: boolean
  startupPending: boolean
  searchJump: DocumentSearchJump | null
  captureViewportRef: MutableRefObject<(() => void) | null>
}

export function AppLayout({
  _setSidebarCollapsed,
  _setSidebarOpen,
  activeSettingsSection,
  activeTabId,
  appVersion,
  checkingUpdate,
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  currentFile,
  currentFolderPath,
  displayName,
  documentStats,
  editorHandleRef,
  editorMode,
  editorScrollRef,
  exportFormatPicker,
  fileContent,
  fileTree,
  finalizeNotice,
  findReplaceMode,
  findReplaceVisible,
  folderHistory,
  handleCloseWindow,
  handleCopyTreePath,
  handleDeleteTreePath,
  handleDocumentContentChange,
  handleDocumentDirty,
  handleDocumentLineCountChange,
  handleEditorOutlineChange,
  handleExport,
  documentImport,
  handleGlobalReplace,
  handleAgentFileWritten,
  handleCreateFromTemplate,
  handleDuplicateTreePath,
  handleCreateExcalidrawInFolder,
  handleCreateMarkdownInFolder,
  handleCloseQuickStart,
  handleNewFile,
  handleNewWindow,
  handleOpenFile,
  handleOpenFileDialog,
  handleOpenFolder,
  handleRenameTreePath,
  handleRevealTreePath,
  handleSaveFile,
  handleSearchResultClick,
  handleSettingsChange,
  handleTocJump,
  handleToggleTheme,
  imageManagerOpen,
  isModified,
  lastSavedLabel,
  lineCount,
  onResizeStart,
  paletteCommands,
  paletteTab,
  paletteVisible,
  recentFiles,
  recycleBinOpen,
  removeFolderHistory,
  reopenFolder,
  rollbackAvailable,
  saveStatus,
  scanFolder,
  setActiveSettingsSection,
  setEditorMode,
  setExportFormatPicker,
  setFinalizeNotice,
  setFindReplaceMode,
  setFindReplaceVisible,
  setImageManagerOpen,
  setPaletteVisible,
  setRecycleBinOpen,
  setSettingsOpen,
  setShowOnboarding,
  setShowUpdateDialog,
  setUpdateNotification,
  settings,
  settingsOpen,
  systemDark,
  quickStartOpen,
  showOnboarding,
  showUpdateDialog,
  showWelcome,
  sidebarOpen,
  sidebarWidth,
  switchToTab,
  syncLabel,
  tabs,
  tabContentCache,
  tocItems,
  updateInfo,
  updateCenter,
  updateNotification,
  updater,
  windowMaximized,
  openingFile, startupPending, searchJump, captureViewportRef,
}: AppLayoutProps) {
  const appRoot = useRef<HTMLDivElement>(null)
  const openTabIds = useMemo(() => tabs.map((tab: { id: string }) => tab.id), [tabs])
  useLayoutEffect(() => {
    if (!settingsOpen) return
    const workspace = appRoot.current?.querySelectorAll<HTMLElement>(':scope > :is(.titlebar, .main-layout, .statusbar)')
    workspace?.forEach((element) => { element.inert = true })
    return () => workspace?.forEach((element) => { element.inert = false })
  }, [settingsOpen])
  const devtoolsAccessAllowed = isDevtoolsAccessAllowed(settings)

  useEffect(() => {
    if (devtoolsAccessAllowed) return

    const handleContextMenu = (event: MouseEvent) => {
      if (shouldBlockBrowserContextMenu(event)) {
        event.preventDefault()
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isDevtoolsShortcut(event)) return
      event.preventDefault()
      event.stopPropagation()
    }

    document.addEventListener('contextmenu', handleContextMenu)
    window.addEventListener('keydown', handleKeyDown, true)

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [devtoolsAccessAllowed])

  const [aiSidebarOpen, setAiSidebarOpen] = useState(false)
  const [graphOpenToken, setGraphOpenToken] = useState(0)
  const [pendingAiContext, setPendingAiContext] = useState<PendingAiContext | null>(null)
  const activeAiTab = tabs.find((tab: { id: string }) => tab.id === activeTabId)
  const activeAiDocument = activeTabId
    ? { name: String(activeAiTab?.name ?? displayName ?? ''), content: fileContent, path: currentFile }
    : null

  function addAiContext(text: string) {
    if (!text.trim()) return
    setPendingAiContext((current) => ({ id: (current?.id ?? 0) + 1, text }))
    setAiSidebarOpen(true)
  }

  function openAiSettings() {
    setActiveSettingsSection('ai')
    setSettingsOpen(true)
  }

  function openWikiLink(target: string) {
    const path = findWikiNotePath(fileTree, target)
    if (path) return void handleOpenFile(path)
    notifyError(translate(settings.language, 'wikiLink.notFound', { name: target }))
  }

  async function openSystemTerminal() {
    if (!isTauri()) {
      notifyError(translate(settings.language, 'sidebar.console.desktopOnly'))
      return
    }
    try {
      await invoke('open_system_terminal', { directory: currentFolderPath })
    } catch (error) {
      notifyError(translate(settings.language, 'sidebar.console.failed', { detail: String(error) }))
    }
  }

  function openSettings(section?: string) {
    if (section) setActiveSettingsSection(section)
    setSettingsOpen(true)
  }

  return (
    <I18nProvider
      language={settings.language}
      setLanguage={(l: Lang) => handleSettingsChange({ ...settings, language: l })}
    >
    <div className={`app-container${settings.gpuRenderingEnabled ? ' gpu-rendering-enabled' : ''}`} ref={appRoot}>
      <TopBar
        currentFile={displayName}
        isModified={isModified}
        theme={settings.theme}
        editorMode={editorMode}
        onToggleTheme={handleToggleTheme}
        onThemeChange={(newTheme) => handleSettingsChange({ ...settings, theme: newTheme })}
        onOpenSettings={openSettings}
        onExport={() => setExportFormatPicker(true)}
        onManageImages={() => setImageManagerOpen(true)}
        onSave={handleSaveFile}
        onEditorModeChange={setEditorMode}
        sidebarCollapsed={!sidebarOpen}
        onToggleSidebar={() => {
          const next = !sidebarOpen
          _setSidebarOpen(next)
          _setSidebarCollapsed(!next)
        }}
        hasUpdate={!!((updateInfo?.isNewer && !updateCenter.appIgnored) || (updateCenter.converter.info?.isNewer && !updateCenter.converterIgnored))}
        checkingUpdate={checkingUpdate}
        onCheckUpdate={() => updateCenter.open(settings.updateChannel)}
        onCloseAction={handleCloseWindow}
        isMaximized={windowMaximized}
        onNewTextFile={handleNewFile}
        onImportLocal={documentImport.handleImportLocal}
        onImportUrl={documentImport.handleImportUrl}
        onShowConverterDownload={documentImport.downloadMinimized ? documentImport.showImportPanel : undefined}
        minimizedImportCount={documentImport.minimizedCount}
        onShowImportTasks={documentImport.showImportPanel}
        importing={documentImport.inputBusy}
        onOpenFile={handleOpenFileDialog}
        onOpenFolder={handleOpenFolder}
        onNewWindow={handleNewWindow}
        aiOpen={aiSidebarOpen}
        onToggleAi={() => setAiSidebarOpen((open) => !open)}
      />

      <div className="main-layout">
        <div
          className={`sidebar-wrapper ${sidebarOpen ? 'open' : 'closed'}`}
          style={{ width: sidebarOpen ? `${sidebarWidth + SIDEBAR_RAIL_WIDTH + 2}px` : `${SIDEBAR_RAIL_WIDTH}px` }}
        >
          <Sidebar
            onOpenFile={handleOpenFile}
            recentFiles={recentFiles}
            currentFile={currentFile}
            tocItems={tocItems}
            onTocClick={handleTocJump}
            fileTree={fileTree}
            width={sidebarWidth}
            folderHistory={folderHistory}
            onReopenFolder={reopenFolder}
            onRemoveFolderHistory={removeFolderHistory}
            onOpenFolder={handleOpenFolder}
            onCopyPath={handleCopyTreePath}
            onDeleteFile={handleDeleteTreePath}
            onDuplicatePath={handleDuplicateTreePath}
            onOpenLocation={handleRevealTreePath}
            onRenamePath={handleRenameTreePath}
            onCreateMarkdown={handleCreateMarkdownInFolder}
            onCreateExcalidraw={handleCreateExcalidrawInFolder}
            onOpenRecycleBin={() => setRecycleBinOpen(true)}
            folderPath={currentFolderPath}
            cachedFiles={tabContentCache.current}
            onSearchResultOpen={handleSearchResultClick}
            onOpenGraph={() => setGraphOpenToken((token) => token + 1)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenTerminal={() => { void openSystemTerminal() }}
          />
          {/* 拖拽手柄（细线条）*/}
          <div
            className="sidebar-resizer"
            onPointerDown={onResizeStart}
          />
        </div>

        <main className={`editor-area${settings.showMinimap && settings.minimapSide === 'right' ? ' has-minimap-right' : ''}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden', background: 'var(--bg)', position: 'relative' }}>
          {showWelcome && (
            <WelcomeScreen onNewFile={handleNewFile} onOpenFolder={handleOpenFolder} />
          )}
          {!showWelcome && (
            <div className="editor-pane" style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <TabBar
                tabs={tabs}
                activeTabId={activeTabId}
                tabOverflowMode={settings.tabOverflowMode}
                onTabClick={switchToTab}
                onTabClose={closeTab}
                onCloseOthers={closeOtherTabs}
                onCloseAll={closeAllTabs}
                menuDisabled={settingsOpen}
                onNewTab={handleNewFile}
              />
              {(activeTabId || fileContent) ? <Editor
                tabId={activeTabId ?? undefined}
                openTabIds={openTabIds}
                searchJump={searchJump}
                captureViewportRef={captureViewportRef}
                ref={editorHandleRef}
                content={fileContent}
                onChange={handleDocumentContentChange}
                onDirty={handleDocumentDirty}
                onLineCountChange={handleDocumentLineCountChange}
                onOutlineChange={handleEditorOutlineChange}
                settings={settings}
                systemDark={systemDark}
                editorMode={editorMode}
                onEditorModeChange={setEditorMode}
                scrollRef={editorScrollRef}
                onToggleMinimap={() => handleSettingsChange({ ...settings, showMinimap: !settings.showMinimap })}
                onChangeMinimapSide={(side) => handleSettingsChange({ ...settings, minimapSide: side })}

                findReplaceVisible={findReplaceVisible}
                findReplaceMode={findReplaceMode}
                onFindReplaceClose={() => setFindReplaceVisible(false)}
                onFindReplaceModeChange={setFindReplaceMode}
                onOpenWikiLink={openWikiLink}
                onAddAiContext={addAiContext}
                hideAiSelectionButton={settingsOpen}
                filePath={currentFile}
                fileTree={fileTree}
              /> : null}
              {(openingFile || (startupPending && !activeTabId)) && (
                <div className={`editor-transition-status${activeTabId ? ' editor-transition-status--corner' : ''}`} role="status">
                  {translate(settings.language, 'editor.loading')}
                </div>
              )}
            </div>
          )}
          {quickStartOpen && (
            <EmptyState
              onSelectTemplate={handleCreateFromTemplate}
              onClose={handleCloseQuickStart}
            />
          )}
          <LinkGraphPanel currentFile={currentFile} fileTree={fileTree} cachedFiles={tabContentCache.current} onOpenFile={handleOpenFile} openToken={graphOpenToken} />
          <div className="focus-overlay" />

        </main>
        <AiChatSidebar
          open={aiSidebarOpen}
          settings={settings}
          activeDocument={activeAiDocument}
          pendingContext={pendingAiContext}
          currentFolder={currentFolderPath}
          onAgentFileWritten={handleAgentFileWritten}
          onModelChange={(model: string) => handleSettingsChange({ ...settings, aiModel: model })}
          onOpenFile={handleOpenFile}
          onClose={() => setAiSidebarOpen(false)}
          onOpenSettings={openAiSettings}
        />
      </div>

            {/* 状态栏 — 对齐原型图布局 */}
      <footer className="statusbar" onContextMenu={(e) => e.preventDefault()}>
        <div className="statusbar-left">
          {/* 当前文档同步状态 */}
          <span className="statusbar-item statusbar-sync" title={translate(settings.language, 'status.sync.label')}>
            <span className={`status-dot ${saveStatus}`} />
            <span>{syncLabel}</span>
          </span>
          {/* 文件格式标签 */}
          <span className="statusbar-item statusbar-format">Markdown</span>
          {/* 文档统计 */}
          <span className="statusbar-item statusbar-metric word-count">
            {translate(settings.language, 'status.wordCount', { n: documentStats.wordCount })}
          </span>
          <span className="statusbar-item statusbar-metric reading-time">
            {translate(settings.language, 'status.readingTime', { n: documentStats.readingMinutes })}
          </span>
          <span className="statusbar-item statusbar-last-saved" title={lastSavedLabel}>{lastSavedLabel}</span>
        </div>
        <div className="statusbar-right">
          {/* 视图模式切换组 */}
          <div className="view-mode-group">
            <button className={`view-mode-btn ${editorMode === EditorModeEnum.Live ? 'active' : ''}`} onClick={() => setEditorMode(EditorModeEnum.Live)}>{translate(settings.language, 'status.mode.live')}</button>
            <button className={`view-mode-btn ${editorMode === EditorModeEnum.Split ? 'active' : ''}`} onClick={() => setEditorMode(EditorModeEnum.Split)}>{translate(settings.language, 'status.mode.split')}</button>
            <button className={`view-mode-btn ${editorMode === EditorModeEnum.Read ? 'active' : ''}`} onClick={() => setEditorMode(EditorModeEnum.Read)}>{translate(settings.language, 'status.mode.read')}</button>
            <button className={`view-mode-btn ${editorMode === EditorModeEnum.Source ? 'active' : ''}`} onClick={() => setEditorMode(EditorModeEnum.Source)}>{translate(settings.language, 'status.mode.source')}</button>
          </div>
          {/* 光标位置 */}
          <span className="statusbar-item">{translate(settings.language, 'status.line', { rows: lineCount, col: 1 })}</span>
          {/* 编码标识 */}
          <span className="statusbar-item statusbar-encoding">UTF-8</span>
        </div>
      </footer>

      <SettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        initialSection={activeSettingsSection}
        systemDark={systemDark}
        appVersion={appVersion}
        updateInfo={updateInfo}
        checkingUpdate={checkingUpdate}
        onCheckUpdate={(ch) => updateCenter.open(ch)}
        updater={updater}
        appUpdateIgnored={updateCenter.appIgnored}
        converterBusy={documentImport.importing || updateCenter.converter.phase === 'downloading' || updater.phase === 'installing'}
        installingConverter={documentImport.importPanel?.phase === 'downloading' || documentImport.downloadMinimized || updateCenter.converter.phase === 'downloading'}
        onInstallConverter={() => { setSettingsOpen(false); void documentImport.handleInstallConverter() }}
        onCheckConverter={() => updateCenter.open(updateCenter.channel, 'converter')}
        rollbackAvailable={rollbackAvailable}
        onOpenDevtools={async () => {
          if (!devtoolsAccessAllowed || !isTauri()) return
          try { await invoke('open_devtools') }
          catch (e) { console.error('打开开发者工具失败:', e) }
        }}
      />

      <ImageManagerPanel
        open={imageManagerOpen}
        content={fileContent}
        filePath={currentFile}
        onClose={() => setImageManagerOpen(false)}
        onContentChange={handleDocumentContentChange}
      />
      {/* 导出格式选择器 */}
      {exportFormatPicker && (
        <div className="link-dialog-overlay" onClick={() => setExportFormatPicker(false)}>
          <div className="link-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="link-dialog-title">{translate(settings.language, 'export.title')}</div>
            {EXPORT_FORMATS.map((fmt) => (
              <button
                key={fmt}
                className="app-menu-item"
                style={{ width: '100%', margin: '4px 0' }}
                onClick={() => handleExport(fmt)}
              >
                <span className="menu-label">{translate(settings.language, `export.format.${fmt}`)}</span>
              </button>
            ))}
            <div className="link-dialog-actions">
              <button className="link-dialog-btn cancel" onClick={() => setExportFormatPicker(false)}>
                {translate(settings.language, 'linkDialog.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 主界面就绪后显示更新内容与下载操作。 */}
      {!showOnboarding && showUpdateDialog && (
        <UpdateDialog
          info={updateInfo}
          currentVersion={appVersion}
          language={settings.language}
          updater={updater}
          converter={updateCenter.converter}
          converterBusy={documentImport.importPanel?.phase === 'downloading' || documentImport.downloadMinimized}
          initialTab={updateCenter.initialTab}
          appIgnored={updateCenter.appIgnored}
          converterIgnored={updateCenter.converterIgnored}
          channel={updateCenter.channel}
          checkedChannel={updateCenter.checkedChannel}
          appCheckFailed={updateCenter.appCheckFailed}
          checking={checkingUpdate}
          onCheck={updateCenter.open}
          onToggleIgnored={updateCenter.toggleIgnored}
          onClose={() => setShowUpdateDialog(false)}
        />
      )}

      {/* 更新检查结果通知（已最新 / 检查失败） */}
      {(updateNotification === 'uptodate' || updateNotification === 'error') && (
        <div className="update-toast-overlay">
          <div className={`update-toast-mini ${updateNotification}`}>
            <div className="update-toast-mini-icon">
              {updateNotification === 'uptodate' ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                  <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="8" x2="12" y2="12"/>
                  <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
              )}
            </div>
            <span className="update-toast-mini-text">
              {updateNotification === 'uptodate'
                ? translate(settings.language, 'update.upToDate')
                : translate(settings.language, 'update.checkFailed')}
            </span>
            <button className="update-toast-mini-close" onClick={() => setUpdateNotification(null)}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
      )}

      {/* 安装后自愈通知（更新成功 / 安装未生效） */}
      {finalizeNotice && (
        <div className="update-toast-overlay">
          <div className={`update-toast-mini ${finalizeNotice.status === 'success' ? 'uptodate' : 'error'}`}>
            <div className="update-toast-mini-icon">
              {finalizeNotice.status === 'success' ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                  <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="8" x2="12" y2="12"/>
                  <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
              )}
            </div>
            <span className="update-toast-mini-text">
              {finalizeNotice.status === 'success'
                ? translate(settings.language, 'update.installSuccess', { version: finalizeNotice.version })
                : translate(settings.language, 'update.installFailed')}
            </span>
            <button className="update-toast-mini-close" onClick={() => setFinalizeNotice(null)}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
      )}

      {/* 命令面板（⌘P 风格）*/}
      <CommandPalette
        visible={paletteVisible}
        initialTab={paletteTab}
        onClose={() => setPaletteVisible(false)}
        fileTree={fileTree}
        currentFile={currentFile}
        recentFiles={recentFiles}
        onOpenFile={handleOpenFile}
        folderPath={currentFolderPath}
        commands={paletteCommands}
        onSearchResultClick={handleSearchResultClick}
        onGlobalReplace={handleGlobalReplace}
      />

      {/* 回收站面板 */}
      <RecycleBinPanel
        open={recycleBinOpen}
        onClose={() => setRecycleBinOpen(false)}
        onRestored={() => {
          // 文件还原后刷新文件树
          if (currentFolderPath) {
            scanFolder(currentFolderPath)
          }
        }}
      />

      {/* 首启引导 */}
      {showOnboarding && (
        <Onboarding
          onComplete={() => setShowOnboarding(false)}
          onOpenFolder={handleOpenFolder}
          onNewFile={handleNewFile}
        />
      )}

      <DocumentImportPanel state={documentImport.importPanel} tasks={documentImport.tasks} language={settings.language}
        onClose={documentImport.closeImportPanel}
        captureBusy={documentImport.inputBusy} onCaptureWebpage={documentImport.handleCaptureWebpage} website={documentImport.website}
        onOpenComponents={() => { documentImport.closeImportPanel(); openSettings('components') }} />

      {/* 自定义对话框（替代原生 alert/confirm/prompt） */}
      <ConfirmDialog lang={settings.language} />
      {/* 统一 Toast 通知中心 */}
      <ToastCenter />
    </div>
    </I18nProvider>
  )
}
