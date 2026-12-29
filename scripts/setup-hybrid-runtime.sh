#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME_DIR="$ROOT/dist/hybrid-runtime"
mkdir -p "$RUNTIME_DIR"

download_if_missing() {
  local filename="$1"
  local url="$2"
  local target="$RUNTIME_DIR/$filename"
  if [[ -s "$target" ]]; then
    echo "♻ 已缓存: $filename"
    return 0
  fi
  echo "↓ 下载 Hybrid 运行时组件: $filename"
  curl -fSL --retry 3 --connect-timeout 15 --max-time 180 -A "VoxelHaven/1.0" -o "$target.tmp" "$url"
  mv "$target.tmp" "$target"
}

download_if_missing \
  "connector-2.0.0-beta.17+1.21.1-full.jar" \
  "https://cdn.modrinth.com/data/u58R1TMW/versions/IITF0PRC/connector-2.0.0-beta.17%2B1.21.1-full.jar"

download_if_missing \
  "forgified-fabric-api-0.116.15+2.3.6+1.21.1.jar" \
  "https://cdn.modrinth.com/data/Aqlf1Shp/versions/C4eskNuR/forgified-fabric-api-0.116.15%2B2.3.6%2B1.21.1.jar"

download_if_missing \
  "ConnectorExtras-1.12.1+1.21.1.jar" \
  "https://cdn.modrinth.com/data/FYpiwiBR/versions/dgLCqZyo/ConnectorExtras-1.12.1%2B1.21.1.jar"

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

for RUN_NAME in hybrid-server hybrid-client; do
  RUN_DIR="$ROOT/mods/neoforge/runs/$RUN_NAME"
  MODS_DIR="$RUN_DIR/mods"
  mkdir -p "$MODS_DIR"
  cp -f "$RUNTIME_DIR"/*.jar "$MODS_DIR/"
  if [[ -n "$PROBE_JAR" && -f "$PROBE_JAR" ]]; then
    cp -f "$PROBE_JAR" "$MODS_DIR/"
    echo "📦 已将纯 Fabric 探针模组 $(basename "$PROBE_JAR") 部署至 $MODS_DIR"
  fi
done

SERVER_DIR="$ROOT/mods/neoforge/runs/hybrid-server"
printf "eula=true\n" > "$SERVER_DIR/eula.txt"
cat > "$SERVER_DIR/server.properties" <<'EOF'
online-mode=false
server-port=25565
spawn-protection=0
max-tick-time=60000
view-distance=6
simulation-distance=6
EOF

echo "✅ Hybrid (NeoForge + Fabric 1.21.1) 运行环境准备完成！"
ls -lh "$RUNTIME_DIR"
