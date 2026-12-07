import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assertNoLinks, preflight } from '../../scripts/path-policy.mjs';

const { root, localDriveVerified } = preflight();
const project = path.resolve(root);
const under = (target) => {
  const absolute = path.resolve(target);
  if (!absolute.toLowerCase().startsWith(project.toLowerCase() + path.sep))
    throw Error('All browser outputs must be under the project root');
  if (existsSync(absolute)) assertNoLinks(absolute);
  return absolute;
};
if (
  !localDriveVerified ||
  !root.startsWith('D:/') ||
  path.resolve(process.env.TEMP ?? '.') !== path.join(project, 'temp')
)
  throw Error('Source the D checkout environment before launching Chrome');
const profile = mkdtempSync(under(path.join(project, 'temp', 'r08-chrome-')));
const report = under(path.join(project, 'reports', 'dev-r08-browser'));
const codePath = under(process.argv[2] ?? '');
if (
  !path.basename(path.dirname(codePath)).startsWith('r08-bootstrap-') ||
  path.basename(codePath) !== 'bootstrap-code.txt'
)
  throw Error('Use the fixture registration code file');
const code = readFileSync(codePath, 'utf8').trim();
assert.match(code, /^[a-f0-9]{64}$/);
mkdirSync(report, { recursive: true });
const cache = path.join(profile, 'cache'),
  local = path.join(profile, 'local'),
  roaming = path.join(profile, 'roaming');
for (const directory of [cache, local, roaming]) mkdirSync(directory);

const binary = under(
  path.join(
    project,
    'tools',
    'r08-chrome-testing',
    'chrome-win64',
    'chrome.exe',
  ),
);
if (!existsSync(binary)) throw Error('D-drive Chrome for Testing is missing');
const chromeLog = openSync(path.join(profile, 'chrome.log'), 'wx');
const chrome = spawn(
  binary,
  [
    '--headless',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-extensions',
    '--disable-crash-reporter',
    '--disable-breakpad',
    '--no-default-browser-check',
    '--no-first-run',
    '--disable-gpu-shader-disk-cache',
    '--disable-gpu',
    '--disable-features=MediaRouter,OptimizationHints',
    '--enable-logging=stderr',
    '--disable-background-mode',
    '--proxy-server=direct://',
    '--window-size=1280,850',
    '--lang=ja',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    '--disk-cache-dir=' + cache,
    '--crash-dumps-dir=' + path.join(profile, 'crash'),
    'about:blank',
  ],
  {
    windowsHide: true,
    stdio: ['ignore', chromeLog, chromeLog],
    env: {
      ...process.env,
      USERPROFILE: profile,
      APPDATA: roaming,
      LOCALAPPDATA: local,
    },
  },
);
closeSync(chromeLog);

async function until(check, label) {
  for (let tries = 0; tries < 240; tries++) {
    if (chrome.exitCode != null)
      throw Error('Chrome exited before completing the test');
    const result = await check();
    if (result) return result;
    await delay(250);
  }
  throw Error('Timed out waiting for ' + label);
}

let ws;
let browser;
try {
  const endpoint = await until(() => {
    const file = path.join(profile, 'DevToolsActivePort');
    return existsSync(file) && readFileSync(file, 'utf8').trim();
  }, 'Chrome DevTools');
  const [port, browserPath] = endpoint.split(/\r?\n/);
  const version = await fetch(
    'http://127.0.0.1:' + port + '/json/version',
  ).then((res) => res.json());
  const tabs = await fetch('http://127.0.0.1:' + port + '/json/list').then(
    (res) => res.json(),
  );
  ws = new WebSocket(
    tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl,
  );
  browser = new WebSocket('ws://127.0.0.1:' + port + browserPath);
  await Promise.all(
    [ws, browser].map(
      (socket) =>
        new Promise((resolve, reject) => {
          socket.addEventListener('open', resolve, { once: true });
          socket.addEventListener('error', reject, { once: true });
        }),
    ),
  );
  let counter = 0;
  const inflight = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const pending = inflight.get(message.id);
    if (!pending) return;
    inflight.delete(message.id);
    if (message.error) pending.reject(Error(message.error.message));
    else pending.resolve(message.result);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++counter;
      inflight.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const reply = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (reply.exceptionDetails)
      throw Error('Browser assertion raised an exception');
    return reply.result.value;
  }
  async function screenshot(name) {
    const result = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    writeFileSync(
      path.join(report, name + '.png'),
      Buffer.from(result.data, 'base64'),
    );
  }
  async function click(label) {
    assert.equal(
      await evaluate(
        'Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()===' +
          JSON.stringify(label) +
          ')?.click() ?? true',
      ),
      true,
    );
  }
  async function waitFor(selector, text) {
    await until(
      () =>
        evaluate(
          'document.querySelector(' +
            JSON.stringify(selector) +
            ')?.textContent.includes(' +
            JSON.stringify(text) +
            ')',
        ),
      text,
    );
  }
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('WebAuthn.enable');
  await send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      automaticPresenceSimulation: true,
      isUserVerified: true,
    },
  });
  await send('Page.navigate', { url: 'http://localhost:8790/' });
  await waitFor('#screen', 'スタッフ用パスキー');
  await screenshot('01-sign-in');
  await evaluate(
    'document.querySelector("[name=code]").value=' + JSON.stringify(code),
  );
  await click('パスキーを登録');
  await waitFor('#status', '登録しました');
  await click('パスキーでログイン');
  await waitFor('#screen', '環境と運用ゲート');
  assert.equal(
    await evaluate('document.cookie.includes("astro_r08_staff")'),
    false,
  );
  assert.equal(
    await evaluate(
      'Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="本番環境の変更").disabled',
    ),
    true,
  );
  await screenshot('02-dashboard');
  await click('追加認証');
  await waitFor('#status', '追加認証が完了');
  for (const [area, heading, file] of [
    ['sources', '情報源管理', '03-sources'],
    ['ads', '広告管理', '04-campaigns'],
    ['announcements', 'お知らせ管理', '05-announcements'],
    ['budget', 'コスト・使用量', '06-budget'],
    ['emergency', '緊急停止', '07-emergency'],
  ]) {
    await evaluate(
      'document.querySelector(' +
        JSON.stringify('a[href="/admin/' + area + '"]') +
        ').click()',
    );
    await waitFor('#title', heading);
    await until(
      () => evaluate('!!document.querySelector("#screen section")'),
      'page data',
    );
    await screenshot(file);
  }
  await click('ログアウト');
  await waitFor('#screen', 'スタッフ用パスキー');
  assert.equal(
    await evaluate('fetch("/v1/admin/dashboard").then(res=>res.status)'),
    401,
  );
  writeFileSync(
    path.join(report, 'result.json'),
    JSON.stringify(
      {
        browser: version.Browser,
        viewport: [1280, 800],
        profile,
        passed: [
          'synthetic passkey registration',
          'login',
          'HttpOnly session',
          'reauthentication',
          'remote gate',
          'five data views',
          'logout and API denial',
        ],
      },
      null,
      2,
    ),
  );
  console.log('R08 Chrome smoke passed. ' + report);
} finally {
  if (browser?.readyState === WebSocket.OPEN) {
    browser.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await delay(750);
  }
  ws?.close();
  browser?.close();
  if (chrome.exitCode == null) chrome.kill();
}
