const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../openleet.user.js'), 'utf8');
function setup(saved) {
  const writes = [], requests = [];
  const context = vm.createContext({
    store: { get: () => saved, set: (key,value) => writes.push(JSON.parse(JSON.stringify(value))) },
    GM_xmlhttpRequest: request => { requests.push(request); request.onload({status:200,responseText:'data: {"choices":[{"delta":{"content":"ok","reasoning":"think"}}]}\n\ndata: [DONE]\n\n'}); },
  });
  vm.runInContext(source.slice(source.indexOf('  const DEFAULTS ='), source.indexOf('  /* ----------------------------------------------------------------- skills */')), context);
  vm.runInContext(source.slice(source.indexOf('  function errorText('), source.indexOf('  /* ------------------------------------------------------------------- style */')), context);
  return { context, writes, requests, state: () => JSON.parse(vm.runInContext('JSON.stringify(cfg)', context)) };
}
test('retired OpenCode keys never migrate into a free provider', () => {
  const h=setup({baseUrl:'https://opencode.ai/zen/go/v1', model:'paid-model', apiKey:'old-secret', keys:{opencode:'old-secret',zhipu:'keep-zhipu'},mode:'knowledge',leetnoteToken:'keep-note'});
  const c=h.state();
  assert.equal(c.model,'nvidia/nemotron-3-ultra-550b-a55b:free');
  assert.equal(c.keys.zhipu,undefined);
  assert.equal(c.keys.openrouter,'');
  assert.equal(c.apiKey,'');
  assert.equal(c.keys.opencode,undefined);
  assert.equal(c.mode,'knowledge');
  assert.equal(c.leetnoteToken,'keep-note');
  assert.ok(!JSON.stringify(h.writes).includes('old-secret'));
});
test('retired Zhipu credentials do not transfer to OpenAI or OpenRouter', () => {
  const h=setup({baseUrl:'https://open.bigmodel.cn/api/paas/v4/',apiKey:'legacy-zhipu',model:'glm-4.7'});
  assert.deepEqual(h.state().keys,{openai:'',openrouter:''});
  assert.equal(h.state().baseUrl,'https://openrouter.ai/api/v1');
});
test('OpenRouter keeps its own key and uses explicit free ID without subscription headers', async () => {
  const h=setup({baseUrl:'https://openrouter.ai/api/v1',keys:{openai:'g-secret',openrouter:'r-secret'},model:'recursive/flint-v1.1:free',reasoningEffort:'high'});
  const tokens=[], reasoning=[];
  await h.context.directChat({model:h.state().model,messages:[],provider:{max_price:{prompt:1,completion:2,request:3}}},x=>tokens.push(x),x=>reasoning.push(x));
  assert.equal(h.requests[0].url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(h.requests[0].headers.authorization,'Bearer r-secret');
  assert.equal(h.requests[0].headers['x-opencode-session'],undefined);
  assert.equal(JSON.parse(h.requests[0].data).model,'recursive/flint-v1.1:free');
  assert.equal(JSON.parse(h.requests[0].data).reasoning_effort,undefined);
  assert.deepEqual(JSON.parse(h.requests[0].data).provider, {max_price:{prompt:0,completion:0,request:0}});
  assert.deepEqual(tokens,['ok']);
  assert.deepEqual(reasoning,['think']);
  await h.context.checkKey();
  assert.equal(h.requests.length,1);
});
test('unknown endpoint credentials are cleared before choosing a supported endpoint', () => {
  const h=setup({baseUrl:'https://example.org/api',apiKey:'unrelated-secret'});
  assert.deepEqual(h.state().keys,{openai:'',openrouter:''});
  assert.equal(h.state().apiKey,'');
  assert.equal(h.state().baseUrl,'https://openrouter.ai/api/v1');
});

for (const model of ['minimax/minimax-m3.1-flash:free', 'minimax/minimax-m3.1-flash']) {
  test('retired MiniMax selection migrates to a free model: ' + model, () => {
    const h=setup({baseUrl:'https://openrouter.ai/api/v1',model,keys:{openrouter:'keep-key'},mode:'knowledge',leetnoteToken:'keep-note'});
    assert.equal(h.state().model,'nvidia/nemotron-3-ultra-550b-a55b:free');
    assert.equal(h.state().keys.openrouter,'keep-key');
    assert.equal(h.state().mode,'knowledge');
    assert.equal(h.state().leetnoteToken,'keep-note');
    assert.equal(h.writes.at(-1).model,h.state().model);
    assert.equal(h.requests.length,0);
  });
  test('retired or paid MiniMax cannot be requested: ' + model, async () => {
    const h=setup({baseUrl:'https://openrouter.ai/api/v1',keys:{openrouter:'test-key'}});
    await assert.rejects(h.context.directChat({model,messages:[]},()=>{},()=>{}), /免费列表/);
    assert.equal(h.requests.length,0);
  });
}

test('OpenAI sends only its key and valid model-specific effort to the official endpoint', async () => {
  for (const [model, selected, expected] of [
    ['gpt-6.2-sol','high','high'], ['gpt-6.2-astra','none',undefined],
    ['gpt-6.1-terra','none','none'], ['gpt-6-luna','',undefined],
  ]) {
    const h=setup({model,reasoningEffort:selected,keys:{openai:'openai-test',openrouter:'router-test'}});
    await h.context.directChat({model,messages:[],provider:{},reasoning_effort:'unexpected'},()=>{},()=>{});
    const request=h.requests[0], body=JSON.parse(request.data);
    assert.equal(request.url,'https://api.openai.com/v1/chat/completions');
    assert.equal(request.headers.authorization,'Bearer openai-test');
    assert.equal(body.reasoning_effort,expected);
    assert.equal(body.model,model);
    assert.equal(body.provider,undefined);
    await assert.rejects(h.context.directChat({model:'unknown',messages:[]},()=>{},()=>{}),/OpenAI/);
    assert.equal(h.requests.length,1);
  }
});

test('OpenRouter payment errors advise switching free models and retain the service error', () => {
  const h=setup({baseUrl:'https://openrouter.ai/api/v1'});
  const message=h.context.errorText(402, JSON.stringify({error:{message:'Insufficient credits'}}));
  assert.match(message,/切换其他免费模型/);
  assert.match(message,/Insufficient credits/);
  assert.match(h.context.errorText(429,'Rate limit exceeded'),/HTTP 429.*Rate limit exceeded/);
});
