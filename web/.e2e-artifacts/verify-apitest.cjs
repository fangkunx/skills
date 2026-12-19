// [AGC:FILE] tool=Cc author=fangkun date=2026-09-10
const { chromium } = require('D:/github.io/skills/web/node_modules/playwright');
const path = require('path');

const ART = 'D:/github.io/skills/web/.e2e-artifacts';
const fs = require('fs');
fs.mkdirSync(ART, { recursive: true });

const results = [];
const shot = async (page, name) => {
  const p = path.join(ART, name);
  await page.screenshot({ path: p, fullPage: false });
  return p;
};
const report = (check, pass, pathOrNote) => {
  results.push({ check, pass, pathOrNote });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${check} | ${pathOrNote}`);
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(15000);

  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.nav-sidebar', { timeout: 20000 });

  // --- navigate to ApiTester ---
  const navItem = page.locator('.nav-sidebar li.el-menu-item', { hasText: /API/i });
  await navItem.first().click();
  try {
    await page.waitForSelector('.api-tester', { timeout: 8000 });
  } catch {
    // fallback: click via text match on all menu items
    await page.locator('.nav-sidebar .el-menu-item span', { hasText: /API/i }).first().click();
    await page.waitForSelector('.api-tester', { timeout: 8000 });
  }
  await page.waitForTimeout(800);

  // ---------- Check 1: light theme + prefill ----------
  const editorBox = page.locator('.json-editor');
  const bgColor = await editorBox.evaluate((el) => getComputedStyle(el).backgroundColor);
  const preColor = await page.locator('.editor-highlight').evaluate((el) => getComputedStyle(el).color);
  let prefill = (await page.locator('.editor-input').inputValue()).trim();
  const s1 = await shot(page, '1-light-theme.png');

  if (!prefill) {
    // populate via Load Example
    await page.locator('.panel-actions .el-button').first().click();
    await page.waitForTimeout(500);
    prefill = (await page.locator('.editor-input').inputValue()).trim();
  }

  const keyColor = await page.locator('.editor-highlight .tok-key').first().evaluate((el) => getComputedStyle(el).color).catch(() => null);
  const strColor = await page.locator('.editor-highlight .tok-string').first().evaluate((el) => getComputedStyle(el).color).catch(() => null);
  const numColor = await page.locator('.editor-highlight .tok-number').first().evaluate((el) => getComputedStyle(el).color).catch(() => null);
  const s1b = await shot(page, '1-light-theme-filled.png');

  const lightOk = bgColor === 'rgb(253, 253, 254)' && preColor === 'rgb(31, 35, 40)';
  const colorsOk = keyColor === 'rgb(5, 80, 174)' && strColor === 'rgb(163, 21, 21)' && numColor === 'rgb(9, 134, 88)';
  const fillOk = prefill.length > 0 && prefill.includes('messages');
  report('1. Light theme + example prefill',
    lightOk && colorsOk && fillOk,
    `${s1b}\n  bg=${bgColor} pre-color=${preColor} key=${keyColor} str=${strColor} num=${numColor} prefill=${fillOk} (editor empty on load, used Load Example)`);

  // ---------- Check 2: format button (minified -> pretty) ----------
  const minified = '{"messages":[{"role":"system","content":"You are a helpful assistant."},{"role":"user","content":"Hello!"}],"temperature":0.7,"max_tokens":100}';
  await page.locator('.editor-input').fill(minified);
  await page.waitForTimeout(300);
  const fmtBtn = page.locator('.panel-actions .format-btn');
  const hasMagicIcon = await fmtBtn.locator('.el-icon').count().then((c) => c > 0);
  await fmtBtn.click();
  await page.waitForTimeout(400);
  const formatted = await page.locator('.editor-input').inputValue();
  const prettyOk = formatted.includes('\n  "messages"') && formatted.includes('\n    "role"');
  const indent2Ok = /^  "messages"/m.test(formatted);
  const s2 = await shot(page, '2-format-pretty.png');
  report('2. Format button (MagicStick) -> pretty-print',
    hasMagicIcon && prettyOk && indent2Ok,
    `${s2}\n  icon=${hasMagicIcon} multiline=${prettyOk} 2-space=${indent2Ok}`);

  // ---------- Check 3: context menus + native menu suppression ----------
  // 3a: native context menu suppression on request editor
  const nativeSuppressed = await editorBox.evaluate((el) => {
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  // 3b: request editor menu
  await editorBox.click({ button: 'right', position: { x: 60, y: 40 } });
  await page.waitForSelector('.el-dropdown-menu', { state: 'visible', timeout: 5000 });
  await page.waitForTimeout(300);
  const reqItems = await page.locator('.el-dropdown-menu__item').allInnerTexts();
  const s3a = await shot(page, '3-input-contextmenu.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const reqMenuOk = reqItems.length === 3 && /格式化|Format/i.test(reqItems.join(' ')) && /复制|Copy/i.test(reqItems.join(' ')) && /清空|Clear/i.test(reqItems.join(' '));

  // 3c: response menu (empty -> copy disabled)
  const respBox = page.locator('.response-display');
  await respBox.click({ button: 'right', position: { x: 60, y: 40 } });
  await page.waitForSelector('.el-dropdown-menu', { state: 'visible', timeout: 5000 });
  await page.waitForTimeout(300);
  const respItems = await page.locator('.el-dropdown-menu__item').allInnerTexts();
  const respDisabled = await page.locator('.el-dropdown-menu__item.is-disabled').count();
  const s3b = await shot(page, '3-response-contextmenu.png');
  await page.keyboard.press('Escape');
  const respMenuOk = respItems.length === 1 && /复制|Copy/i.test(respItems[0]) && respDisabled === 1;
  report('3. Right-click context menus (input + response)',
    nativeSuppressed && reqMenuOk && respMenuOk,
    `${s3a} | ${s3b}\n  nativeMenuPrevented=${nativeSuppressed} reqItems=${JSON.stringify(reqItems)} respItems=${JSON.stringify(respItems)} respDisabledCount=${respDisabled}`);

  // ---------- Check 4: focus ring ----------
  await page.locator('.editor-input').click();
  await page.waitForTimeout(500);
  const focusStyle = await editorBox.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { border: cs.borderColor, shadow: cs.boxShadow };
  });
  const s4 = await shot(page, '4-focus-ring.png');
  const focusOk = focusStyle.border === 'rgb(64, 158, 255)' && focusStyle.shadow.includes('rgba(64, 158, 255, 0.18)');
  report('4. Focus ring on editor',
    focusOk,
    `${s4}\n  border=${focusStyle.border} shadow=${focusStyle.shadow}`);

  // ---------- Check 5: bracket highlight ----------
  const res = await page.locator('.editor-input').evaluate((el) => {
    const text = el.value;
    const idx = text.indexOf('{');
    el.focus();
    el.setSelectionRange(idx, idx);
    return { idx, found: idx >= 0 };
  });
  await page.locator('.editor-input').dispatchEvent('keyup');
  await page.waitForTimeout(600); // let bracket-pop animation settle
  const bracketStyle = await page.locator('.editor-highlight .tok-bracket').first().evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => null);
  const regionCount = await page.locator('.editor-highlight .tok-bracket-region').count().catch(() => 0);
  const bracketCount = await page.locator('.editor-highlight .tok-bracket').count().catch(() => 0);
  const s5 = await shot(page, '5-bracket-highlight.png');
  const bracketOk = res.found && bracketCount >= 2 && bracketStyle === 'rgb(207, 232, 255)' && regionCount > 0;
  report('5. Bracket pair highlight + region tint',
    bracketOk,
    `${s5}\n  brackets=${bracketCount} region=${regionCount} bg=${bracketStyle}`);

  // ---------- Check 6: send button state ----------
  const sendBtn = page.locator('.send-bar .el-button');
  const isPrimary = await sendBtn.evaluate((el) => el.classList.contains('el-button--primary'));
  const disabledInitially = await sendBtn.isDisabled().catch(() => true);
  const s6 = await shot(page, '6-send-disabled.png');

  // try to select a model
  let enabledAfterSelect = false;
  let modelCount = 0;
  await page.locator('.model-select').click();
  await page.waitForTimeout(600);
  modelCount = await page.locator('.el-select-dropdown__item').count().catch(() => 0);
  const s6b = await shot(page, '6-model-dropdown.png');
  if (modelCount > 0) {
    await page.locator('.el-select-dropdown__item').first().click();
    await page.waitForTimeout(500);
    enabledAfterSelect = !(await sendBtn.isDisabled());
    const s6c = await shot(page, '6-send-enabled.png');
  } else {
    await page.keyboard.press('Escape');
  }
  report('6. Send button enabled only when model selected',
    isPrimary && disabledInitially && (modelCount === 0 || enabledAfterSelect),
    `${s6} | ${s6b}${modelCount > 0 ? ` | ${s6c}` : ''}\n  primaryClass=${isPrimary} disabledNoModel=${disabledInitially} modelsAvailable=${modelCount} enabledAfterSelect=${enabledAfterSelect}`);

  await browser.close();
  console.log('\n===== SUMMARY =====');
  const passed = results.filter((r) => r.pass).length;
  console.log(`${passed}/${results.length} checks passed`);
})();
