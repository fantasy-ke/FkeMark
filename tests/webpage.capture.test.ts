import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const capture = () => window.eval(readFileSync(resolve('src-tauri/src/document_import/capture_page.js'), 'utf8')) as { html?: string; error?: string }
const scan = (selector = '') => window.eval(readFileSync(resolve('src-tauri/src/document_import/scan_menu.js'), 'utf8'))(selector)

function render(html: string) {
  document.title = '文档标题'
  document.body.innerHTML = html
  Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' })
}

describe('登录窗口网页快照', () => {
  it('保留已渲染正文结构，剔除登录表单、脚本和带参数的链接', () => {
    render('<nav>站点导航</nav><main><h1>团队文档</h1><form><input name="token" value="PRIVATE"><button>提交</button></form><p hidden>隐藏正文</p><script>window.privateToken="PRIVATE"</script><a href="https://example.com/read?ticket=PRIVATE#token">手册</a><a href="#section">本页</a><a href="javascript:alert(1)">无效</a><img src="https://example.com/photo.png?token=PRIVATE" alt="截图"><table><tr><td>值</td></tr></table><pre><code class="language-js">const a = 1</code></pre></main>')
    const { html } = capture()
    expect(html).toContain('<title>文档标题</title>')
    expect(html).toContain('<h1>团队文档</h1>')
    expect(html).toContain('href="https://example.com/read"')
    expect(html).not.toContain('href="#section"')
    expect(html).toContain('src="https://example.com/photo.png"')
    expect(html).toContain('<td>值</td>')
    expect(html).toContain('<code class="language-js">const a = 1</code>')
    expect(html).not.toMatch(/PRIVATE|站点导航|隐藏正文|javascript:|<form|<script/)
  })

  it('不把登录界面的密码字段当成可导入正文', () => {
    render('<main><h1>登录</h1><input type="password" value="PRIVATE"></main>')
    document.querySelector('input')!.getClientRects = () => ({ length: 1 }) as DOMRectList
    expect(capture()).toEqual({ error: 'webpage_sign_in' })
  })
})

describe('批量导入菜单', () => {
  it('优先选择侧栏，保留折叠组中的独立页面且不收集正文目录', async () => {
    render(`<nav><a href="/home">首页</a></nav><aside><nav id="VPSidebarNav">
      <section><div><h2>入门</h2></div><div><a href="/guide/">快速开始</a></div></section>
      <section><div><a href="/guide/edit">编辑功能</a></div><div hidden><a href="/guide/edit/toolbar">工具栏</a></div></section>
    </nav></aside><main><nav><a href="#outline">本页目录</a></nav></main>`)
    const result = await scan()
    expect(result.items).toEqual([
      { title: '入门', children: [{ title: '快速开始', href: '/guide/', children: [] }] },
      { title: '编辑功能', href: '/guide/edit', children: [{ title: '工具栏', href: '/guide/edit/toolbar', children: [] }] },
    ])
  })

  it('允许指定菜单区域，不把表单和普通操作按钮当成页面', async () => {
    render(`<aside><a href="/wrong">无关</a></aside><div id="docs"><button>删除</button><a href="/right">文档</a></div>`)
    expect((await scan('#docs')).items).toEqual([{ title: '文档', href: '/right', children: [] }])
  })

  it('保留一次只展开一个分组的侧栏中所有已发现的页面', async () => {
    render(`<ul class="sidebar-links"><li><section class="sidebar-group collapsable"><p class="sidebar-heading">入门</p></section></li>
      <li><section class="sidebar-group collapsable"><p class="sidebar-heading">预定</p></section></li></ul>`)
    const headings = [...document.querySelectorAll('.sidebar-heading')]
    for (const [index, heading] of headings.entries()) {
      heading.addEventListener('click', () => {
        document.querySelector('.sidebar-group-items')?.remove()
        heading.insertAdjacentHTML('afterend', `<ul class="sidebar-group-items"><li><a href="/p${index}">文档 ${index}</a></li></ul>`)
      })
    }
    expect((await scan()).items).toEqual([
      { title: '入门', children: [{ title: '文档 0', href: '/p0', children: [] }] },
      { title: '预定', children: [{ title: '文档 1', href: '/p1', children: [] }] },
    ])
  })

  it('批量抓取使用 Markdown 正文容器，并保留同页各章节及代码示例', () => {
    render(`<main><div class="rm-Sidebar">只在侧栏</div><article class="rm-Article"><h1>价格查询</h1>
      <h2>Lowest price search</h2><p>说明</p><pre><code class="language-json">{}</code></pre>
      <h2>Cache rate search</h2><p>说明</p><h2>Realtime rate search</h2>
      <div role="tabpanel" aria-hidden="true"><pre class="language-xml"><code>&lt;Price/&gt;</code></pre></div>
    </article></main>`)
    const script = readFileSync(resolve('src-tauri/src/document_import/capture_page.js'), 'utf8')
    const { html } = window.eval(`(() => { const fkemarkIncludeTabPanels = true; return ${script} })()`)
    expect(capture().html).not.toContain('language-xml')
    expect(html).not.toContain('只在侧栏')
    expect(html).toMatch(/Lowest price search[\s\S]*language-json[\s\S]*Cache rate search[\s\S]*Realtime rate search[\s\S]*language-xml/)
  })

  it('打开无链接的初始侧栏，等待延迟子菜单并保留两个同名分组', async () => {
    render(`<aside><nav><section><button type="button" aria-expanded="false" aria-controls="one">示例</button><ul id="one"></ul></section>
      <section><button type="button" aria-expanded="false" aria-controls="two">示例</button><ul id="two"></ul></section></nav></aside>`)
    vi.useFakeTimers()
    try {
      for (const [index, control] of [...document.querySelectorAll('button')].entries()) {
        control.addEventListener('click', () => {
          control.setAttribute('aria-expanded', 'true')
          window.setTimeout(() => { control.nextElementSibling!.innerHTML = `<li><a href="/item${index}">文档 ${index}</a></li>` }, index ? 210 : 0)
        })
      }
      const planned = scan()
      await vi.advanceTimersByTimeAsync(500)
      expect((await planned).items).toEqual([
        { title: '示例', children: [{ title: '文档 0', href: '/item0', children: [] }] },
        { title: '示例', children: [{ title: '文档 1', href: '/item1', children: [] }] },
      ])
    } finally { vi.useRealTimers() }
  })

  it('保留格式切换按钮所隐藏的正文代码示例，但不导出其他隐藏内容', () => {
    render(`<div class="content__default"><div role="tab">JSON</div><div role="tab">XML</div>
      <div class="extra-class language-xml" style="display:none"><pre class="language-xml" style="display:none"><code>&lt;Request/&gt;</code></pre></div>
      <p style="display:none">隐藏文本</p></div>`)
    const script = readFileSync(resolve('src-tauri/src/document_import/capture_page.js'), 'utf8')
    const { html } = window.eval(`(() => { const fkemarkIncludeTabPanels = true; return ${script} })()`)
    expect(html).toContain('<code class="language-xml">&lt;Request/&gt;</code>')
    expect(html).not.toContain('隐藏文本')
  })
})
