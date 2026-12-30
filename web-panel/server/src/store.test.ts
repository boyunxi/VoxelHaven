import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vh-store-test-'));
after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
// Must be set before importing store.js so DATA_DIR/STORE_FILE point at the throwaway dir.
process.env.VOXELHAVEN_DATA_DIR = tmpDir;

const store = await import('./store.js');

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(condition: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await delay(20);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

describe('computeSha256 cache', () => {
  it('invalidates when content is replaced with identical size and restored mtime', async () => {
    const file = path.join(tmpDir, 'replace.bin');
    fs.writeFileSync(file, 'AAAA');
    const stat = fs.statSync(file);
    const first = store.computeSha256(file);
    assert.equal(first.sha256, crypto.createHash('sha256').update('AAAA').digest('hex'));

    await delay(10);
    fs.writeFileSync(file, 'BBBB');
    fs.utimesSync(file, stat.atime, stat.mtime);

    const second = store.computeSha256(file);
    assert.equal(
      second.sha256,
      crypto.createHash('sha256').update('BBBB').digest('hex'),
      'cache must not return stale hash for replaced file with same size + restored mtime',
    );
  });
});

describe('uploadedJarCache', () => {
  it('invalidates when a jar is replaced with identical size and restored mtime', async () => {
    const modsDir = path.join(tmpDir, 'uploads', 'mods');
    fs.mkdirSync(modsDir, { recursive: true });
    const jar = path.join(modsDir, 'fake-mod.jar');
    fs.writeFileSync(jar, Buffer.from('AAAA'));
    const stat = fs.statSync(jar);
    const first = store.inspectCachedUploadedJar(jar, 'fake-mod.jar');

    await delay(10);
    fs.writeFileSync(jar, Buffer.from('BBBB'));
    fs.utimesSync(jar, stat.atime, stat.mtime);

    const second = store.inspectCachedUploadedJar(jar, 'fake-mod.jar');
    assert.notEqual(first.sha256, second.sha256);
    assert.equal(second.sha256, crypto.createHash('sha256').update('BBBB').digest('hex'));
  });

  it('invalidates explicitly through invalidateFileCaches', () => {
    const modsDir = path.join(tmpDir, 'uploads', 'mods');
    fs.mkdirSync(modsDir, { recursive: true });
    const jar = path.join(modsDir, 'explicit.jar');
    fs.writeFileSync(jar, Buffer.from('CCCC'));
    const first = store.inspectCachedUploadedJar(jar, 'explicit.jar');
    store.invalidateFileCaches(jar);
    const second = store.inspectCachedUploadedJar(jar, 'explicit.jar');
    assert.equal(first.sha256, second.sha256);
  });
});

describe('store.json persistence retry', () => {
  it('exposes write failure, retries automatically with backoff and recovers', async () => {
    const s = store.getStore();
    s.serverName = 'Persist Recovery Test';
    store.saveStore(s);
    await waitFor(() => store.getStorePersistenceStatus().persisted, 5000, 'initial persistence');
    assert.equal(JSON.parse(fs.readFileSync(store.STORE_FILE, 'utf8')).serverName, 'Persist Recovery Test');

    // Replace store.json with a directory so the atomic rename fails deterministically
    // (works even when running as root, unlike chmod-based failure simulation).
    fs.rmSync(store.STORE_FILE, { force: true });
    fs.mkdirSync(store.STORE_FILE);

    s.serverName = 'Persist Recovery Test v2';
    store.saveStore(s);
    await waitFor(
      () => store.getStorePersistenceStatus().lastError !== null,
      3000,
      'persistence failure to be recorded',
    );
    const failed = store.getStorePersistenceStatus();
    assert.equal(failed.persisted, false);
    assert.equal(failed.dirty, true);
    assert.ok(failed.lastError && failed.lastError.length > 0);
    assert.equal(failed.retryScheduled, true, 'a retry should be scheduled after failure');

    // Restore the path: the scheduled backoff retry must persist without any new mutation.
    fs.rmdirSync(store.STORE_FILE);
    await waitFor(() => store.getStorePersistenceStatus().persisted, 5000, 'automatic retry recovery');
    const recovered = store.getStorePersistenceStatus();
    assert.equal(recovered.lastError, null);
    assert.equal(recovered.retryAttempt, 0);
    assert.ok(recovered.lastSuccessAt);
    const persisted = JSON.parse(fs.readFileSync(store.STORE_FILE, 'utf8'));
    assert.equal(persisted.serverName, 'Persist Recovery Test v2');
  });

  it('flushStoreSync writes immediately even while a retry is pending', async () => {
    const s = store.getStore();
    fs.rmSync(store.STORE_FILE, { force: true });
    fs.mkdirSync(store.STORE_FILE);
    s.serverName = 'Flush Sync Test';
    store.saveStore(s);
    await waitFor(() => store.getStorePersistenceStatus().lastError !== null, 3000, 'failure recorded');
    fs.rmdirSync(store.STORE_FILE);

    store.flushStoreSync();
    const status = store.getStorePersistenceStatus();
    assert.equal(status.persisted, true);
    assert.equal(JSON.parse(fs.readFileSync(store.STORE_FILE, 'utf8')).serverName, 'Flush Sync Test');
  });
});
