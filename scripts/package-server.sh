#!/usr/bin/env bash
set -euo pipefail

LOADER="${1:-hybrid}"
if [[ "$LOADER" != "hybrid" && "$LOADER" != "fabric" && "$LOADER" != "neoforge" ]]; then
  echo "用法: $0 <hybrid|fabric|neoforge>"
  exit 1
fi

NEOFORGE_VERSION="21.1.269"
NEOFORGE_INSTALLER_URL="https://maven.neoforged.net/releases/net/neoforged/neoforge/${NEOFORGE_VERSION}/neoforge-${NEOFORGE_VERSION}-installer.jar"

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

if [[ -d "$OUT/world" || -d "$OUT/world_nether" ]] && [[ "${FORCE:-0}" != "1" ]]; then
  echo "❌ $OUT 内检测到已生成的世界存档；如需覆盖请先备份或显式传入 FORCE=1"
  exit 1
fi

detect_java21() {
  local cand
  for cand in \
    "${JAVA21_HOME:-}/bin/java" \
    "$HOME"/.gradle/jdks/eclipse_adoptium-21-*/bin/java \
    "${JAVA_HOME:-}/bin/java" \
    "$(command -v java || true)"; do
    if [[ -n "$cand" && -x "$cand" ]]; then
      echo "$cand"
      return 0
    fi
  done
  return 1
}

rm -rf "$OUT"
mkdir -p "$OUT/mods" "$OUT/config"
cp -f "$JAR_SRC" "$OUT/mods/"

if [[ "$LOADER" == "hybrid" ]]; then
  bash "$ROOT/scripts/setup-hybrid-runtime.sh"
  for jar_name in \
    "connector-2.0.0-beta.17+1.21.1-full.jar" \
    "forgified-fabric-api-0.116.15+2.3.6+1.21.1.jar" \
    "ConnectorExtras-1.12.1+1.21.1.jar"; do
    cp -f "$ROOT/dist/hybrid-runtime/$jar_name" "$OUT/mods/"
  done
  PROBE_JAR="$(ls "$ROOT/mods/fabric-probe/build/libs"/voxelhaven-fabric-probe-1.21.1-*.jar 2>/dev/null | grep -vE -- '-(sources|dev|javadoc)\.jar$' | head -n 1 || true)"
  [[ -n "$PROBE_JAR" && -f "$PROBE_JAR" ]] || { echo "❌ 缺少 fabric-probe 产物，请先运行 ./scripts/build-all.sh"; exit 1; }
  cp -f "$PROBE_JAR" "$OUT/mods/"
fi

if [[ "$LOADER" == "hybrid" || "$LOADER" == "neoforge" ]]; then
  INSTALLER_DIR="$ROOT/dist/installers"
  INSTALLER_JAR="$INSTALLER_DIR/neoforge-${NEOFORGE_VERSION}-installer.jar"
  mkdir -p "$INSTALLER_DIR"
  if [[ ! -s "$INSTALLER_JAR" ]]; then
    echo "↓ 下载官方 NeoForge ${NEOFORGE_VERSION} Installer..."
    curl -fSL --retry 3 --connect-timeout 15 --max-time 180 -o "$INSTALLER_JAR.tmp" "$NEOFORGE_INSTALLER_URL"
    mv "$INSTALLER_JAR.tmp" "$INSTALLER_JAR"
  else
    echo "♻ 已缓存 NeoForge Installer: $(basename "$INSTALLER_JAR")"
  fi
  JAVA_BIN="$(detect_java21)" || { echo "❌ 未找到可用的 Java 运行时"; exit 1; }
  echo "⚙ 正在执行 NeoForge --installServer $OUT ..."
  "$JAVA_BIN" -jar "$INSTALLER_JAR" --installServer "$OUT"
  [[ -f "$OUT/libraries/net/neoforged/neoforge/${NEOFORGE_VERSION}/unix_args.txt" ]] || {
    echo "❌ NeoForge 安装未生成 unix_args.txt，请检查上方安装日志"
    exit 1
  }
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
view-distance=8
simulation-distance=6
difficulty=normal
enable-command-block=true
spawn-protection=0
max-tick-time=60000
network-compression-threshold=256
entity-broadcast-range-percentage=100
EOF

# 统一 JVM 调优参数（Aikar 风格 G1GC 低停顿配置，适配 Java 21 / MC 1.21.1）
# 堆大小由 start.sh 的 SERVER_MEMORY（默认 4G）或 start.bat 的 MEM 变量控制，同时设置 -Xms/-Xmx
cat > "$OUT/user_jvm_args.txt" <<'EOF'
# VoxelHaven JVM 参数（G1GC 低停顿调优，堆大小请在 start.sh / start.bat 中调整）
-XX:+UseG1GC
-XX:+ParallelRefProcEnabled
-XX:MaxGCPauseMillis=200
-XX:+UnlockExperimentalVMOptions
-XX:+DisableExplicitGC
-XX:+AlwaysPreTouch
-XX:G1NewSizePercent=30
-XX:G1MaxNewSizePercent=40
-XX:G1HeapRegionSize=8M
-XX:G1ReservePercent=20
-XX:G1HeapWastePercent=5
-XX:G1MixedGCCountTarget=4
-XX:InitiatingHeapOccupancyPercent=15
-XX:G1MixedGCLiveThresholdPercent=90
-XX:G1RSetUpdatingPauseTimePercent=5
-XX:SurvivorRatio=32
-XX:+PerfDisableSharedMem
-XX:MaxTenuringThreshold=1
-Dfile.encoding=UTF-8
EOF

if [[ "$LOADER" == "hybrid" || "$LOADER" == "neoforge" ]]; then
  cat > "$OUT/start.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
MEM="\${SERVER_MEMORY:-4G}"
JAVA_BIN="\${JAVA_BIN:-java}"
exec "\$JAVA_BIN" -Xms"\$MEM" -Xmx"\$MEM" @user_jvm_args.txt @"libraries/net/neoforged/neoforge/${NEOFORGE_VERSION}/unix_args.txt" nogui "\$@"
EOF
  chmod +x "$OUT/start.sh"

  cat > "$OUT/start.bat" <<EOF
@echo off
set MEM=4G
java -Xms%MEM% -Xmx%MEM% @user_jvm_args.txt @"libraries/net/neoforged/neoforge/${NEOFORGE_VERSION}/win_args.txt" nogui %*
pause
EOF
else
  cat > "$OUT/start.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
MEM="\${SERVER_MEMORY:-4G}"
JAR="\${SERVER_JAR:-server.jar}"
if [[ ! -f "\$JAR" ]]; then
  echo "请将 Minecraft 1.21.1 fabric 服务端核心放置于本目录并命名为 server.jar"
  exit 1
fi
exec java -Xms"\$MEM" -Xmx"\$MEM" @user_jvm_args.txt -jar "\$JAR" nogui "\$@"
EOF
  chmod +x "$OUT/start.sh"

  cat > "$OUT/start.bat" <<EOF
@echo off
set MEM=4G
if not exist server.jar (
  echo Please place the Minecraft 1.21.1 fabric server jar here as server.jar
  pause
  exit /b 1
)
java -Xms%MEM% -Xmx%MEM% @user_jvm_args.txt -jar server.jar nogui %*
pause
EOF
fi

if [[ "$LOADER" == "hybrid" ]]; then
  cat > "$OUT/README-DEPLOY.md" <<EOF
# VoxelHaven 体素秘境 (Hybrid · NeoForge ${NEOFORGE_VERSION} + Fabric 1.21.1) 服务端部署说明

本发行包已通过官方 NeoForge \`${NEOFORGE_VERSION}\` Installer 预装完整 \`libraries/\` 与启动参数（无需手工放置 \`server.jar\`），并内置 **Sinytra Connector + Forgified Fabric API + Connector Extras**，可在**同一服务端进程内同时加载 NeoForge 与 Fabric 模组**。

1. 首次启动前创建 \`eula.txt\` 并写入 \`eula=true\`（表示同意 Minecraft EULA）。
2. \`mods/\` 目录已内置：
   - \`connector-2.0.0-beta.17+1.21.1-full.jar\`（Sinytra Connector 双核转译引擎）
   - \`forgified-fabric-api-0.116.15+2.3.6+1.21.1.jar\`（Fabric API 兼容实现）
   - \`ConnectorExtras-1.12.1+1.21.1.jar\`（跨生态增强桥接）
   - \`voxelhaven-neoforge-1.21.1-1.0.0.jar\`（VoxelHaven 核心模组）
   - \`voxelhaven-fabric-probe-1.21.1-1.0.0.jar\`（纯 Fabric 探针模组，可按需保留或移除）
3. 你可以直接将任意 **NeoForge 1.21.1 \`.jar\`** 和 **Fabric 1.21.1 \`.jar\`** 模组同时放入 \`mods/\`。
4. 使用 **Java 21** 运行 \`./start.sh\`（Linux/macOS，可用 \`SERVER_MEMORY=4G JAVA_BIN=/path/to/java21\` 覆盖）或 \`start.bat\`（Windows）。
5. 已内置 **G1GC 低停顿调优参数**（\`user_jvm_args.txt\`，堆大小由 \`SERVER_MEMORY\` 同时设置 \`-Xms/-Xmx\`），并默认使用 \`view-distance=8\` / \`simulation-distance=6\` 降低区块与实体广播开销；可按机器配置直接调整 \`server.properties\`。
6. 内置桥接接口默认监听 \`http://127.0.0.1:25580\`，请在 Web 管理后台填写与 \`config/voxelhaven.json\` 相同的 \`bridgeToken\` 连接（生产部署请务必修改默认 Token）。
EOF
elif [[ "$LOADER" == "neoforge" ]]; then
  cat > "$OUT/README-DEPLOY.md" <<EOF
# VoxelHaven 体素秘境 (NeoForge ${NEOFORGE_VERSION} 1.21.1) 服务端部署说明

本发行包已预装官方 NeoForge \`${NEOFORGE_VERSION}\` \`libraries/\` 与启动参数。

1. 创建 \`eula.txt\` 并写入 \`eula=true\`。
2. 首次启动前可在 \`config/voxelhaven.json\` 中修改 \`bridgeToken\`、\`startingCoins\` 与各模块开关。
3. 使用 **Java 21** 运行 \`./start.sh\`（Linux/macOS）或 \`start.bat\`（Windows）。
4. 已内置 **G1GC 低停顿调优参数**（\`user_jvm_args.txt\`），堆大小可通过 \`SERVER_MEMORY\`（默认 4G）调整；\`server.properties\` 默认 \`view-distance=8\` / \`simulation-distance=6\`。
EOF
else
  cat > "$OUT/README-DEPLOY.md" <<EOF
# VoxelHaven 体素秘境 (fabric 1.21.1) 服务端部署说明

1. 将官方 \`fabric\` 1.21.1 服务端核心命名为 \`server.jar\` 放入本目录。
2. 请同时将 \`fabric-api\` 放入 \`mods/\` 目录。
3. 首次启动前可在 \`config/voxelhaven.json\` 中修改 \`bridgeToken\`、\`startingCoins\` 与各模块开关。
4. 已内置 **G1GC 低停顿调优参数**（\`user_jvm_args.txt\`），堆大小可通过 \`SERVER_MEMORY\`（默认 4G）调整。
5. 运行 \`./start.sh\`（Linux/macOS）或 \`start.bat\`（Windows）启动服务端。
EOF
fi

echo "✅ 已打包服务端发行目录: $OUT"
ls -la "$OUT" "$OUT/mods"
