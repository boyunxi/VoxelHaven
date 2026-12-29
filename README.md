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

1. **自研跨加载器兼容层 (`com.voxelhaven.compat`)**
   - 统一抽象：`IPlatformHelper` / `IRegistryHelper` / `INetworkHelper` / `IEventHelper` / `IClientHelper`
   - 基于 Java `ServiceLoader` 实现零额外依赖的双端自动装配，一份核心源码同时编译出 `voxelhaven-fabric-1.21.1-1.0.0.jar` 与 `voxelhaven-neoforge-1.21.1-1.0.0.jar`。
2. **复古像素定制客户端与玩法**
   - **4 套实时切换主题**：经典橡木 / 深板岩夜色 / 琥珀锻炉 / 翡翠秘境（游戏内、Web 后台、Tauri 启动器三端配色同源）。
   - **自定义主菜单 (`VoxelTitleScreen`)**、**增强 HUD (`H`)**、**个性工坊 (`K`)**。
   - **原创 Vanilla+ 内容**：传送界碑、星晶矿石、回城罗盘、星晶碎片、星辉镐与星币/称号/家园指令 (`/vh`)。
   - **可插拔模组套件**：连锁采集 (`vein_miner`)、死亡墓碑 (`death_grave`)、一键整理/随身工作台 (`quick_tools`)、像素血条/耐久警示 (`pixel_ambience`)。
3. **Web 管理后台 + Yggdrasil 外置登录/皮肤站 + 分发中心**
   - 实时 TPS/MSPT/内存监控、WebSocket 控制台、玩家/界碑管理、模组策略热切换。
   - 完整实现 Authlib-Injector / Yggdrasil 协议（自动生成 4096 位 RSA 密钥对签名皮肤与披风）。
   - 自动扫描双端 Gradle 产物并生成带 **SHA-256 校验**的 Fabric / NeoForge 分发清单。
4. **Tauri v2 + Rust 专属跨加载器启动器**
   - 独立纯 Rust 核心 Crate `voxelhaven-launcher-core`（含 SHA-256 增量同步、Minecraft 离线 UUID v3、Yggdrasil 登录、G1GC / Authlib-Injector JVM 指令构建器与无头 CLI `vh-launcher-cli`）。
   - Arch/CachyOS Linux 打包原生桌面窗口前需安装：`sudo pacman -S webkit2gtk-4.1`。

## 3 步新增跨加载器自定义模组

1. 在 `mods/common/src/main/java/com/voxelhaven/modules/` 下实现 `IVoxelModule` 接口（可参考 `ExampleCustomModule.java`）。
2. 在 `ModuleManager.initDefaults()` 中调用 `register(new YourCustomModule());`。
3. 运行构建命令，Fabric 与 NeoForge 双端自动同时生效：
   ```bash
   cd mods && ./gradlew :common:compileJava :fabric:build :neoforge:build
   ```

## 快速启动与打包

```bash
# 1. 全栈构建（双端 Mod + Web 后台 + Tauri 前端与 Rust 核心）
./scripts/build-all.sh

# 2. 启动 Web 管理后台 (:3800)
./scripts/dev-start.sh

# 3. 运行或打包 Tauri v2 桌面启动器（Linux 需先安装 webkit2gtk-4.1）
cd launcher && npm run tauri dev
# 或打包原生安装包: npm run tauri build

# 4. 打包服务端发行目录 (fabric 或 neoforge)
./scripts/package-server.sh fabric
./scripts/package-server.sh neoforge
```

## 默认测试账号与 CLI 示例

- Web 皮肤站 / Yggdrasil 默认管理员：`SteveAdmin` / `voxelhaven123`
- 原生 Rust CLI 示例：
  ```bash
  launcher/src-tauri/target/debug/vh-launcher-cli status --loader fabric
  launcher/src-tauri/target/debug/vh-launcher-cli sync --loader neoforge --instance-dir /tmp/vh-nf
  launcher/src-tauri/target/debug/vh-launcher-cli launch --loader fabric --mode yggdrasil --user SteveAdmin
  ```
