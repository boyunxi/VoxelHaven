#!/usr/bin/env node
import assert from 'node:assert/strict';

const FETCH_TIMEOUT_MS = 10_000;

function isLoopbackUrl(rawUrl) {
  const { hostname } = new URL(rawUrl);
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]';
}

function parseArgs(argv) {
  const args = {
    panelUrl: 'http://127.0.0.1:3800',
    bridgeUrl: 'http://127.0.0.1:25580',
    expectedLoader: '',
    expectHybrid: false,
    allowRemote: false,
    adminUser: process.env.VOXELHAVEN_ADMIN_USER || 'SteveAdmin',
    adminPass: process.env.VOXELHAVEN_ADMIN_PASS || 'voxelhaven123',
    adminToken: process.env.VOXELHAVEN_ADMIN_TOKEN || '',
  };
  for (let i = 2; i < argv.length; i += 1) {
    const key = argv[i];
    const val = argv[i + 1];
    if (key === '--panel-url' && val) {
      args.panelUrl = val.replace(/\/$/, '');
      i += 1;
    } else if (key === '--bridge-url' && val) {
      args.bridgeUrl = val.replace(/\/$/, '');
      i += 1;
    } else if (key === '--expected-loader' && val) {
      args.expectedLoader = val;
      i += 1;
    } else if (key === '--admin-user' && val) {
      args.adminUser = val;
      i += 1;
    } else if (key === '--admin-pass' && val) {
      args.adminPass = val;
      i += 1;
    } else if (key === '--admin-token' && val) {
      args.adminToken = val;
      i += 1;
    } else if (key === '--expect-hybrid') {
      args.expectHybrid = true;
    } else if (key === '--allow-remote') {
      args.allowRemote = true;
    }
  }
  if (!args.expectedLoader) {
    throw new Error(
      'Usage: node scripts/verify-live-bridge.mjs --expected-loader <Fabric|NeoForge> [--expect-hybrid] [--allow-remote] [--panel-url URL] [--bridge-url URL] [--admin-user USER] [--admin-pass PASS | --admin-token TOKEN]',
    );
  }
  if (!args.allowRemote && (!isLoopbackUrl(args.panelUrl) || !isLoopbackUrl(args.bridgeUrl))) {
    throw new Error('Refusing to run mutating verification against non-loopback URL without --allow-remote');
  }
  return args;
}

async function fetchJson(url, init) {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Invalid JSON from ${url} (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  return { status: res.status, json };
}

function verifyWebSocket(panelUrl, adminToken, expectedLoader) {
  if (typeof WebSocket === 'undefined') {
    throw new Error('Global WebSocket not found; Node.js >= 22 is required');
  }
  const wsUrl = `${panelUrl.replace(/^http/i, 'ws')}/ws/console?token=${encodeURIComponent(adminToken)}`;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let gotSnapshot = false;
    let gotStatus = false;

    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error(`WebSocket timeout on /ws/console (gotSnapshot=${gotSnapshot}, gotStatus=${gotStatus})`));
    }, 6000);

    const checkDone = () => {
      if (gotSnapshot && gotStatus) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        resolve();
      }
    };

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch (err) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        reject(new Error(`Invalid WS JSON payload: ${err.message}`));
        return;
      }
      if (msg.type === 'snapshot') {
        try {
          assert.ok(Array.isArray(msg.payload), 'WS snapshot payload must be an array');
          gotSnapshot = true;
          checkDone();
        } catch (err) {
          clearTimeout(timer);
          try { ws.close(); } catch {}
          reject(err);
        }
      } else if (msg.type === 'status') {
        try {
          assert.equal(msg.payload?.demoMode, false, 'WS status demoMode must be false');
          assert.equal(msg.payload?.online, true, 'WS status online must be true');
          assert.equal(msg.payload?.loader, expectedLoader, 'WS status loader mismatch');
          gotStatus = true;
          checkDone();
        } catch (err) {
          clearTimeout(timer);
          try { ws.close(); } catch {}
          reject(err);
        }
      }
    });

    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('WebSocket error connecting to /ws/console'));
    });
  });
}

async function run() {
  const { panelUrl, bridgeUrl, expectedLoader, expectHybrid, adminUser, adminPass, adminToken: presetToken } =
    parseArgs(process.argv);
  const passed = [];
  const check = (label) => {
    passed.push(label);
    console.log(`PASS: ${label}`);
  };

  // 1. Direct unauthenticated bridge check -> 401 with Unauthorized body + config alignment
  const unauthRes = await fetchJson(`${bridgeUrl}/api/status`);
  assert.equal(unauthRes.status, 401, `Expected HTTP 401 for unauthenticated ${bridgeUrl}/api/status, got ${unauthRes.status}`);
  assert.equal(unauthRes.json?.error, 'Unauthorized', `Expected Unauthorized body, got ${JSON.stringify(unauthRes.json)}`);
  const cfgResp = await fetchJson(`${panelUrl}/api/bridge/config`);
  assert.equal(cfgResp.status, 200);
  assert.equal(
    String(cfgResp.json?.bridgeUrl || '').replace(/\/$/, ''),
    bridgeUrl,
    `Panel bridgeUrl (${cfgResp.json?.bridgeUrl}) does not match --bridge-url (${bridgeUrl})`,
  );
  check('Unauthenticated direct bridge returns 401 Unauthorized and matches panel bridgeUrl');

  // 2. Panel admin auth check + login
  const unauthCmd = await fetchJson(`${panelUrl}/api/bridge/command`, {
    method: 'POST',
    body: JSON.stringify({ command: 'vh info' }),
  });
  assert.equal(unauthCmd.status, 401, `Expected HTTP 401 for unauthenticated /api/bridge/command, got ${unauthCmd.status}`);
  let adminToken = presetToken;
  if (!adminToken) {
    const loginResp = await fetchJson(`${panelUrl}/api/admin/login`, {
      method: 'POST',
      body: JSON.stringify({ username: adminUser, password: adminPass }),
    });
    assert.equal(loginResp.status, 200, `Admin login failed: HTTP ${loginResp.status} ${JSON.stringify(loginResp.json)}`);
    adminToken = loginResp.json?.token;
    assert.ok(typeof adminToken === 'string' && adminToken.length > 0, 'Missing admin token from login response');
  }
  const authHeaders = { Authorization: `Bearer ${adminToken}` };
  check('Admin auth enforced (401 unauthenticated) and login succeeded');

  // 3. Live status via web-panel
  const statusResp = await fetchJson(`${panelUrl}/api/bridge/status`);
  assert.equal(statusResp.status, 200, 'GET /api/bridge/status should return 200');
  const st = statusResp.json;
  assert.equal(st.demoMode, false, 'status.demoMode must be false');
  assert.equal(st.online, true, 'status.online must be true');
  assert.equal(st.loader, expectedLoader, `status.loader expected ${expectedLoader}, got ${st.loader}`);
  assert.equal(st.minecraftVersion, '1.21.1', `status.minecraftVersion expected 1.21.1, got ${st.minecraftVersion}`);
  assert.ok(typeof st.tps === 'number' && st.tps > 0 && st.tps <= 20, `Invalid TPS: ${st.tps}`);
  assert.ok(typeof st.mspt === 'number' && st.mspt >= 0 && st.mspt < 45, `Expected real MSPT < 45ms, got ${st.mspt}`);
  check(`Live bridge status (${st.loader} 1.21.1, TPS=${st.tps}, MSPT=${st.mspt}ms)`);

  if (expectHybrid) {
    assert.equal(st.hybridMode, true, 'status.hybridMode must be true in hybrid mode');
    assert.equal(st.hybridEngine, 'Sinytra Connector', 'status.hybridEngine must be Sinytra Connector');
    assert.ok(
      Array.isArray(st.loadedNeoForgeMods) && st.loadedNeoForgeMods.includes('voxelhaven'),
      `loadedNeoForgeMods must include voxelhaven, got: ${JSON.stringify(st.loadedNeoForgeMods)}`,
    );
    assert.ok(
      Array.isArray(st.loadedFabricMods) && st.loadedFabricMods.includes('voxelhaven_fabric_probe'),
      `loadedFabricMods must include voxelhaven_fabric_probe, got: ${JSON.stringify(st.loadedFabricMods)}`,
    );
    check(`Hybrid dual-loader confirmed (NeoForge=${JSON.stringify(st.loadedNeoForgeMods)}, Fabric=${JSON.stringify(st.loadedFabricMods)})`);
  }

  // 4. Players
  const playersResp = await fetchJson(`${panelUrl}/api/bridge/players`);
  assert.equal(playersResp.status, 200);
  assert.equal(playersResp.json.demoMode, false);
  assert.ok(Array.isArray(playersResp.json.players));
  check(`Live players endpoint (${playersResp.json.players.length} records)`);

  // 5. Waystones
  const waystonesResp = await fetchJson(`${panelUrl}/api/bridge/waystones`);
  assert.equal(waystonesResp.status, 200);
  assert.equal(waystonesResp.json.demoMode, false);
  assert.ok(Array.isArray(waystonesResp.json.waystones));
  check(`Live waystones endpoint (${waystonesResp.json.waystones.length} records)`);

  // 6. Modules list
  const expectedModules = ['vein_miner', 'death_grave', 'quick_tools', 'pixel_ambience', 'example_template'];
  const modsResp = await fetchJson(`${panelUrl}/api/bridge/modules`);
  assert.equal(modsResp.status, 200);
  assert.equal(modsResp.json.demoMode, false);
  const modIds = new Set((modsResp.json.modules || []).map((m) => m.id));
  for (const id of expectedModules) {
    assert.ok(modIds.has(id), `Missing module '${id}' in /api/bridge/modules`);
  }
  const initialEnabled = Boolean(modsResp.json.modules.find((m) => m.id === 'example_template')?.enabled);
  check(`Live modules endpoint (${modsResp.json.modules.length} modules)`);

  // 7. Execute /vh info
  const infoResp = await fetchJson(`${panelUrl}/api/bridge/command`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ command: 'vh info' }),
  });
  assert.equal(infoResp.status, 200);
  assert.equal(infoResp.json.demoMode, false);
  assert.equal(infoResp.json.ok, true);
  const infoOut = (infoResp.json.output || []).join('\n');
  assert.ok(infoOut.includes('VoxelHaven') && infoOut.includes(expectedLoader), `Unexpected /vh info output: ${infoOut}`);
  check('Command /vh info executed on main server thread');

  // 8. Execute /vh modules and /vh waystones
  for (const cmd of ['vh modules', 'vh waystones']) {
    const cmdResp = await fetchJson(`${panelUrl}/api/bridge/command`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ command: cmd }),
    });
    assert.equal(cmdResp.status, 200);
    assert.equal(cmdResp.json.demoMode, false);
    assert.equal(cmdResp.json.ok, true);
    assert.ok(Array.isArray(cmdResp.json.output) && cmdResp.json.output.length > 0, `Empty output for /${cmd}`);
  }
  check('Commands /vh modules and /vh waystones returned non-empty output');

  if (expectHybrid) {
    const fbCmd = await fetchJson(`${panelUrl}/api/bridge/command`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ command: 'vhfabric' }),
    });
    assert.equal(fbCmd.status, 200);
    assert.equal(fbCmd.json.demoMode, false);
    assert.equal(fbCmd.json.ok, true);
    const fbOut = (fbCmd.json.output || []).join('\n');
    assert.ok(
      fbOut.includes('Pure Fabric 1.21.1 mod is running live alongside NeoForge!'),
      `Unexpected /vhfabric output: ${fbOut}`,
    );
    check('Pure Fabric probe command /vhfabric executed inside NeoForge Hybrid server');
  }

  // 9. Toggle example_template to opposite state and ALWAYS restore initialEnabled in finally
  const targetState = !initialEnabled;
  try {
    const toggleRes = await fetchJson(`${panelUrl}/api/bridge/modules/toggle`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ moduleId: 'example_template', enabled: targetState }),
    });
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.json.syncedLive, true);
    const modsAfter = await fetchJson(`${panelUrl}/api/bridge/modules`);
    assert.equal(
      modsAfter.json.modules.find((m) => m.id === 'example_template')?.enabled,
      targetState,
      `example_template should be ${targetState} after toggle`,
    );
  } finally {
    const restore = await fetchJson(`${panelUrl}/api/bridge/modules/toggle`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ moduleId: 'example_template', enabled: initialEnabled }),
    });
    assert.equal(restore.status, 200, 'Failed to restore example_template initial state');
  }
  check(`Live module hot-toggle (example_template ${initialEnabled} -> ${targetState} -> restored ${initialEnabled})`);

  // 10. Bridge logs verification
  const logsResp = await fetchJson(`${panelUrl}/api/bridge/logs`);
  assert.equal(logsResp.status, 200);
  assert.equal(logsResp.json.demoMode, false);
  const logs = logsResp.json.logs || [];
  assert.ok(logs.some((l) => l.level === 'CMD' && String(l.message).includes('/vh info')), 'Missing /vh info CMD log');
  assert.ok(logs.some((l) => l.level === 'INFO' && String(l.message).includes('example_template')), 'Missing example_template INFO log');
  check(`Live bridge logs contain recent CMD & module INFO entries (${logs.length} total)`);

  // 11. WebSocket snapshot + live status push (authenticated)
  await verifyWebSocket(panelUrl, adminToken, expectedLoader);
  check('Authenticated WebSocket /ws/console delivers snapshot and live status tick');

  console.log(`\nALL ${passed.length}/${passed.length} LIVE BRIDGE CHECKS PASSED for ${expectHybrid ? 'Hybrid (NeoForge + Fabric)' : expectedLoader}!`);
}

run().catch((err) => {
  console.error(`FAIL: ${err.message}`);
  process.exit(1);
});
