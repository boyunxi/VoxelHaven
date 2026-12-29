#!/usr/bin/env node
import assert from 'node:assert/strict';

function parseArgs(argv) {
  const args = {
    panelUrl: 'http://127.0.0.1:3800',
    bridgeUrl: 'http://127.0.0.1:25580',
    expectedLoader: '',
    expectHybrid: false,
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
    } else if (key === '--expect-hybrid') {
      args.expectHybrid = true;
    }
  }
  if (!args.expectedLoader) {
    throw new Error('Usage: node scripts/verify-live-bridge.mjs --expected-loader <Fabric|NeoForge> [--expect-hybrid] [--panel-url URL] [--bridge-url URL]');
  }
  return args;
}

async function fetchJson(url, init) {
  const res = await fetch(url, {
    ...init,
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

function verifyWebSocket(panelUrl, expectedLoader) {
  const wsUrl = panelUrl.replace(/^http/i, 'ws') + '/ws/console';
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let gotSnapshot = false;
    let gotStatus = false;

    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error(`WebSocket timeout on ${wsUrl} (gotSnapshot=${gotSnapshot}, gotStatus=${gotStatus})`));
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
          assert.ok(
            msg.payload.some((entry) => String(entry?.message || '').includes('ServerBridge HTTP started')),
            `WS snapshot missing live ServerBridge startup log. Got: ${JSON.stringify(msg.payload.slice(0, 5))}`,
          );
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
          assert.equal(msg.payload?.loader, expectedLoader, `WS status loader mismatch`);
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
      reject(new Error(`WebSocket error connecting to ${wsUrl}`));
    });
  });
}

async function run() {
  const { panelUrl, bridgeUrl, expectedLoader, expectHybrid } = parseArgs(process.argv);
  const passed = [];
  const check = (label) => {
    passed.push(label);
    console.log(`PASS: ${label}`);
  };

  // 1. Direct unauthenticated bridge check -> 401
  const unauthRes = await fetch(`${bridgeUrl}/api/status`);
  assert.equal(unauthRes.status, 401, `Expected HTTP 401 for unauthenticated ${bridgeUrl}/api/status, got ${unauthRes.status}`);
  check('Unauthenticated direct bridge request returns 401');

  // 2. Live status via web-panel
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

  // 3. Players
  const playersResp = await fetchJson(`${panelUrl}/api/bridge/players`);
  assert.equal(playersResp.status, 200);
  assert.equal(playersResp.json.demoMode, false);
  assert.ok(Array.isArray(playersResp.json.players));
  check(`Live players endpoint (${playersResp.json.players.length} records)`);

  // 4. Waystones
  const waystonesResp = await fetchJson(`${panelUrl}/api/bridge/waystones`);
  assert.equal(waystonesResp.status, 200);
  assert.equal(waystonesResp.json.demoMode, false);
  assert.ok(Array.isArray(waystonesResp.json.waystones));
  check(`Live waystones endpoint (${waystonesResp.json.waystones.length} records)`);

  // 5. Modules list
  const expectedModules = ['vein_miner', 'death_grave', 'quick_tools', 'pixel_ambience', 'example_template'];
  const modsResp = await fetchJson(`${panelUrl}/api/bridge/modules`);
  assert.equal(modsResp.status, 200);
  assert.equal(modsResp.json.demoMode, false);
  const modIds = new Set((modsResp.json.modules || []).map((m) => m.id));
  for (const id of expectedModules) {
    assert.ok(modIds.has(id), `Missing module '${id}' in /api/bridge/modules`);
  }
  check(`Live modules endpoint (${modsResp.json.modules.length} modules)`);

  // 6. Execute /vh info
  const infoResp = await fetchJson(`${panelUrl}/api/bridge/command`, {
    method: 'POST',
    body: JSON.stringify({ command: 'vh info' }),
  });
  assert.equal(infoResp.status, 200);
  assert.equal(infoResp.json.demoMode, false);
  assert.equal(infoResp.json.ok, true);
  const infoOut = (infoResp.json.output || []).join('\n');
  assert.ok(infoOut.includes('VoxelHaven') && infoOut.includes(expectedLoader), `Unexpected /vh info output: ${infoOut}`);
  check('Command /vh info executed on main server thread');

  // 7. Execute /vh modules and /vh waystones
  for (const cmd of ['vh modules', 'vh waystones']) {
    const cmdResp = await fetchJson(`${panelUrl}/api/bridge/command`, {
      method: 'POST',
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

  // 8. Toggle example_template true -> verify -> false -> verify
  const toggleOn = await fetchJson(`${panelUrl}/api/bridge/modules/toggle`, {
    method: 'POST',
    body: JSON.stringify({ moduleId: 'example_template', enabled: true }),
  });
  assert.equal(toggleOn.status, 200);
  assert.equal(toggleOn.json.syncedLive, true);
  const modsAfterOn = await fetchJson(`${panelUrl}/api/bridge/modules`);
  assert.equal(
    modsAfterOn.json.modules.find((m) => m.id === 'example_template')?.enabled,
    true,
    'example_template should be enabled after toggle true',
  );

  const toggleOff = await fetchJson(`${panelUrl}/api/bridge/modules/toggle`, {
    method: 'POST',
    body: JSON.stringify({ moduleId: 'example_template', enabled: false }),
  });
  assert.equal(toggleOff.status, 200);
  assert.equal(toggleOff.json.syncedLive, true);
  const modsAfterOff = await fetchJson(`${panelUrl}/api/bridge/modules`);
  assert.equal(
    modsAfterOff.json.modules.find((m) => m.id === 'example_template')?.enabled,
    false,
    'example_template should be disabled after toggle false',
  );
  check('Live module hot-toggle (example_template true -> false) synced cleanly');

  // 9. Bridge logs verification
  const logsResp = await fetchJson(`${panelUrl}/api/bridge/logs`);
  assert.equal(logsResp.status, 200);
  assert.equal(logsResp.json.demoMode, false);
  const logs = logsResp.json.logs || [];
  assert.ok(logs.some((l) => l.level === 'CMD' && String(l.message).includes('/vh info')), 'Missing /vh info CMD log');
  assert.ok(logs.some((l) => l.level === 'INFO' && String(l.message).includes('example_template')), 'Missing example_template INFO log');
  check(`Live bridge logs contain recent CMD & module INFO entries (${logs.length} total)`);

  // 10. WebSocket snapshot + live status push
  await verifyWebSocket(panelUrl, expectedLoader);
  check('WebSocket /ws/console delivers live snapshot logs and live status tick');

  console.log(`\nALL ${passed.length}/${passed.length} LIVE BRIDGE CHECKS PASSED for ${expectHybrid ? 'Hybrid (NeoForge + Fabric)' : expectedLoader}!`);
}

run().catch((err) => {
  console.error(`FAIL: ${err.message}`);
  process.exit(1);
});
