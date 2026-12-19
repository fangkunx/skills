import { chromium } from 'playwright'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 120)) })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1500)
await page.locator('.el-menu-item').filter({ hasText: 'API' }).first().click()
await page.waitForTimeout(1000)

// Set payload and format to get a stable doc
const editor = page.locator('.editor-dropdown .cm-content')
await editor.click()
await page.keyboard.press('Control+A')
await page.keyboard.type('{"a":1,"b":[1,2,3],"c":true,"s":"hi"}')
await page.locator('.format-btn').click()
await page.waitForTimeout(500)

// Item 2 verify: per-line readback
const lines = await page.evaluate(() =>
  [...document.querySelectorAll('.editor-dropdown .cm-editor .cm-line')].map((l) => l.textContent))
console.log('FORMATTED LINES:', JSON.stringify(lines, null, 1))

// Item 4 debug: bracket match CSS
await editor.click()
await page.keyboard.press('Control+Home')
await page.waitForTimeout(400)
const css = await page.evaluate(() => {
  const sheets = []
  for (const s of document.styleSheets) {
    try {
      for (const r of s.cssRules) {
        if (r.selectorText && r.selectorText.includes('matchingBracket')) {
          sheets.push({ sel: r.selectorText, css: r.style.cssText })
        }
      }
    } catch {}
  }
  const matches = [...document.querySelectorAll('.cm-matchingBracket')]
  return {
    rules: sheets,
    matches: matches.map((m) => ({
      color: getComputedStyle(m).backgroundColor,
      cls: m.className,
      editorCls: m.closest('.cm-editor')?.className,
    })),
  }
})
console.log('BRACKET CSS RULES:', JSON.stringify(css.rules, null, 1))
console.log('BRACKET MATCHES:', JSON.stringify(css.matches, null, 1))

// Item 5 debug: context menus
await editor.click({ button: 'right', position: { x: 60, y: 40 } })
await page.waitForTimeout(800)
const menuState = await page.evaluate(() => {
  const all = [...document.querySelectorAll('.el-dropdown__menu')]
  return all.map((m) => {
    const r = m.getBoundingClientRect()
    return {
      html: m.outerHTML.slice(0, 300),
      visible: r.width > 0 && r.height > 0,
      offsetParent: !!m.offsetParent,
      display: getComputedStyle(m).display,
      inDoc: document.body.contains(m),
    }
  })
})
console.log('REQ MENU STATE:', JSON.stringify(menuState, null, 1))
const popper = await page.evaluate(() => {
  const p = document.querySelector('.el-popper, [id*="dropdown"], .el-dropdown__popper')
  return p ? { cls: p.className, html: p.outerHTML.slice(0, 400), rect: p.getBoundingClientRect().toJSON() } : null
})
console.log('POPPER:', JSON.stringify(popper, null, 1))
await page.screenshot({ path: 'e2e/screens/apitester/debug-req-menu.png' })

// Response menu
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
await page.locator('.response-dropdown .editor-wrap').click({ button: 'right', position: { x: 60, y: 40 } })
await page.waitForTimeout(800)
const menu2 = await page.evaluate(() => {
  const all = [...document.querySelectorAll('.el-dropdown__menu')]
  return all.map((m) => {
    const r = m.getBoundingClientRect()
    return { html: m.outerHTML.slice(0, 300), visible: r.width > 0 && r.height > 0, offsetParent: !!m.offsetParent, display: getComputedStyle(m).display }
  })
})
console.log('RESP MENU STATE:', JSON.stringify(menu2, null, 1))
await page.screenshot({ path: 'e2e/screens/apitester/debug-resp-menu.png' })

await browser.close()
