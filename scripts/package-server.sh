#!/usr/bin/env bash
set -euo pipefail

LOADER="${1:-hybrid}"
if [[ "$LOADER" != "hybrid" && "$LOADER" != "fabric" && "$LOADER" != "neoforge" ]]; then
  echo "用法: $0 <hybrid|fabric|neoforge>"
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist/server-$LOADER"
if [[ "$LOADER" == "hybrid" ]]; then
  JAR_SRC="$(ls "$ROOT/mods/neoforge/build/libs"/voxelhaven-neoforge-1.21.1-*.jar 2>/dev/null | grep -vE -- '-(sources|dev|javadoc)\.jar$' | head -n 1 || true)"
else
  JAR_SRC="$(ls "$ROOT/mods/$LOADER/build/libs"/voxelhaven-${LOADER}-1.21.1-*.jar 2>/dev/null | grep -vE -- '-(sources|dev|javadoc)\.jar$' | head -n 1 || true)"
fi

if [[ -z "$JAR_SRC" || ! -f "$JAR_SRC" ]]; then
  echo "❌ 未找到 $LOADER 编译产物，请先运行 ./scripts/build-all.sh"
  exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT/mods" "$OUT/config"
cp "$JAR_SRC" "$OUT/mods/"

if [[ "$LOADER" == "hybrid" ]]; then
  if [[ ! -d "$ROOT/dist/hybrid-runtime" ]] || [[ -z "$(ls "$ROOT/dist/hybrid-runtime"/*.jar 2>/dev/null || true)" ]]; then
    bash "$ROOT/scripts/setup-hybrid-runtime.sh"
  fi
  cp -f "$ROOT/dist/hybrid-runtime"/*.jar "$OUT/mods/"
  PROBE_JAR="$(ls "$ROOT/mods/fabric-probe/build/libs"/voxelhaven-fabric-probe-1.21.1-*.jar 2>/dev/null | grep -vE -- '-(sources|dev|javadoc)\.jar$' | head -n 1 || true)"
  if [[ -n "$PROBE_JAR" && -f "$PROBE_JAR" ]]; then
    cp -f "$PROBE_JAR" "$OUT/mods/"
  fi
fi

cat > "$OUT/config/voxelhaven.json" <<'EOF'
{
  "theme": "CLASSIC_OAK",
  "hudEnabled": true,
  "hudPosition": "TOP_LEFT",
  "customTitleScreen": true,
  "defaultServerName": "VoxelHaven 体素秘境",
  "defaultServerAddress": "127.0.0.1:25565",
  "bridgeEnabled": true,
  "bridgeHost": "127.0.0.1",
  "bridgePort": 25580,
  "bridgeToken": "vh_demo_local_token",
  "motd": "欢迎来到 VoxelHaven 体素秘境 · 复古像素原版增强服",
  "startingCoins": 100,
  "returnCompassCooldownSec": 15,
  "waystoneTeleportCostCoins": 5,
  "enabledModules": {
    "vein_miner": true,
    "death_grave": true,
    "quick_tools": true,
    "pixel_ambience": true,
    "example_template": false
  },
  "veinMinerMaxBlocks": 32,
  "veinMinerRequireSneak": true,
  "deathGraveEnabled": true,
  "quickToolsAllowPocketWorkbench": true,
  "quickToolsAllowEnderChest": true
}
EOF

cat > "$OUT/server.properties" <<'EOF'
motd=\u00A76VoxelHaven \u4F53\u7D20\u79D8\u5883 \u00A77\u00B7 \u590D\u53E4\u50CF\u7D20\u539F\u7248\u589E\u5F3A\u670D
server-port=25565
max-players=40
online-mode=false
view-distance=10
simulation-distance=8
difficulty=normal
enable-command-block=true
spawn-protection=0
EOF

cat > "$OUT/start.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
MEM="\${SERVER_MEMORY:-4G}"
JAR="\${SERVER_JAR:-server.jar}"
if [[ ! -f "\$JAR" ]]; then
  echo "请将 Minecraft 1.21.1 ${LOADER} 服务端核心放置于本目录并命名为 server.jar"
  exit 1
fi
exec java -Xms2G -Xmx"\$MEM" -XX:+UseG1GC -jar "\$JAR" nogui
EOF
chmod +x "$OUT/start.sh"

cat > "$OUT/start.bat" <<EOF
@echo off
set MEM=4G
if not exist server.jar (
  echo Please place the Minecraft 1.21.1 ${LOADER} server jar here as server.jar
  pause
  exit /b 1
)
java -Xms2G -Xmx%MEM% -XX:+UseG1GC -jar server.jar nogui
pause
EOF

if [[ "$LOADER" == "hybrid" ]]; then
  cat > "$OUT/README-DEPLOY.md" <<EOF
# VoxelHaven 体素秘境 (Hybrid · NeoForge + Fabric 1.21.1) 服务端部署说明

本发行包基于 **NeoForge 1.21.1 + Sinytra Connector + Forgified Fabric API**，支持在**同一个服务端进程内同时加载 NeoForge 与 Fabric 模组**。

1. 将官方 \`NeoForge 1.21.1\` 服务端核心命名为 \`server.jar\` 放入本目录。
2. \`mods/\` 目录已内置：
   - \`connector-*\`（Sinytra Connector 双核转译引擎）
   - \`forgified-fabric-api-*\`（Fabric API 兼容实现）
   - \`ConnectorExtras-*\`（跨生态增强桥接）
   - \`voxelhaven-neoforge-1.21.1-*.jar\`（VoxelHaven 核心模组）
   - \`voxelhaven-fabric-probe-1.21.1-*.jar\`（纯 Fabric 探针模组，可按需保留或移除）
3. 你可以直接把任意 **NeoForge 1.21.1 \`.jar\`** 和 **Fabric 1.21.1 \`.jar\`** 模组同时放入 \`mods/\` 目录。
4. 运行 \`./start.sh\`（Linux/macOS）或 \`start.bat\`（Windows）启动服务端；如需同步给客户端，请配合 Tauri 启动器的 **HYBRID 1.21.1** 模式。
5. 内置桥接接口默认监听 \`http://127.0.0.1:25580\`，请在 Web 管理后台填写相同 \`bridgeToken\` 连接。
EOF
else
  cat > "$OUT/README-DEPLOY.md" <<EOF
# VoxelHaven 体素秘境 (${LOADER} 1.21.1) 服务端部署说明

1. 将官方 \`${LOADER}\` 1.21.1 服务端核心命名为 \`server.jar\` 放入本目录。
2. Fabric 服务端请同时将 \`fabric-api\` 放入 \`mods/\` 目录；NeoForge 无需额外核心 API。
3. 首次启动前可在 \`config/voxelhaven.json\` 中修改 \`bridgeToken\`、\`startingCoins\` 与各模块开关。
4. 运行 \`./start.sh\`（Linux/macOS）或 \`start.bat\`（Windows）启动服务端。
5. 内置桥接接口默认监听 \`http://127.0.0.1:25580\`，请在 Web 管理后台填相同 Token 连接。
EOF
fi

echo "✅ 已打包服务端发行目录: $OUT"
ls -la "$OUT" "$OUT/mods"
