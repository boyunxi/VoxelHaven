import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_SCRIPT = path.join(__dirname, 'index.js');

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (res.ok) return;
    } catch {
      /* server still starting */
    }
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill('SIGTERM');
  await Promise.race([exited, delay(5000)]);
  if (child.exitCode === null) {
    child.kill('SIGKILL');
  }
}

describe('concurrent registration race', () => {
  it('accepts exactly one of many simultaneous duplicate-identity registrations', { timeout: 30000 }, async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vh-register-race-'));
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    let stderr = '';
    const child = spawn(process.execPath, [SERVER_SCRIPT], {
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...process.env,
        PORT: String(port),
        VOXELHAVEN_DATA_DIR: dataDir,
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });

    try {
      await waitForHttp(`${baseUrl}/api/bridge/config`, 15000);

      const payload = { displayName: '并发竞态昵称', password: 'secret123' };
      const responses = await Promise.all(
        Array.from({ length: 6 }, () =>
          fetch(`${baseUrl}/api/accounts/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        ),
      );
      const statuses = responses.map((r) => r.status);
      const created = statuses.filter((s) => s === 201).length;
      const conflicts = statuses.filter((s) => s === 409).length;
      assert.equal(created, 1, `expected exactly one winner, got statuses ${JSON.stringify(statuses)}`);
      assert.equal(conflicts, 5, `expected five conflicts, got statuses ${JSON.stringify(statuses)}`);

      const accountsRes = await fetch(`${baseUrl}/api/accounts`);
      const accountsJson = (await accountsRes.json()) as {
        accounts: Array<{ username: string; displayName: string }>;
      };
      const matches = accountsJson.accounts.filter((a) => a.displayName === '并发竞态昵称');
      assert.equal(matches.length, 1, 'store must contain exactly one account with the contested displayName');

      // The single winner must also be uniquely resolvable through Yggdrasil login.
      const authRes = await fetch(`${baseUrl}/api/yggdrasil/authserver/authenticate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: '并发竞态昵称', password: 'secret123' }),
      });
      assert.equal(authRes.status, 200);
      const authJson = (await authRes.json()) as { selectedProfile?: { name: string } };
      assert.equal(authJson.selectedProfile?.name, matches[0].username);

      // Persistence health should return to green and survive graceful shutdown.
      await delay(100);
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as { ok: boolean; store: { persisted: boolean } };
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.store.persisted, true);

      await stopChild(child);
      const persisted = JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8')) as {
        accounts: Array<{ displayName: string }>;
      };
      assert.equal(
        persisted.accounts.filter((a) => a.displayName === '并发竞态昵称').length,
        1,
        'graceful shutdown must flush the registered account to store.json',
      );
    } catch (err) {
      if (stderr) {
        console.error('web-panel stderr:\n' + stderr);
      }
      throw err;
    } finally {
      await stopChild(child);
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
