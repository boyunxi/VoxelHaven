#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME_DIR="$ROOT/dist/hybrid-runtime"
DEV_BRIDGE_TOKEN="${VOXELHAVEN_BRIDGE_TOKEN:-vh_demo_local_token}"
mkdir -p "$RUNTIME_DIR"

verify_sha256() {
  local file="$1"
  local expected="$2"
  local actual
  actual="$(sha256sum "$file" | awk '{print $1}')"
  [[ "$actual" == "$expected" ]]
}

download_verified() {
  local filename="$1"
  local url="$2"
  local expected_sha256="$3"
  local target="$RUNTIME_DIR/$filename"
  if [[ -s "$target" ]]; then
    if verify_sha256 "$target" "$expected_sha256"; then
      echo "♻ 已缓存并通过 SHA-256 校验: $filename"
      return 0
    fi
    echo "⚠ 缓存文件 SHA-256 不匹配，重新下载: $filename"
    rm -f "$target"
  fi
  echo "↓ 下载 Hybrid 运行时组件: $filename"
  curl -fSL --retry 3 --connect-timeout 15 --max-time 180 -A "VoxelHaven/1.0" -o "$target.tmp" "$url"
  if ! verify_sha256 "$target.tmp" "$expected_sha256"; then
    rm -f "$target.tmp"
    echo "❌ 下载文件 SHA-256 校验失败: $filename"
    exit 1
  fi
  mv "$target.tmp" "$target"
}

download_verified \
  "connector-2.0.0-beta.17+1.21.1-full.jar" \
  "https://cdn.modrinth.com/data/u58R1TMW/versions/IITF0PRC/connector-2.0.0-beta.17%2B1.21.1-full.jar" \
  "ca70b57df3a7a4e8d211fea7ff3ae77e768482af374f26bf953ff5fd755564f0"

download_verified \
  "forgified-fabric-api-0.116.15+2.3.6+1.21.1.jar" \
  "https://cdn.modrinth.com/data/Aqlf1Shp/versions/C4eskNuR/forgified-fabric-api-0.116.15%2B2.3.6%2B1.21.1.jar" \
  "bcbb5d8479032690d53debfcf61c0477080ff6d1d4dae9a9a85122b47377646a"

download_verified \
  "ConnectorExtras-1.12.1+1.21.1.jar" \
  "https://cdn.modrinth.com/data/FYpiwiBR/versions/dgLCqZyo/ConnectorExtras-1.12.1%2B1.21.1.jar" \
  "ee89c3425b9a4bff766aaff02ccf8110c06f5da6ef5d71974556885cf25d4880"

python3 - "$RUNTIME_DIR" <<'PY'
import hashlib, json, pathlib, sys
runtime_dir = pathlib.Path(sys.argv[1])
files = []
for p in sorted(runtime_dir.glob("*.jar")):
    data = p.read_bytes()
    files.append({
        "fileName": p.name,
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    })
manifest = {
    "minecraftVersion": "1.21.1",
    "baseLoader": "neoforge",
    "engine": "Sinytra Connector",
    "files": files,
}
(runtime_dir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"✅ 已生成 {runtime_dir / 'manifest.json'} ({len(files)} 个核心 JAR)")
PY

PROBE_JAR="$(ls "$ROOT/mods/fabric-probe/build/libs"/voxelhaven-fabric-probe-1.21.1-*.jar 2>/dev/null | grep -vE -- '-(sources|dev|javadoc)\.jar$' | head -n 1 || true)"
if [[ -z "$PROBE_JAR" || ! -f "$PROBE_JAR" ]]; then
  echo "🔨 未找到 fabric-probe 产物，先构建探针模组..."
  (cd "$ROOT/mods" && ./gradlew :fabric-probe:build -x test --no-daemon)
  PROBE_JAR="$(ls "$ROOT/mods/fabric-probe/build/libs"/voxelhaven-fabric-probe-1.21.1-*.jar 2>/dev/null | grep -vE -- '-(sources|dev|javadoc)\.jar$' | head -n 1 || true)"
fi
[[ -n "$PROBE_JAR" && -f "$PROBE_JAR" ]] || { echo "❌ fabric-probe 构建失败"; exit 1; }

for RUN_NAME in hybrid-server hybrid-client; do
  RUN_DIR="$ROOT/mods/neoforge/runs/$RUN_NAME"
  MODS_DIR="$RUN_DIR/mods"
  mkdir -p "$MODS_DIR"
  rm -f "$MODS_DIR"/connector-*.jar "$MODS_DIR"/forgified-fabric-api-*.jar "$MODS_DIR"/ConnectorExtras-*.jar "$MODS_DIR"/voxelhaven-fabric-probe-*.jar
  cp -f \
    "$RUNTIME_DIR/connector-2.0.0-beta.17+1.21.1-full.jar" \
    "$RUNTIME_DIR/forgified-fabric-api-0.116.15+2.3.6+1.21.1.jar" \
    "$RUNTIME_DIR/ConnectorExtras-1.12.1+1.21.1.jar" \
    "$MODS_DIR/"
  cp -f "$PROBE_JAR" "$MODS_DIR/"
  echo "📦 已将纯 Fabric 探针模组 $(basename "$PROBE_JAR") 部署至 $MODS_DIR"
done

SERVER_DIR="$ROOT/mods/neoforge/runs/hybrid-server"
if [[ ! -f "$SERVER_DIR/eula.txt" ]]; then
  printf "eula=true\n" > "$SERVER_DIR/eula.txt"
fi
if [[ ! -f "$SERVER_DIR/server.properties" ]]; then
  cat > "$SERVER_DIR/server.properties" <<'EOF'
online-mode=false
server-port=25565
spawn-protection=0
max-tick-time=60000
view-distance=6
simulation-distance=6
EOF
fi

# Merge known dev bridge token into hybrid-server config without clobbering existing settings
mkdir -p "$SERVER_DIR/config"
python3 - "$SERVER_DIR/config/voxelhaven.json" "$DEV_BRIDGE_TOKEN" <<'PY'
import json, pathlib, sys
cfg_path = pathlib.Path(sys.argv[1])
token = sys.argv[2]
data = {}
if cfg_path.exists():
    try:
        loaded = json.loads(cfg_path.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            data = loaded
    except Exception:
        data = {}
data["bridgeEnabled"] = True
data.setdefault("bridgeHost", "127.0.0.1")
data.setdefault("bridgePort", 25580)
data["bridgeToken"] = token
cfg_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"🔑 已同步开发服 bridgeToken 至 {cfg_path}")
PY

echo "✅ Hybrid (NeoForge + Fabric 1.21.1) 运行环境准备完成！"
ls -lh "$RUNTIME_DIR"
