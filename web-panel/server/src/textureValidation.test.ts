import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizeSkinModel,
  validateClientExtraUpload,
  validatePngTexture,
} from './textureValidation.js';

function makeFakePng(width: number, height: number, extraBytes = 0): Buffer {
  const buf = Buffer.alloc(24 + extraBytes);
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  // IHDR length = 13
  buf.writeUInt32BE(13, 8);
  // chunk type = IHDR
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeFakeZip(empty = false): Buffer {
  const magic = empty
    ? Buffer.from([0x50, 0x4b, 0x05, 0x06])
    : Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  return Buffer.concat([magic, Buffer.alloc(20)]);
}

describe('normalizeSkinModel', () => {
  it('returns slim only for exact string "slim"', () => {
    assert.equal(normalizeSkinModel('slim'), 'slim');
    assert.equal(normalizeSkinModel('default'), 'default');
    assert.equal(normalizeSkinModel('SLIM'), 'default');
    assert.equal(normalizeSkinModel(undefined), 'default');
    assert.equal(normalizeSkinModel(null), 'default');
    assert.equal(normalizeSkinModel(123), 'default');
  });
});

describe('validatePngTexture', () => {
  it('accepts valid skin dimensions (64x64, 64x32, 128x128)', () => {
    for (const [w, h] of [
      [64, 64],
      [64, 32],
      [128, 128],
    ]) {
      const res = validatePngTexture(makeFakePng(w, h), 'skin');
      assert.deepEqual(res, { ok: true, width: w, height: h });
    }
  });

  it('rejects unsupported skin dimensions', () => {
    for (const [w, h] of [
      [32, 32],
      [128, 64],
      [256, 256],
      [64, 65],
    ]) {
      const res = validatePngTexture(makeFakePng(w, h), 'skin');
      assert.equal(res.ok, false);
    }
  });

  it('accepts valid cape dimensions (64x32, 128x64)', () => {
    for (const [w, h] of [
      [64, 32],
      [128, 64],
    ]) {
      const res = validatePngTexture(makeFakePng(w, h), 'cape');
      assert.deepEqual(res, { ok: true, width: w, height: h });
    }
  });

  it('rejects unsupported cape dimensions', () => {
    for (const [w, h] of [
      [64, 64],
      [128, 128],
      [32, 16],
    ]) {
      const res = validatePngTexture(makeFakePng(w, h), 'cape');
      assert.equal(res.ok, false);
    }
  });

  it('rejects invalid PNG magic, truncated buffer, bad IHDR, and oversized file', () => {
    assert.equal(validatePngTexture(Buffer.alloc(10), 'skin').ok, false);
    assert.equal(validatePngTexture(Buffer.from('not a png file at all 123456'), 'skin').ok, false);

    const badChunk = makeFakePng(64, 64);
    badChunk.write('IDAT', 12, 'ascii');
    assert.equal(validatePngTexture(badChunk, 'skin').ok, false);

    const oversized = makeFakePng(64, 64, 2 * 1024 * 1024);
    assert.equal(validatePngTexture(oversized, 'skin').ok, false);
  });
});

describe('validateClientExtraUpload', () => {
  it('accepts valid resourcepack zip with PK0304 and PK0506 magic', () => {
    assert.deepEqual(validateClientExtraUpload('faithful.zip', 'resourcepacks', makeFakeZip(false)), {
      ok: true,
      fileName: 'faithful.zip',
      targetDir: 'resourcepacks',
    });
    assert.deepEqual(validateClientExtraUpload('empty.ZIP', 'resourcepacks', makeFakeZip(true)), {
      ok: true,
      fileName: 'empty.ZIP',
      targetDir: 'resourcepacks',
    });
  });

  it('rejects resourcepack with non-zip extension or invalid magic', () => {
    assert.equal(validateClientExtraUpload('pack.rar', 'resourcepacks', makeFakeZip()).ok, false);
    assert.equal(
      validateClientExtraUpload('fake.zip', 'resourcepacks', Buffer.from('hello world')).ok,
      false,
    );
  });

  it('accepts allowed config extensions and rejects disallowed ones', () => {
    const content = Buffer.from('key=value\n');
    for (const name of ['a.json', 'b.toml', 'c.txt', 'd.cfg', 'e.properties', 'F.TOML']) {
      const res = validateClientExtraUpload(name, 'config', content);
      assert.equal(res.ok, true, `Expected ${name} to be accepted`);
    }
    for (const name of ['evil.jar', 'script.sh', 'exe.exe', 'pack.zip', 'noext']) {
      const res = validateClientExtraUpload(name, 'config', content);
      assert.equal(res.ok, false, `Expected ${name} to be rejected`);
    }
  });

  it('blocks path traversal, invalid targetDir, and empty/oversized files', () => {
    const zip = makeFakeZip();
    const cfg = Buffer.from('a=1');
    for (const bad of ['', '   ', '.', '..', '../a.zip', 'dir/a.zip', 'dir\\a.zip', 'a..b.zip', 'a\0.zip']) {
      assert.equal(validateClientExtraUpload(bad, 'resourcepacks', zip).ok, false, `Bad name: ${bad}`);
    }
    assert.equal(validateClientExtraUpload('a.json', 'mods', cfg).ok, false);
    assert.equal(validateClientExtraUpload('a.json', '../config', cfg).ok, false);
    assert.equal(validateClientExtraUpload('a.json', 'config', Buffer.alloc(0)).ok, false);
    assert.equal(
      validateClientExtraUpload('big.json', 'config', Buffer.alloc(30 * 1024 * 1024 + 1)).ok,
      false,
    );
  });
});
