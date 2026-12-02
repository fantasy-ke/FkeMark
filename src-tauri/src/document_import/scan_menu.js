(async (selector) => {
  const url = location.href
  const title = (document.querySelector('main h1, article h1, .content__default h1')?.textContent || document.title).trim().slice(0, 160)
  const sidebarToggle = '.sidebar-group.collapsable > .sidebar-heading:not(a)'
  const ariaToggle = 'button[type="button"][aria-expanded][aria-controls]'
  const toggleSelector = `${sidebarToggle}, ${ariaToggle}`
  if (Array.from(document.querySelectorAll('input[type="password"]')).some((input) =>
    input.getClientRects().length && getComputedStyle(input).visibility === 'visible')) {
    return { error: 'webpage_sign_in' }
  }
  let root
  try {
    root = selector ? document.querySelector(selector) : (
      document.querySelector('#VPSidebarNav, #hub-sidebar, .sidebar-links:not(.sidebar-group-items)') ||
      ['aside nav, [role="tree"], nav[class*="sidebar" i], aside', 'nav, [role="navigation"]'].flatMap((query) =>
        Array.from(document.querySelectorAll(query))).find((node) =>
        !node.closest('header, footer, article, [class*="outline" i], [class*="toc" i]') && node.querySelector(`a[href], ${toggleSelector}`))
    )
  } catch {
    return { error: 'webpage_menu_selector' }
  }
  if (!root) return { url, title, items: [] }

  const excluded = 'form, script, style, template, svg, [role="menuitemcheckbox"], .rm-ToC, .VPDocAsideOutline'
  const groups = `h1, h2, h3, h4, h5, h6, [role="heading"], .sidebar-heading, .rm-Sidebar-category, ${ariaToggle}`
  const branches = 'li, section, details, [role="treeitem"], .VPSidebarItem, .sidebar-group'
  const label = (node) => node.textContent.replace(/\s+/g, ' ').trim().slice(0, 160)
  const items = []
  const attempted = new Set()
  let total = 0

  function merge(dest, incoming) {
    for (const item of incoming) {
      const existing = dest.find((entry) => entry.key === item.key && entry.title === item.title && entry.href === item.href)
      if (existing) merge(existing.children, item.children)
      else dest.push(item)
    }
  }

  function walk(node, depth, key) {
    if (node.matches(excluded)) return []
    if (++total > 10000 || depth > 80) throw new RangeError()
    if (node.matches('a[href]:not([download])')) {
      const name = label(node)
      const href = node.getAttribute('href')?.trim()
      if (!name || !href || href.length > 4096) return []
      try {
        const target = new URL(href, document.baseURI)
        if (target.origin !== location.origin || target.username || target.password) return []
        // 对外链或设置在导航里的退出链接不发起自动请求。
        if (/(?:^|\/)(?:logout|log-out|signout|sign-out)(?:[/.]|$)/i.test(target.pathname)) return []
        return [{ key, title: name, href: document.baseURI === url ? href : target.href, children: [] }]
      } catch { return [] }
    }
    if (node.matches(ariaToggle)) {
      const list = controlledList(node)
      if ([...node.parentElement.querySelectorAll('a[href]')].some((link) => !list?.contains(link))) return []
    }
    if (node.matches(groups) && !node.querySelector('a[href]')) {
      const name = label(node)
      return name ? [{ key, title: name, children: [], heading: true }] : []
    }

    const result = []
    let group
    for (const [index, child] of Array.from(node.children).entries()) {
      const entries = walk(child, depth + 1, `${key}.${index}`)
      for (const item of entries) {
        if (item.heading) {
          delete item.heading
          result.push(item)
          group = item
        } else if (group) group.children.push(item)
        else if (result.length === 1 && child.matches('ul, ol, [role="group"], .items, [hidden]') && node.matches(branches)) {
          result[0].children.push(item)
          group = result[0]
        } else result.push(item)
      }
    }
    if (result.length === 1 && group && !group.children.length && !group.href && !node.matches(branches)) group.heading = true
    return result
  }

  // 有些侧栏一次只挂载一个分组的子菜单，展开时逐次合并，而不是只读最后一个分组。
  function toggleKey(toggle) {
    if (toggle.matches(ariaToggle)) return toggle.getAttribute('aria-controls')
    const path = []
    for (let node = toggle; node !== root; node = node.parentElement) {
      path.push(Array.prototype.indexOf.call(node.parentElement.children, node))
    }
    return `group:${path.join('.')}`
  }

  function controlledList(toggle) {
    if (toggle.matches(sidebarToggle)) return toggle.parentElement.querySelector(':scope > .sidebar-group-items')
    const target = document.getElementById(toggle.getAttribute('aria-controls'))
    return target && root.contains(target) && target.matches('ul, ol, [role="group"], [role="menu"]') ? target : null
  }

  function publicItems(entries) {
    return entries.map(({ title, href, children }) => ({ title, ...(href ? { href } : {}), children: publicItems(children) }))
  }

  for (let step = 0; step <= 40; step++) {
    if (location.href !== url || !root.isConnected) return { error: 'webpage_not_ready' }
    total = 0
    try { merge(items, walk(root, 0, '')) } catch { return { error: 'webpage_menu_limit' } }
    const toggle = [...root.querySelectorAll(toggleSelector)].find((candidate) => {
      if (candidate.closest('a, form') || candidate.form || candidate.disabled || attempted.has(toggleKey(candidate))) return false
      const list = controlledList(candidate)
      return candidate.matches(sidebarToggle) ? !list : candidate.getAttribute('aria-expanded') === 'false' && list && !list.querySelector('a[href]')
    })
    if (!toggle) return { url, title, items: publicItems(items) }
    if (step === 40) return { error: 'webpage_menu_limit' }
    attempted.add(toggleKey(toggle))
    toggle.click()
    const end = Date.now() + 1200
    while (location.href === url && root.isConnected && !controlledList(toggle)?.querySelector('a[href], button[aria-controls], .sidebar-heading')) {
      if (Date.now() >= end || !toggle.isConnected) return { error: 'webpage_menu_incomplete' }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
})
