# VoxelHaven · 体素秘境

一套面向 **Minecraft Java 1.21.1** 的全栈个性化定制项目，采用 **复古像素 / 原版增强风（Vanilla+）** 视觉语言，内置自研 **Fabric + NeoForge 双端兼容层**、定制客户端/服务端核心模组、可插拔功能模块套件、Web 管理后台（含外置登录/皮肤站与分发清单）以及基于 **Tauri v2 + Rust** 的专属跨加载器桌面启动器。

## 项目结构

```text
VoxelHaven/
├── mods/                         # Gradle 多加载器模组工程 (Minecraft 1.21.1 / Java 21)
│   ├── common/                   # 跨平台核心代码、compat SPI、UI/HUD、玩法、桥接与 4 大模块
│   ├── fabric/                   # Fabric 1.21.1 适配器与 MinecraftScreenMixin
│   └── neoforge/                 # NeoForge 1.21.1 适配器 (DeferredRegister + ModBus 事件)
├── web-panel/
│   ├── server/                   # Express + WebSocket + Yggdrasil RSA-4096 + 分发清单中心 (:3800)
│   └── client/                   # React + Vite + Tailwind 复古像素管理后台前端
├── launcher/                     # Tauri v2 原生桌面启动器 (React + Rust)
│   ├── src/                      # 复古像素桌面前端 (@tauri-apps/api/core IPC)
│   └── src-tauri/
│       ├── src/                  # Tauri v2 命令桥接层 & 窗口配置
│       └── core/                 # 纯 Rust 核心库 (SHA-256 增量同步 / Yggdrasil / JVM 构建 / CLI)
└── scripts/                      # 像素贴图生成、全栈构建、服务端一键打包与启动脚本
```

## 核心亮点

1. **Hybrid 单实例双核混装（NeoForge + Fabric 同时运行）**
   - 客户端与服务端均基于 **NeoForge 1.21.1 + Sinytra Connector (`2.0.0-beta.17`) + Forgified Fabric API (`0.116.15+2.3.6`) + Connector Extras (`1.12.1`)**，可在**同一个进程**里同时放置并加载 NeoForge `.jar` 和 Fabric `.jar` 模组。
   - 内置纯 Fabric 探针模组 `mods/fabric-probe`（`voxelhaven_fabric_probe`，注册 `/vhfabric`），已实机验证与原生 NeoForge `voxelhaven` 主模组在同一个服务端及客户端进程内同时生效。
   - `IPlatformHelper` 与 `ServerBridgeHttp` 自动暴露 `hybridMode`、`runtimeLabel`、`loadedNeoForgeMods` 与 `loadedFabricMods`。
2. **自研跨加载器兼容层 (`com.voxelhaven.compat`)**
   - 统一抽象：`IPlatformHelper` / `IRegistryHelper` / `INetworkHelper` / `IEventHelper` / `IClientHelper`
   - 基于 Java `ServiceLoader` 实现零额外依赖的双端自动装配，一份核心源码同时编译出 `voxelhaven-fabric-1.21.1-1.0.0.jar` 与 `voxelhaven-neoforge-1.21.1-1.0.0.jar`。
3. **复古像素定制客户端、服务端魔改个性化与玩法**
   - **4 套实时切换主题**：经典橡木 / 深板岩夜色 / 琥珀锻炉 / 翡翠秘境（游戏内、Web 后台、Tauri 启动器三端配色同源）。
   - **中文昵称全场景联动**：支持启动器仅填中文昵称一键注册（自动派生协议安全 ID `vh_xxxxxxxx`）并用中文名登录；游戏内 Tab 列表、聊天（`[称号] 中文名 » 消息`）、记分板前缀、进服 Title/Subtitle 欢迎语、HUD 与 `/vh nick <中文名>` 全面生效。
   - **统一星币经济与装扮商城**：服务端 `RealmDataStore` 与 Web 账号中心双向实时同步星币余额；内置 **6 款 64×32 复古像素披风**（自动经 RSA-4096 Yggdrasil `CAPE` 纹理全服可见）、**5 款粒子光环拖尾**与 **5 款专属称号**，支持在启动器商城、游戏内工坊（`K` → 装扮商城）及 `/vh shop|buy|equip|checkin` 购买/装备与连签领币。
   - **自定义主菜单 (`VoxelTitleScreen`)**、**增强 HUD (`H`)**、**个性工坊 (`K`)**。
   - **原创 Vanilla+ 内容**：传送界碑、星晶矿石、回城罗盘、星晶碎片、星辉镐与星币/称号/家园指令 (`/vh`)。
   - **可插拔模组套件**：连锁采集 (`vein_miner`)、死亡墓碑 (`death_grave`)、一键整理/随身工作台 (`quick_tools`)、像素血条/耐久警示 (`pixel_ambience`)。
4. **Web 管理后台 + Yggdrasil 外置登录/皮肤站 + 服务端模组与资源包分发中心**
   - 实时 TPS/MSPT/内存监控、WebSocket 控制台、玩家/界碑管理、模组策略热切换，以及 **「服务端个性化」热配置页签**（进服大标题、Tab 页眉页脚、聊天格式、签到奖励与改名费用免重启推送全服）。
   - 完整实现 Authlib-Injector / Yggdrasil 协议（自动生成 4096 位 RSA 密钥对签名皮肤与披风，支持中文昵称登录）；皮肤/披风上传严格校验管理员或本人 Token 及 PNG 魔数/尺寸（`64×64` / `64×32` / `128×128` 皮肤、`64×32` / `128×64` 披风），后台 `SkinPreview` 支持正/背面全身像素预览与披风叠加。
   - 支持 **Hybrid / NeoForge / Fabric** 三套带 **SHA-256 校验**的分发清单，提供 `.jar` 上传零依赖自动识别，并**自动扫描合并在线 MC 服务端 `mods/` 目录为必装客户端模组**（安全代理下载，不暴露 `bridgeToken`）；同时支持**客户端资源包（`resourcepacks/`）与预设配置（`config/`）分发**。
5. **Tauri v2 + Rust 专属跨加载器启动器**
   - 默认启用 **Hybrid 1.21.1（NeoForge + Fabric 混装）** 与 **自动直连进服 (`autoConnect`)**，内置中文昵称注册登录、**玩家衣橱抽屉（上传自定义 PNG 皮肤、Classic/Slim 模型切换、正/背面全身与披风预览）**、**星币装扮商城抽屉**、**Java 21 智能探测与便携版 Eclipse Temurin 21 一键自动安装**（缓存至 `~/.voxelhaven/runtime/java/`，未安装且未指定自定义路径时一键进服自动拉取）、**Minecraft SLP 实时测速与多服切换收藏卡片**、**Authlib-Injector 多镜像自动缓存与 SHA-256 校验**、**MC 1.21.1 + NeoForge 21.1.269 / Fabric 0.20.1 运行时自动拉取**、**真实 `-p` / `-cp` JVM 参数构建器**、SHA-256 增量模组与资源包/预设同步与无头 CLI `vh-launcher-cli`。
   - Tauri v2 桌面端已支持全异步命令、**真·一键进游戏 / 停止进程生命周期管理**、实时下载进度条以及可筛选/搜索/复制的 **实时游戏日志控制台 (`LogConsole`)**。
   - Arch/CachyOS Linux 打包原生桌面窗口前需安装：`sudo pacman -S webkit2gtk-4.1`。
6. **全栈服务端性能优化**
   - **Minecraft 服务端模组**：`RealmDataStore` 改为主线程一致性快照 + 单槽位合并写盘（慢盘下只保留最新快照，磁盘失败退避重试）+ 临时文件原子替换（不再在 tick 线程同步全量写 JSON），停服 `flushSync` 以 FIFO 屏障显式等待最终快照落盘；面板同步 outbox 使用专用单线程守护执行器；桥接 HTTP 改用 Java 21 虚拟线程并流式传输模组 JAR；`ModuleManager` 缓存启用模块快照，方块破坏/死亡/快捷操作热路径不再逐模块查表；Tab/粒子/名称格式化路径去除 Optional 分配，TPS 滚动均值降为 O(1)；配置文件原子写入。
   - **Web 管理后台服务端**：账号/令牌/UUID O(1) 哈希索引替代线性扫描；scrypt 密码校验改异步，避免阻塞事件循环（并在并发临界区复检身份唯一性）；RSA 密钥内存缓存 + Yggdrasil 签名响应缓存；`store.json` 压缩序列化 + `setImmediate` 合并写盘 + 失败指数退避自动重试 + 优雅停机强制落盘，`/api/health` 暴露持久化健康状态；文件哈希缓存基于 inode/ctime/纳秒级 mtime 失效；内容寻址纹理启用强缓存；模组代理流式转发 + 在线模组列表短 TTL 缓存。
   - **部署默认值**：`package-server.sh` 生成的启动脚本内置 G1GC 低停顿调优参数（`-Xms/-Xmx` 统一由 `SERVER_MEMORY` 控制），默认 `view-distance=8` / `simulation-distance=6` 与 `max-tick-time=60000`。

## 快速启动与打包

> 环境要求：**Node.js ≥ 22**（E2E 脚本使用内置 `WebSocket`）、**Java 21**（Minecraft 1.21.1 运行时；Gradle 宿主如需运行 Fabric Loom 请使用默认 JDK 25+）与 **Rust/Cargo**。

```bash
# 1. 先全栈构建（双端 Mod + Fabric Probe + Web 后台 + Tauri 前端与 Rust 核心）
./scripts/build-all.sh

# 2. 下载并校验 Sinytra Connector + Forgified Fabric API + ConnectorExtras，
#    部署探针到 Hybrid 运行目录并同步开发服 bridgeToken（默认 vh_demo_local_token）
./scripts/setup-hybrid-runtime.sh

# 3. 打包可直接运行的 Hybrid 双核服务端发行目录（已内置 NeoForge 21.1.269 libraries 与 unix_args.txt）
./scripts/package-server.sh hybrid
# 如需覆盖已有 world/ 存档目录，显式传入 FORCE=1

# 以下 3 步请分别在独立终端运行（第 4、5 步为前台阻塞进程）：
# 终端 A：启动 Web 管理后台 (:3800)
./scripts/dev-start.sh

# 终端 B：运行双核服务端开发联调（客户端可将 runHybridServer 替换为 runHybridClient）
(cd mods && ./gradlew :neoforge:runHybridServer --no-daemon)

# 终端 C：执行全链路桥接 E2E 验证（含管理员登录校验、/vhfabric 纯 Fabric 指令与混合模组识别）
node scripts/verify-live-bridge.mjs --expected-loader NeoForge --expect-hybrid
```

> 说明：Tauri 启动器现已实装 **Java 21 自动探测、Authlib-Injector 多镜像缓存、MC 1.21.1 + NeoForge / Fabric 真实运行时引导、`-p` / `-cp` 参数装配与实时日志控制台**；共享运行时缓存位于 `~/.voxelhaven/runtime/`，跨 `hybrid` / `neoforge` / `fabric` 实例复用 `libraries/` 与 `assets/`。

## 默认管理员账号与 CLI 示例

- Web 管理后台 / 外置皮肤站默认管理员：`SteveAdmin` / `voxelhaven123`（所有后台写接口与 `/ws/console` 均需管理员 Bearer Token 鉴权，生产环境请立即修改密码与 `bridgeToken`）
- 原生 Rust CLI 示例：
  ```bash
  launcher/src-tauri/target/debug/vh-launcher-cli java
  launcher/src-tauri/target/debug/vh-launcher-cli install-java
  launcher/src-tauri/target/debug/vh-launcher-cli ping --server 127.0.0.1:25565
  launcher/src-tauri/target/debug/vh-launcher-cli status --loader hybrid
  launcher/src-tauri/target/debug/vh-launcher-cli prepare --loader hybrid --with-authlib
  launcher/src-tauri/target/debug/vh-launcher-cli sync --loader hybrid --instance-dir /tmp/vh-hybrid
  launcher/src-tauri/target/debug/vh-launcher-cli launch --loader hybrid --mode yggdrasil --user SteveAdmin
  ```
