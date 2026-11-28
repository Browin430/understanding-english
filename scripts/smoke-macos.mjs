import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';

const [, , binary, profile] = process.argv;
const port = 9379;
const child = spawn(binary, ['--user-data-dir=' + profile, '--remote-debugging-port=' + port], { stdio: 'inherit' });
let socket;
async function waitFor(check, message) {
  for (let attempt = 0; attempt < 90; attempt++) {
    const found = await check().catch(() => null);
    if (found) return found;
    await pause(350);
  }
  throw new Error(message);
}
try {
  const target = await waitFor(async () => {
    const response = await fetch('http://127.0.0.1:' + port + '/json/list');
    return (await response.json()).find(page => page.type === 'page' && page.url.includes('index.html'));
  }, 'Packaged Electron window did not open');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let serial = 0;
  const js = (expression) => new Promise((resolve, reject) => {
    const id = ++serial;
    const listener = ({ data }) => {
      const packet = JSON.parse(data);
      if (packet.id !== id) return;
      socket.removeEventListener('message', listener);
      if (packet.error || packet.result.exceptionDetails) reject(new Error(JSON.stringify(packet)));
      else resolve(packet.result.result.value);
    };
    socket.addEventListener('message', listener);
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  const capabilities = await waitFor(() => js('window.linguaLoop && window.linguaLoop.getCapabilities()'), 'Electron IPC unavailable');
  for (const name of ['speechAvailable', 'ocrAvailable', 'translationAvailable', 'ffmpegAvailable']) {
    assert.equal(capabilities[name], true, name);
  }
  await waitFor(() => js('Boolean(document.querySelector(".recent-lesson"))'), 'Offline lesson did not load');
  await js('document.querySelector(".recent-lesson").click(); true');
  await waitFor(() => js('document.querySelector("video")?.readyState >= 2'), 'Bundled lesson video could not be loaded');
  console.log('Packaged window, tools IPC, and offline video verified.');
} finally {
  socket?.close();
  child.kill();
}
