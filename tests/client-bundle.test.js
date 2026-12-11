import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

// 客户端包的「能否装载」回归护栏（issue #33）。
//
// 3.9.0 的事故是这样漏出去的：SIDEBAR_AUG_CSS 是一段反引号模板字符串，里面有一
// 条 CSS 注释用了反引号包类名，于是模板提前闭合，后面整段 CSS 被当成 JS 表达
// 式，`sub` 成了未定义标识符。**它语法合法**，`node --check` 绿；单测也绿，因为
// 没有任何用例真正求值过客户端 factory —— 只有用户打开页面时才炸，两个入口都
// 注册不上。
//
// 所以这里不再做静态断言，而是把发布产物按官方加载协议真跑一遍：构造最小
// window 桩，让 __ModuleLoader__.load 收到 factory，再调用它。任何在 factory
// 求值阶段就抛的东西都会在这里现形。require 一律回全能桩，因为这层要验的是
// 「模块自己的顶层代码」而不是「运行时的模块能否解析」。

const BUNDLE = new URL('../lib/client.js', import.meta.url)
const SOURCE = new URL('../src/client/index.jsx', import.meta.url)

// 把源码里所有「CSS 常量 = 反引号模板」切出来。名字里带 CSS 的都算：这是模板
// 被提前闭合的高危区（CSS 注释是自由文本，手滑写个反引号就闭合了字符串）。
// 不写完整 JS 词法器，只走「找声明 → 找闭合反引号」两步，够用且不会误判。
function cssTemplates() {
  const src = readFileSync(SOURCE, 'utf8')
  const out = []
  const decl = /const\s+([A-Za-z0-9_$]*CSS[A-Za-z0-9_$]*)\s*=\s*`/g
  let m
  while ((m = decl.exec(src))) {
    const from = decl.lastIndex
    let i = from
    while (i < src.length) {
      if (src[i] === '\\') { i += 2; continue }
      if (src[i] === '`') break
      i++
    }
    const line = src.slice(0, m.index).split('\n').length
    out.push({ name: m[1], line, body: src.slice(from, i), after: src.slice(i + 1, i + 4) })
  }
  return out
}

// 既能当函数调、也能当对象取属性的桩：``stub.createElement``、``stub(foo)``、
// ``new stub()`` 都不会抛，因此 factory 里的依赖解析不会掩盖我们要找的错误。
function makeStub() {
  const stub = new Proxy(function stub() {}, {
    get(target, prop) {
      if (prop === '__esModule') return false
      if (prop === 'default') return stub
      if (typeof prop === 'symbol') return undefined
      return stub
    },
    apply() { return stub },
    construct() { return stub },
  })
  return stub
}

function loadBundle() {
  const code = readFileSync(BUNDLE, 'utf8')
  const loaded = []
  const stub = makeStub()
  const sandbox = {
    window: { __ModuleLoader__: { load(spec) { loaded.push(spec) } } },
    document: {
      addEventListener() {}, removeEventListener() {},
      querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, appendChild() {} }),
    },
    navigator: { userAgent: 'dsm-test' },
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox, { filename: 'client.js', timeout: 10_000 })
  return { loaded, stub }
}

test('the built client bundle registers itself with the module loader', () => {
  const { loaded } = loadBundle()
  assert.equal(loaded.length, 1, 'factory 必须且只能注册一次')
  assert.equal(loaded[0].id, 'dsh-sessions-manager')
  assert.equal(typeof loaded[0].factory, 'function')
})

test('the factory evaluates without throwing and exports the plugin surface', () => {
  const { loaded, stub } = loadBundle()
  // 这里不传桩也能过：require 造出来的桩只用于求值，不参与断言。
  const exports = loaded[0].factory(() => stub)
  assert.ok(exports, 'factory 必须返回导出对象')
  assert.equal(typeof exports.apply, 'function', 'apply 缺失 → 插件装不上')
  assert.equal(typeof exports.inject, 'object', 'inject 声明缺失 → 宿主不知道要注入什么')
  assert.ok(exports.inject, 'inject 不能为 null')
  assert.equal(typeof exports.dsmActiveSessionId, 'function')
})

test('every CSS template in the source is still one intact string', () => {
  const tpl = cssTemplates()
  assert.ok(tpl.length >= 2, '至少 CSS 与 SIDEBAR_AUG_CSS 两段')
  for (const t of tpl) {
    const brace = t.body.split('{').length - 1
    const close = t.body.split('}').length - 1
    // 模板被提前闭合时，剩下的 CSS 会碎成 JS，通常连带花括号失衡。
    assert.equal(brace, close, `${t.name}（第 ${t.line} 行）花括号不平衡：裁断了？`)
    // 收尾必须是「反引号后面接正常语句」；接 . 或 - 说明字符串成了某个表达式的
    // 左值，正是 issue #33 的形态（`.dsm` 属性 + `sub` 相减）。
    assert.equal(t.after.trimStart()[0] === '.', false, `${t.name} 后面紧跟属性访问，模板已被截断`)
    assert.equal(t.after.trimStart()[0] === '-', false, `${t.name} 后面紧跟减号，模板已被截断`)
    // CSS 里写 ${ 会被当插值求值，而不是文本。
    assert.equal(t.body.includes('${'), false, `${t.name} 里有 \${，会被插值`)
  }
})

test('SIDEBAR_AUG_CSS keeps no backtick inside its template', () => {
  const css = cssTemplates().find((t) => t.name === 'SIDEBAR_AUG_CSS')
  assert.ok(css, '找不到 SIDEBAR_AUG_CSS')
  assert.equal(css.body.includes('`'), false, '模板内出现反引号 → 字符串会被提前闭合')
  // 尾部规则必须在：它是「模板真的走完」的最短证据。
  assert.ok(css.body.includes('.dsm-sub-row .dsm-sub-name{flex:0 1 auto}'))
  assert.ok(css.body.includes('prefers-reduced-motion'))
})

test('SIDEBAR_AUG_CSS survives the build whole, not truncated', () => {
  // 直接读产物：模板被提前闭合时 CSS 会碎成多段、内容明显变短。
  // 3.9.0 的产物里这段只剩 87 行，修好后是 118 行，所以只钉尾部规则。
  const code = readFileSync(BUNDLE, 'utf8')
  for (const marker of [
    'dsm-sub-row .dsm-sub-name{flex:0 1 auto}',
    'dsm-sub-unnamed',
    'dsm-sub-row .dsm-sub-skeleton',
    'prefers-reduced-motion',
  ]) {
    assert.ok(code.includes(marker), `CSS 尾部规则丢了：${marker}`)
  }
})

test('SIDEBAR_AUG_CSS keeps .dsm-tag hover/focus-only and unifies tag radius to 9px', () => {
  const sidebarCss = cssTemplates().find((t) => t.name === 'SIDEBAR_AUG_CSS')
  const panelCss = cssTemplates().find((t) => t.name === 'CSS')
  assert.ok(sidebarCss && panelCss)
  assert.equal(sidebarCss.body.includes('.dsm-row-active>.dsm-tag'), false, '选中行不应常驻 .dsm-tag')
  assert.ok(sidebarCss.body.includes('.dsm-tag{display:inline-flex;align-items:center;margin-left:auto;padding:1px 7px;border-radius:9px'))
  assert.ok(sidebarCss.body.includes('.dsm-kids-badge{appearance:none;display:inline-flex;align-items:center;gap:4px;margin-left:auto;padding:1px 7px;border:none;border-radius:9px'))
  assert.ok(panelCss.body.includes('.archv-stamp{') && panelCss.body.includes('border-radius:var(--dsm-radius-tag)'))
  assert.ok(panelCss.body.includes('.sess-fbtn{') && !panelCss.body.includes('.sess-fbtn{appearance:none;min-height:30px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border-radius:999px'))
})

test('reduced-motion blocks come after every animation/transition they disable', () => {
  // v3.9.5 的事故：降级块写在模板中段，.mv-sheet / .dtl-sheet / .more-menu /
  // .dlg-backdrop / .dlg 的 animation 声明在它后面，同特异性下后者胜出，
  // reduced-motion 对这五个弹层不生效。降级块必须压在各自模板的最后。
  for (const t of cssTemplates()) {
    const rm = t.body.lastIndexOf('@media (prefers-reduced-motion:reduce)')
    if (rm < 0) continue
    const after = t.body.slice(rm)
    // 降级块自身之后不允许再出现任何 animation:/transition: 声明
    const blockEnd = after.indexOf('}') === -1 ? after.length : (() => {
      // 媒体块内还有嵌套 {}，找到配平的收尾
      let depth = 0
      for (let i = after.indexOf('{'); i < after.length; i++) {
        if (after[i] === '{') depth++
        else if (after[i] === '}') { depth--; if (depth === 0) return i + 1 }
      }
      return after.length
    })()
    const tail = after.slice(blockEnd)
    assert.equal(/animation\s*:/.test(tail), false, `${t.name}: 降级块之后还有 animation 声明，会覆盖 animation:none`)
    assert.equal(/transition\s*:/.test(tail), false, `${t.name}: 降级块之后还有 transition 声明，会覆盖 transition:none`)
  }
})
