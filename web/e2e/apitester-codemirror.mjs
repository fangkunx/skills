import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SHOT_DIR = join(__dirname, 'screens', 'apitester')
mkdirSync(SHOT_DIR, { recursive: true })
const shot = (n, name) => join(SHOT_DIR, `${String(n).padStart(2, '0')}-${name}.png`)

const results = []
function report(item, pass, detail = '') {
  results.push({ item, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${item} | ${detail}`)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })

const consoleErrors = []
const pageErrors = []
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
page.on('pageerror', (err) => pageErrors.push(String(err)))

try {
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForTimeout(1500)

  // Navigate to the ApiTester view via sidebar nav (Promotion icon item, text contains "API")
  const navItem = page.locator('.el-menu-item').filter({ hasText: 'API' }).first()
  await navItem.waitFor({ state: 'visible', timeout: 15000 })
  await navItem.click()
  await page.waitForTimeout(1200)

  // ---- 1. CodeMirror renders ----
  const reqEditor = page.locator('.editor-dropdown .cm-editor')
  await reqEditor.waitFor({ state: 'visible', timeout: 15000 })
  await page.screenshot({ path: shot(1, 'view-initial'), fullPage: false })

  // Load example JSON (backend down -> editor may be empty)
  const loadBtn = page.locator('.panel-actions .el-button').filter({ hasText: /示例|Example/ }).first()
  await loadBtn.click()
  await page.waitForTimeout(600)
  await page.screenshot({ path: shot(2, 'loaded-example'), fullPage: false })

  const gutters = await page.locator('.editor-dropdown .cm-editor .cm-gutters').count()
  const lineNumbers = await page.locator('.editor-dropdown .cm-editor .cm-gutters .cm-lineNumbers').count()
  const editorInfo = await page.evaluate(() => {
    const el = document.querySelector('.editor-dropdown .cm-editor')
    if (!el) return null
    const cs = getComputedStyle(el)
    return { bg: cs.backgroundColor, color: cs.color }
  })
  const hasGutter = gutters > 0 && lineNumbers > 0
  const lightBg = editorInfo && editorInfo.bg === 'rgb(253, 253, 254)'
  const darkText = editorInfo && editorInfo.color === 'rgb(31, 35, 40)'
  report('1. CodeMirror renders (gutter + light bg + dark text)',
    hasGutter && lightBg && darkText,
    `gutters=${gutters} lineNumbers=${lineNumbers} bg=${editorInfo?.bg} text=${editorInfo?.color}`)
  if (!(hasGutter && lightBg && darkText)) await page.screenshot({ path: shot('1-fail', 'cm-render-fail'), fullPage: false })

  // Syntax colors — replace content with JSON covering all token types
  await page.locator('.editor-dropdown .cm-content').click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
  await page.keyboard.type('{"a":1,"b":[1,2,3],"c":true,"s":"hi"}')
  await page.waitForTimeout(400)

  const tokens = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.editor-dropdown .cm-editor .cm-line span')]
    return spans.map((s) => ({ text: s.textContent, color: getComputedStyle(s).color }))
  })
  const colorFor = (txt) => tokens.find((t) => t.text === txt)?.color
  const cProperty = colorFor('"a"')
  const cString = colorFor('"hi"')
  const cNumber = colorFor('1')
  const cBool = tokens.find((t) => t.text === 'true')?.color
  const colorOk =
    cProperty === 'rgb(5, 80, 174)' && // #0550ae
    cString === 'rgb(163, 21, 21)' &&  // #a31515
    cNumber === 'rgb(9, 134, 88)' &&   // #098658
    cBool === 'rgb(0, 0, 255)'         // #0000ff
  report('1b. Light-theme syntax colors (keys/strings/numbers/bools)',
    colorOk,
    `prop=${cProperty} str=${cString} num=${cNumber} bool=${cBool}`)
  if (!colorOk) await page.screenshot({ path: shot('1b-fail', 'syntax-colors-fail'), fullPage: false })

  // ---- 2. Format works ----
  await page.locator('.format-btn').click()
  await page.waitForTimeout(600)
  const formatted = await page.evaluate(() =>
    document.querySelector('.editor-dropdown .cm-content')?.textContent ?? '')
  const pretty = formatted.includes('\n') && formatted.includes('  "a": 1')
  const respPlaceholder = await page.locator('.response-dropdown .placeholder').isVisible().catch(() => false)
  const respHasTag = await page.locator('.response-dropdown .el-tag').count()
  await page.screenshot({ path: shot(3, 'formatted'), fullPage: false })
  report('2. Format -> pretty-printed multi-line', pretty, `content=${JSON.stringify(formatted)}`)
  report('2b. Response box unaffected (placeholder, no status)', respPlaceholder && respHasTag === 0,
    `placeholderVisible=${respPlaceholder} tags=${respHasTag}`)

  // ---- 3. Focus ring ----
  await page.locator('.editor-dropdown .cm-content').click({ position: { x: 10, y: 10 } })
  await page.waitForTimeout(500)
  const focusStyle = await page.evaluate(() => {
    const w = document.querySelector('.editor-dropdown .editor-wrap')
    if (!w) return null
    const cs = getComputedStyle(w)
    return { borderColor: cs.borderColor, boxShadow: cs.boxShadow }
  })
  const ringOk = focusStyle && (focusStyle.borderColor === 'rgb(64, 158, 255)' || /64, 158, 255/.test(focusStyle.boxShadow))
  await page.screenshot({ path: shot(4, 'focus-ring'), fullPage: false })
  report('3. Focus ring (blue glow border)', !!ringOk, `border=${focusStyle?.borderColor} shadow=${focusStyle?.boxShadow}`)
  if (!ringOk) await page.screenshot({ path: shot('3-fail', 'focus-ring-fail'), fullPage: false })

  // ---- 4. Bracket matching ----
  // Caret at doc start (position 0, before the opening "{") triggers match of the pair
  await page.locator('.editor-dropdown .cm-content').click()
  await page.keyboard.press('Control+Home')
  await page.waitForTimeout(500)
  const bracket = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.editor-dropdown .cm-editor .cm-matchingBracket')]
    const bgs = els.map((e) => getComputedStyle(e).backgroundColor)
    return { count: els.length, bgs }
  })
  const bracketOk = bracket.count === 2 && bracket.bgs.every((b) => b === 'rgb(207, 232, 255)')
  await page.screenshot({ path: shot(5, 'bracket-match'), fullPage: false })
  report('4. Bracket matching (#cfe8ff pair highlight)',
    bracketOk, `count=${bracket.count} bgs=${JSON.stringify(bracket.bgs)}`)
  if (!bracketOk) await page.screenshot({ path: shot('4-fail', 'bracket-fail'), fullPage: false })

  // ---- 5. Right-click context menu (request editor) ----
  await page.locator('.editor-dropdown .cm-content').click({ button: 'right', position: { x: 60, y: 40 } })
  await page.waitForTimeout(600)
  const reqMenu = await page.evaluate(() => {
    const menus = [...document.querySelectorAll('.el-dropdown__menu')].filter((m) => m.offsetParent !== null)
    if (!menus.length) return null
    const items = [...menus[0].querySelectorAll('.el-dropdown-menu__item')].map((i) => ({
      text: i.textContent.trim(),
      disabled: i.classList.contains('is-disabled'),
    }))
    return { count: menus.length, items }
  })
  const reqMenuOk = reqMenu && reqMenu.items.length === 3 &&
    ['格式化', '复制', '清空', 'Format', 'Copy', 'Clear'].filter((x) => reqMenu.items.some((i) => i.text.includes(x))).length >= 3
  await page.screenshot({ path: shot(6, 'request-context-menu'), fullPage: false })
  report('5. Request editor context menu (Format/Copy/Clear)',
    !!reqMenuOk, `items=${JSON.stringify(reqMenu?.items)}`)

  // Right-click empty response box -> Copy (disabled)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  await page.locator('.response-dropdown .editor-wrap').click({ button: 'right', position: { x: 60, y: 40 } })
  await page.waitForTimeout(600)
  const respMenu = await page.evaluate(() => {
    const menus = [...document.querySelectorAll('.el-dropdown__menu')].filter((m) => m.offsetParent !== null)
    if (!menus.length) return null
    return [...menus[0].querySelectorAll('.el-dropdown-menu__item')].map((i) => ({
      text: i.textContent.trim(),
      disabled: i.classList.contains('is-disabled'),
    }))
  })
  const respMenuOk = respMenu && respMenu.length === 1 && respMenu[0].disabled &&
    (respMenu[0].text.includes('Copy') || respMenu[0].text.includes('复制'))
  await page.screenshot({ path: shot(7, 'response-context-menu'), fullPage: false })
  report('5b. Response context menu (Copy disabled)', !!respMenuOk, `items=${JSON.stringify(respMenu)}`)
  await page.keyboard.press('Escape')

  // ---- 6. Send button + no editor console errors ----
  const sendBtn = page.locator('.send-bar .el-button--primary')
  const sendVisible = await sendBtn.isVisible().catch(() => false)
  const sendText = sendVisible ? (await sendBtn.textContent()).trim() : ''
  const sendOk = sendVisible && /发送|Send/.test(sendText)
  await page.screenshot({ path: shot(8, 'send-bar'), fullPage: false })
  report('6. Send button renders', sendOk, `text=${sendText}`)

  const editorErrors = [...consoleErrors, ...pageErrors].filter((e) =>
    /codemirror|CodeMirror|cm-|editor|vue-codemirror|Extension|StateEffect|transaction/i.test(e))
  report('6b. No editor-related console errors', editorErrors.length === 0,
    `editorErrors=${JSON.stringify(editorErrors)}`)
  console.log('\n--- all console errors (expected: proxy/fetch only) ---')
  consoleErrors.forEach((e) => console.log('  [console]', e))
  pageErrors.forEach((e) => console.log('  [pageerror]', e))

  console.log('\n--- SUMMARY ---')
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.item}`)
  const failed = results.filter((r) => !r.pass).length
  console.log(`\nTOTAL: ${results.length} checks, ${failed} failed`)
  console.log(`Screenshots: ${SHOT_DIR}`)
  process.exitCode = failed > 0 ? 1 : 0
} catch (e) {
  console.error('FATAL:', e)
  await page.screenshot({ path: shot('fatal', 'fatal-error'), fullPage: true }).catch(() => {})
  process.exitCode = 1
} finally {
  await browser.close()
}
