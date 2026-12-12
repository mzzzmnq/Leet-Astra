const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const source = readFileSync(join(__dirname, '../openleet.user.js'), 'utf8');
const base = 'http://127.0.0.1:8080';
const defaultProblem = {
  slug: 'two-sum',
  title: '1. 两数之和',
  difficulty: '简单',
  url: 'https://leetcode.cn/problems/two-sum/',
};
const defaultResponse = {
  note: { id: 42, title: '1. 两数之和' },
  problem_created: true,
  note_created: true,
};

function setup(overrides = {}) {
  const focuses = [];
  function control(name, props = {}) {
    return {
      ...props,
      events: {},
      addEventListener(event, handler) { this.events[event] = handler; },
      focus() { focuses.push(name); },
    };
  }
  const button = control('import', { disabled: false });
  const saveButton = control('gote-save-import', { disabled: false });
  const goteSettings = { open: false };
  const status = { hidden: true, textContent: '' };
  const noteTools = { open: true };
  const address = control('leetnote-url', { value: base });
  const token = control('leetnote-token', { value: '' });
  const includeAi = control('include-ai', { checked: true });
  const settingsButton = control('settings');
  const messages = [];
  const requests = [];
  const listeners = [];
  const sent = (index = 0) => requests[index] ?? new Promise(resolve => { listeners[index] = resolve; });
  const storage = new Map();
  const settings = [];
  const saved = [];
  const controls = { import: button, 'note-tools': noteTools, settings: settingsButton };
  const context = vm.createContext({
    $: name => controls[name],
    URL,
    TextEncoder,
    crypto: webcrypto,
    store: {
      get: (key, fallback) => storage.get(key) ?? fallback,
      set: (key, value) => { storage.set(key, structuredClone(value)); return true; },
    },
    cfg: { leetnoteUrl: base + '/', leetnoteToken: ' ln_test ', includeAi: true },
    DEFAULTS: { leetnoteUrl: base },
    goteSettings,
    goteImportStatus: status,
    goteSaveImportButton: saveButton,
    leetnoteUrlInput: address,
    leetnoteTokenInput: token,
    includeAiEl: includeAi,
    saveCfg: () => { saved.push({ ...context.cfg }); return true; },
    addMessage: (_, textContent) => {
      const message = { textContent };
      messages.push(message);
      return message;
    },
    settingsVisibility: { setVisible: value => settings.push(value) },
    hasGM: () => true,
    GM_xmlhttpRequest: request => {
      listeners[requests.length]?.(request);
      requests.push(request);
    },
    history: [
      { role: 'assistant', status: 'complete', content: '已完成的 AI 讲解' },
      { role: 'assistant', status: 'error', content: '未完成的回答' },
    ],
    readCode: () => ({ code: 'def solve():\n    return 1\n', lang: 'Python 3' }),
    readLanguageLabel: () => null,
    readProblem: () => defaultProblem,
    scroll() {},
    syncConversation() {},
    ...overrides,
  });
  vm.runInContext(source.slice(source.indexOf('  function gmFetch('), source.indexOf('  async function probeLeetNoteServices(')), context);
  vm.runInContext(source.slice(source.indexOf('  const DIFFICULTY_MAP'), source.indexOf('  /* ------------------------------------------------------------------- wiring */')), context);
  vm.runInContext(source.slice(source.indexOf('  $("import").addEventListener'), source.indexOf('  $("start-leetnote").addEventListener')), context);
  vm.runInContext(source.slice(source.indexOf('  leetnoteUrlInput.addEventListener'), source.indexOf('  // Reflect stored config')), context);
  return { context, button, saveButton, messages, requests, sent, storage, settings, goteSettings, status, noteTools, address, token, includeAi, saved, focuses };
}

function respond(request, status, data) {
  request.onload({ status, responseText: JSON.stringify(data) });
}

test('imports the current problem and complete code with Gote credentials', async () => {
  const { context, messages, requests, sent } = setup();
  const pending = context.importToLeetNote();
  await sent();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, base + '/api/v1/import/note');
  assert.equal(requests[0].headers.Authorization, 'Bearer ln_test');
  assert.equal(requests[0].headers['Content-Type'], 'application/json');
  const { request_id, ...body } = JSON.parse(requests[0].data);
  assert.match(request_id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.deepEqual(body, {
    problem: {
      title_slug: 'two-sum',
      title: '两数之和',
      leetcode_id: 1,
      difficulty: 'Easy',
      url: defaultProblem.url,
    },
    content_md: '已完成的 AI 讲解',
    solutions: [{ language: 'python', code: 'def solve():\n    return 1\n' }],
    source: 'openleet',
  });
  respond(requests[0], 201, defaultResponse);
  await pending;
  assert.match(messages[0].textContent, /新建刷题笔记「1. 两数之和」.*题目一并新建/);
});

test('uses the selected language when Monaco reports plaintext and recognizes a replayed import', async () => {
  const { context, messages, requests, sent } = setup({
    readCode: () => ({ code: 'int solve() {}', lang: 'plaintext' }),
    readLanguageLabel: () => 'C++20',
  });
  const pending = context.importToLeetNote();
  await sent();
  assert.deepEqual(JSON.parse(requests[0].data).solutions, [{ language: 'cpp', code: 'int solve() {}' }]);
  respond(requests[0], 200, { ...defaultResponse, problem_created: false, note_created: false });
  await pending;
  assert.match(messages[0].textContent, /上次已存入 Gote.*未重复创建/);
  assert.doesNotMatch(messages[0].textContent, /更新/);
});

test('omits unavailable optional fields and can import a problem without a solution', async () => {
  const { context, requests, sent } = setup({
    cfg: { leetnoteToken: 'ln_test', includeAi: false },
    readProblem: () => ({ slug: 'outside-id-range', title: '10000. Title' }),
    readCode: () => ({ code: ' \n', lang: null, codeIncomplete: true }),
  });
  const pending = context.importToLeetNote();
  await sent();
  const { request_id, ...body } = JSON.parse(requests[0].data);
  assert.ok(request_id);
  assert.deepEqual(body, {
    problem: { title_slug: 'outside-id-range', title: '10000. Title', difficulty: '' },
    content_md: '',
    solutions: [],
    source: 'openleet',
  });
  respond(requests[0], 201, defaultResponse);
  await pending;
});

test('opens Gote settings with an inline explanation and focuses a missing token', async () => {
  const { button, settings, goteSettings, status, noteTools, messages, requests, focuses } = setup({ cfg: {} });
  await button.events.click();
  assert.deepEqual(settings, [true]);
  assert.equal(goteSettings.open, true);
  assert.equal(noteTools.open, false);
  assert.equal(status.hidden, false);
  assert.match(status.textContent, /尚未存入 Gote.*保存并存入 Gote/);
  assert.deepEqual(focuses, ['leetnote-token']);
  assert.equal(messages.length, 0);
  assert.equal(requests.length, 0);
});

test('saves edits under the existing settings keys and imports from settings', async () => {
  const { button, saveButton, address, token, includeAi, saved, settings, status, requests, sent } = setup({ cfg: {} });
  await button.events.click();
  address.value = ' https://gote.example/proxy/ ';
  address.events.input();
  assert.equal(saved.at(-1).leetnoteUrl, 'https://gote.example/proxy/');
  token.value = ' Authorization: bearer ln_test ';
  token.events.input();
  assert.equal(saved.at(-1).leetnoteToken, 'ln_test');
  includeAi.checked = false;
  includeAi.events.change();
  assert.equal(saved.at(-1).includeAi, false);
  assert.equal(requests.length, 0);

  const pending = saveButton.events.click();
  await sent();
  assert.deepEqual(settings, [true, false]);
  assert.equal(status.hidden, true);
  assert.equal(token.value, 'ln_test');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://gote.example/proxy/api/v1/import/note');
  assert.equal(requests[0].headers.Authorization, 'Bearer ln_test');
  assert.equal(JSON.parse(requests[0].data).content_md, '');
  assert.equal(saveButton.disabled, true);
  respond(requests[0], 201, defaultResponse);
  await pending;
  assert.equal(saveButton.disabled, false);
});

test('keeps settings open and sends no request with an invalid token or API address', async () => {
  const { saveButton, address, token, settings, status, requests, focuses } = setup();
  token.value = 'ln_…';
  await saveButton.events.click();
  assert.match(status.textContent, /请输入以 ln_ 开头的完整 Gote 令牌/);
  assert.equal(focuses.at(-1), 'leetnote-token');

  token.value = 'Bearer ln_test';
  address.value = 'file:///gote';
  await saveButton.events.click();
  assert.match(status.textContent, /请输入有效的 Gote API 地址/);
  assert.equal(focuses.at(-1), 'leetnote-url');
  assert.deepEqual(settings, [true, true]);
  assert.equal(requests.length, 0);
});

test('reports a storage failure inside settings and does not submit the import', async () => {
  const { saveButton, token, status, requests, settings } = setup({ saveCfg: () => false });
  token.value = 'ln_test';
  await saveButton.events.click();
  assert.match(status.textContent, /尚未存入 Gote.*无法保存 Gote 设置/);
  assert.equal(status.hidden, false);
  assert.deepEqual(settings, []);
  assert.equal(requests.length, 0);
});

test('guides the user when the full code or language is unavailable', async () => {
  const partialCode = setup({ readCode: () => ({ code: 'return 1', lang: 'python', codeIncomplete: true }) });
  await partialCode.context.importToLeetNote();
  assert.match(partialCode.messages[0].textContent, /只读到了编辑器里可见的代码/);
  assert.equal(partialCode.requests.length, 0);

  const noLanguage = setup({ readCode: () => ({ code: 'return 1', lang: 'plaintext' }) });
  await noLanguage.context.importToLeetNote();
  assert.match(noLanguage.messages[0].textContent, /重新选择语言/);
  assert.equal(noLanguage.requests.length, 0);
});

test('reports authentication and validation errors and rejects an unexpected success body', async () => {
  for (const [status, responseText, hint] of [
    [401, '{}', /令牌无效或已被吊销/],
    [422, '{"error":{"message":"code 长度不能超过 50000"}}', /HTTP 422.*code 长度不能超过 50000/],
    [404, 'Not found', /HTTP 404.*\/api\/v1\/import\/note/],
    [200, '<html>Gote</html>', /无法识别的导入结果/],
    [200, 'null', /无法识别的导入结果/],
  ]) {
    const { context, messages, requests, button, sent } = setup();
    const pending = context.importToLeetNote();
    await sent();
    requests[0].onload({ status, responseText });
    await pending;
    assert.match(messages[0].textContent, hint);
    assert.equal(button.disabled, false);
  }
});

test('allows retry after a request fails and suppresses clicks while a request is pending', async () => {
  const { context, messages, requests, button, sent } = setup();
  const first = context.importToLeetNote();
  await context.importToLeetNote();
  await sent();
  assert.equal(button.disabled, true);
  assert.equal(requests.length, 1);
  requests[0].onerror();
  await first;
  assert.match(messages[0].textContent, /连不上 Gote/);
  assert.equal(button.disabled, false);

  const second = context.importToLeetNote();
  await sent(1);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].data, requests[0].data);
  respond(requests[1], 201, defaultResponse);
  await second;
  assert.match(messages[1].textContent, /新建刷题笔记/);
  assert.equal(button.disabled, false);
  const third = context.importToLeetNote();
  await sent(2);
  assert.notEqual(JSON.parse(requests[2].data).request_id, JSON.parse(requests[1].data).request_id);
  respond(requests[2], 201, defaultResponse);
  await third;
});

test('reuses uncertain import IDs across reloads, stores no secrets, and clears replays', async () => {
  const first = setup();
  const pending = first.context.importToLeetNote();
  const initialRequest = await first.sent();
  initialRequest.ontimeout();
  await pending;
  const stored = first.storage.get('gote-pending-imports');
  assert.equal(stored.length, 1);
  assert.deepEqual(Object.keys(stored[0]).sort(), ['hash', 'id']);
  assert.match(stored[0].hash, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(stored), /ln_test|def solve|AI 讲解|two-sum/);

  const reloaded = setup({ store: first.context.store });
  const retry = reloaded.context.importToLeetNote();
  const replay = await reloaded.sent();
  assert.equal(replay.data, initialRequest.data);
  respond(replay, 200, { ...defaultResponse, problem_created: false, note_created: false });
  await retry;
  assert.equal(first.storage.get('gote-pending-imports').length, 0);
  const fresh = reloaded.context.importToLeetNote();
  const another = await reloaded.sent(1);
  assert.notEqual(JSON.parse(another.data).request_id, JSON.parse(replay.data).request_id);
  respond(another, 201, defaultResponse);
  await fresh;
});

test('uncertain responses keep separate retry IDs per payload, server and token', async () => {
  const h = setup();
  async function attempt(status = 502) {
    const index = h.requests.length;
    const pending = h.context.importToLeetNote();
    const req = await h.sent(index);
    respond(req, status, { error: { message: 'import failed' } });
    await pending;
    return JSON.parse(req.data).request_id;
  }
  const original = await attempt();
  assert.equal(await attempt(200), original);
  h.context.cfg.includeAi = false;
  assert.notEqual(await attempt(), original);
  h.context.cfg.includeAi = true;
  h.context.cfg.leetnoteToken = 'ln_other';
  assert.notEqual(await attempt(), original);
  h.context.cfg.leetnoteToken = 'ln_test';
  h.context.cfg.leetnoteUrl = 'https://gote.example';
  assert.notEqual(await attempt(), original);
  h.context.cfg.leetnoteUrl = base;
  assert.equal(await attempt(409), original);
  assert.notEqual(await attempt(), original);
});
