export interface WebsiteMenuItem {
  title: string
  href?: string
  children: WebsiteMenuItem[]
}

export interface WebsiteMenu {
  url: string
  title: string
  items: WebsiteMenuItem[]
}

export interface WebsitePage {
  url: string
  names: string[]
  selected: boolean
  state?: 'running' | 'saved' | 'failed' | 'skipped'
  messageKey?: string
  savedPath?: string
}

export interface WebsiteImportView {
  pages: readonly WebsitePage[] | null
  phase: 'menu' | 'running' | 'done'
  busy: boolean
  scan: (selector: string) => Promise<void>
  toggle: (url: string) => void
  start: () => Promise<void>
  stop: () => void
}

interface Target { url: string; section: boolean }
interface Entry { title: string; target: Target | undefined; children: Entry[] }

const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i

export function planWebsiteImport(menu: WebsiteMenu, fallback: string): WebsitePage[] {
  const base = new URL(menu.url)
  const pages: WebsitePage[] = []
  const preferred = new Map<string, Entry>()

  function resolve(href: string | undefined): Target | undefined {
    if (!href) return
    try {
      const target = new URL(href, base)
      if (target.protocol !== 'https:' || target.origin !== base.origin || target.username || target.password) return
      const route = /^#(?:\/|!\/)/.test(target.hash)
      const [fragment, heading] = target.hash.slice(1).split('#', 2)
      const section = route ? heading !== undefined : target.href.includes('#')
      target.hash = route ? fragment : ''
      return { url: target.href, section }
    } catch { return }
  }

  function collect(items: WebsiteMenuItem[], depth = 0): Entry[] {
    if (depth >= 12 && items.length) throw 'webpage_menu_limit'
    return items.map(({ title, href, children }) => {
      const target = resolve(href)
      return { title, target, children: collect(children, depth + 1) }
    })
  }
  const entries: Entry[] = collect(menu.items)
  const startingPage = resolve(base.href)?.url

  function hasIndependentChild(children: Entry[], url: string): boolean {
    return children.some((child) => (child.target && !child.target.section && child.target.url !== url) || hasIndependentChild(child.children, url))
  }

  function preferPages(items: Entry[]) {
    for (const entry of items) {
      const { target } = entry
      if (target) {
        const previous = preferred.get(target.url)
        if (!previous || !target.section && (previous.target?.section ||
          !hasIndependentChild(previous.children, target.url) && hasIndependentChild(entry.children, target.url))) {
          preferred.set(target.url, entry)
        }
      }
      preferPages(entry.children)
    }
  }
  preferPages(entries)

  function directories(items: Entry[], parents: string[], reserved: string[] = []) {
    const used = new Set(reserved)
    function reserve(title: string, extension: string) {
      const safe = Array.from(title.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_')).slice(0, 60).join('')
        .replace(/^[.\s]+|[.\s]+$/g, '') || fallback
      const stem = DEVICE_NAME.test(safe) ? `_${safe}` : safe
      let name = `${stem}${extension}`
      for (let index = 2; used.has(name.toLowerCase()); index++) name = `${stem} (${index})${extension}`
      used.add(name.toLowerCase())
      return name
    }

    function hasPage(items: Entry[]): boolean {
      return items.some((item) => (item.target && preferred.get(item.target.url) === item) || hasPage(item.children))
    }

    for (const entry of items) {
      const { title, target, children } = entry
      const url = target && preferred.get(target.url) === entry ? target.url : undefined
      const name = url && target?.section && url === startingPage ? menu.title || title : title
      if (hasPage(children)) {
        const path = [...parents, reserve(name, '')]
        if (url) pages.push({ url, names: [...path, 'index.md'], selected: true })
        directories(children, path, url ? ['index.md'] : [])
      } else if (url) {
        pages.push({ url, names: [...parents, reserve(name.replace(/\.md$/i, ''), '.md')], selected: true })
      }
    }
  }

  directories(entries, [])
  return pages
}
