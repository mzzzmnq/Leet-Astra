const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.testRequests = [];
      Object.defineProperty(window, 'GM_xmlhttpRequest', {
        get: () => options => {
          window.testRequests.push({ url: options.url, body: JSON.parse(options.data), key: options.headers.authorization });
          options.onload({ status: 200, responseText: 'data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n' });
          return { abort() {} };
        },
        set() {},
      });
    });
    const control = name => page.locator('[data-ocleet="' + name + '"]');
    await page.goto(pathToFileURL(path.resolve(__dirname, '../demo.html')).href + '?ocleet=1');
    await page.keyboard.press('Alt+Shift+A');
    await control('model-shortcut').click();
    await control('apikey').fill('qa-openai');
    await control('model').selectOption('gpt-6.2-astra');
    await control('effort').selectOption('high');
    await control('settings-done').click();
    for (const [mode, prompt] of Object.entries({
      hint: '模式：分步提示', explain: '模式：讲代码', debug: '模式：Debug',
      annotate: '模式：代码批注', knowledge: '模式：Python 知识点',
    })) {
      await page.locator('[data-mode="' + mode + '"]').click();
      if (mode === 'knowledge') {
        await control('input').fill('切片怎么用？');
        await control('send').click();
      }
      const req = await page.evaluate(() => window.testRequests.at(-1));
      assert.equal(req.url, 'https://api.openai.com/v1/chat/completions');
      assert.equal(req.key, 'Bearer qa-openai');
      assert.equal(req.body.model, 'gpt-6.2-astra');
      assert.equal(req.body.reasoning_effort, 'high');
      assert.equal(req.body.messages[0].role, 'developer');
      assert.ok(req.body.messages[0].content.includes(prompt));
    }
    await page.reload();
    await page.keyboard.press('Alt+Shift+A');
    await control('model-shortcut').click();
    assert.equal(await control('effort').inputValue(), 'high');
    assert.equal(await control('model').inputValue(), 'gpt-6.2-astra');
    assert.equal(await control('apikey').inputValue(), '');
    assert.equal(await control('forget-key').isVisible(), true);
    await control('provider').selectOption('openrouter');
    assert.equal(await control('effort').isVisible(), false);
    assert.equal(await control('forget-key').isVisible(), false);
    await control('apikey').fill('qa-router');
    await control('settings-done').click();
    await page.locator('[data-mode="hint"]').click();
    const router = await page.evaluate(() => window.testRequests.at(-1));
    assert.equal(router.key, 'Bearer qa-router');
    assert.equal(router.body.reasoning_effort, undefined);
    assert.deepEqual(router.body.provider.max_price, { prompt: 0, completion: 0, request: 0 });
    assert.deepEqual(errors, []);
    console.log('OpenAI settings, five AI actions, reload and OpenRouter isolation passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
