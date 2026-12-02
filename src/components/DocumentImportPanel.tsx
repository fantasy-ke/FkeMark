import { useId, useRef } from 'react'
import { ArrowRightLeft, Download } from 'lucide-react'
import type { DocumentImportPanelState, DocumentImportTask } from '../app/useDocumentImport'
import type { WebsiteImportView } from '../app/websiteImport'
import { translate, type Lang } from '../i18n'

interface DocumentImportPanelProps {
  state: DocumentImportPanelState | null
  tasks: readonly DocumentImportTask[]
  language: Lang
  onClose: () => void
  captureBusy?: boolean
  onCaptureWebpage?: () => void
  website?: WebsiteImportView
  onOpenComponents?: () => void
}

export function DocumentImportPanel({ state, tasks, language, onClose, onOpenComponents, captureBusy, onCaptureWebpage, website }: DocumentImportPanelProps) {
  const titleId = useId()
  const messageId = useId()
  const routeId = useId()
  const selector = useRef<HTMLInputElement>(null)
  if (!state) return null

  const showTasks = tasks.length > 1 || (tasks.length > 0 && !state.sourceFormat)
  const activeTask = tasks.find(({ state }) => state.phase === 'converting' || state.phase === 'queued')
  const converting = activeTask !== undefined
  const webpage = state.phase === 'webpageReady'
  const websitePages = webpage ? website?.pages : null
  const websiteRunning = webpage && website?.phase === 'running'
  const websiteDone = webpage && website?.phase === 'done'
  const downloading = state.phase === 'downloading'
  const pending = converting || downloading
  const failed = state.phase === 'error' || state.phase === 'componentError' ||
    (webpage ? Boolean(state.messageKey) || websitePages?.some((page) => page.state === 'failed') : !pending && tasks.some((task) => task.state.phase === 'error'))
  const needsComponent = tasks.some(({ state }) => state.phase === 'error' && state.messageKey === 'import.error.converter_missing')
  const title = translate(language, websitePages ? 'import.websiteTitle' : showTasks && !webpage ? 'import.tasksTitle' : {
    queued: 'import.queued', converting: 'import.convertingTitle', success: 'import.success', error: 'import.fail',
    downloading: 'import.downloadingTitle', componentReady: 'import.componentReadyTitle',
    componentCurrent: 'import.componentCurrentTitle', componentError: 'import.componentErrorTitle',
    webpageReady: 'import.webpageTitle',
  }[state.phase])
  const messageKey = state.phase === 'error' || state.phase === 'componentError' ? state.messageKey : {
    queued: 'import.queued', converting: 'import.converting', success: 'import.successSave',
    downloading: 'import.downloading', componentReady: 'import.componentReady',
    componentCurrent: 'import.componentCurrent',
    webpageReady: 'import.webpageReady',
  }[state.phase]
  const message = translate(language, websitePages
    ? (webpage && state.messageKey || (websiteDone ? 'import.websiteDone' : websiteRunning ? 'import.websiteRunning'
      : websitePages.length || captureBusy ? 'import.websiteReview' : 'import.websiteEmpty'))
    : showTasks && state.sourceFormat && !pending
      ? (tasks.some((task) => task.state.phase === 'success') ? 'import.tasksSave' : 'import.tasksFinished')
      : (webpage ? state.messageKey ?? messageKey : messageKey))
  const closeLabel = translate(language, websiteRunning ? 'import.websiteStop' : webpage && !websiteDone ? 'common.cancel' : pending ? 'import.collapse' : 'topbar.close')
  const sourceFormat = activeTask?.state.sourceFormat ?? state.sourceFormat
  const sourceLabel = sourceFormat?.kind === 'file'
    ? sourceFormat.extension ?? translate(language, 'import.sourceFile')
    : translate(language, sourceFormat?.kind === 'webpage' ? 'import.sourceWebpage' : 'import.sourceUrl')

  return (
    <div className="document-import-overlay">
      <section
        className="confirm-dialog document-import-panel"
        role="dialog"
        aria-labelledby={titleId}
        aria-describedby={sourceFormat ? `${routeId} ${messageId}` : messageId}
        onKeyDown={(event) => {
          // 仅响应面板内的 Escape，避免干扰编辑器或其他弹窗的快捷键。
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }}
      >
        <div className="confirm-dialog-header">
          <span className={`confirm-dialog-icon ${failed ? 'danger' : 'primary'}`} aria-hidden="true">
            {converting ? <ArrowRightLeft size={16} /> : downloading ? <Download size={16} /> : failed ? '!' : '✓'}
          </span>
          <h2 id={titleId} className="confirm-dialog-title-text document-import-title">{title}</h2>
          <button type="button" className="confirm-dialog-btn cancel document-import-close" disabled={webpage && captureBusy && !websiteRunning} aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <span aria-hidden="true">{pending && !webpage ? '−' : '×'}</span>
          </button>
        </div>
        <div className="confirm-dialog-body document-import-body">
          {showTasks && !websitePages && (
            <ul className="document-import-tasks" aria-label={title}>
              {tasks.map(({ id, name, state: taskState }) => (
                <li key={id}>
                  <strong>{taskState.sourceFormat?.kind === 'url' ? translate(language, 'import.urlTask', { id, name }) : name}</strong>
                  <span>{translate(language, taskState.phase === 'error' ? taskState.messageKey : {
                    queued: 'import.queued', converting: 'import.convertingTitle', success: 'import.success',
                  }[taskState.phase])}</span>
                </li>
              ))}
            </ul>
          )}
          {sourceFormat && (
            <div id={routeId} className="document-import-route">
              <div className="document-import-format">
                <span>{translate(language, 'import.sourceFormat')}</span>
                <strong>{sourceLabel}</strong>
              </div>
              <span className="document-import-arrow" aria-hidden="true">→</span>
              <div className="document-import-format document-import-target">
                <span>{translate(language, 'import.targetFormat')}</span>
                <strong>Markdown</strong>
              </div>
            </div>
          )}
          {(pending || webpage && captureBusy) && <div className="document-import-progress" role="progressbar" aria-labelledby={titleId} />}
          <p id={messageId} className="confirm-dialog-message" role="status">{message}</p>
          {websitePages && website && (
            <>
              {websitePages.length > 0 && <ul className="document-import-tasks document-import-website" aria-label={title}>
                {websitePages.map((page) => (
                  <li key={page.url}>
                    {website.phase === 'menu'
                      ? <label><input type="checkbox" checked={page.selected} disabled={website.busy} onChange={() => website.toggle(page.url)} />{page.names.join('/')}</label>
                      : <><strong>{page.savedPath ?? page.names.join('/')}</strong>
                        <span>{translate(language, page.messageKey ?? (page.state === 'saved' ? 'import.websiteSaved'
                          : page.state === 'skipped' ? 'import.websiteSkipped' : page.state === 'running' ? 'import.convertingTitle' : 'import.queued'))}</span></>}
                  </li>
                ))}
              </ul>}
              {website.phase === 'menu' && <label className="document-import-menu-selector">
                {translate(language, 'import.websiteSelector')}
                <input ref={selector} type="text" className="confirm-dialog-input" disabled={website.busy} />
              </label>}
            </>
          )}
          {converting && !webpage && <p className="document-import-hint">{translate(language, 'import.collapseHint')}</p>}
        </div>
        <div className="confirm-dialog-actions">
          {!webpage && !pending && (needsComponent || state.phase === 'error' && state.messageKey === 'import.error.converter_missing') && onOpenComponents && (
            <button type="button" className="confirm-dialog-btn primary" onClick={onOpenComponents}>{translate(language, 'import.openComponents')}</button>
          )}
          {webpage && !websiteRunning && !websiteDone && onCaptureWebpage && (
            <button type="button" className={`confirm-dialog-btn ${websitePages ? 'cancel' : 'primary'}`} disabled={captureBusy} onClick={onCaptureWebpage}>{translate(language, 'import.webpageCapture')}</button>
          )}
          {webpage && website?.phase === 'menu' && <button type="button" className="confirm-dialog-btn cancel" disabled={website.busy}
            onClick={() => void website.scan(selector.current?.value ?? '')}>{translate(language, 'import.websiteScan')}</button>}
          {webpage && website?.phase === 'menu' && websitePages?.some((page) => page.selected) && (
            <button type="button" className="confirm-dialog-btn primary" disabled={website.busy} onClick={() => void website.start()}>{translate(language, 'import.websiteStart')}</button>
          )}
          {websiteDone && websitePages?.some((page) => page.messageKey === 'import.error.converter_missing') && onOpenComponents && (
            <button type="button" className="confirm-dialog-btn primary" onClick={onOpenComponents}>{translate(language, 'import.openComponents')}</button>
          )}
          <button type="button" className="confirm-dialog-btn cancel" disabled={webpage && captureBusy && !websiteRunning} onClick={websiteRunning ? website?.stop : onClose}>{closeLabel}</button>
        </div>
      </section>
    </div>
  )
}
