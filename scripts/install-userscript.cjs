// Serve this checkout to the userscript manager without publishing it.
const { createServer } = require('node:http');
const { readFileSync, existsSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { spawn } = require('node:child_process');

const script = readFileSync(resolve(__dirname, '../openleet.user.js'));
const browser = [
  process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA,
].filter(Boolean).map(dir => join(dir, 'Microsoft/Edge/Application/msedge.exe')).find(existsSync);

const server = createServer((request, response) => {
  if (request.url !== '/openleet.user.js' || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': script.length,
  });
  response.end(request.method === 'GET' ? script : undefined);
});
server.listen(0, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + server.address().port + '/openleet.user.js';
  console.log('在装有 Tampermonkey 的浏览器中打开，确认更新后即可关闭此窗口。\n' + url);
  if (browser) {
    const child = spawn(browser, [url], { detached: true, stdio: 'ignore' });
    child.on('error', () => console.error('请在浏览器中打开上面的本地地址。'));
    child.unref();
  }
  setTimeout(() => server.close(), 10 * 60 * 1000).unref();
});
