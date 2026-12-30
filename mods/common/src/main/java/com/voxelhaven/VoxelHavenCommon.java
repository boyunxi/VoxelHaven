package com.voxelhaven;

import com.voxelhaven.bridge.ServerBridgeHttp;
import com.voxelhaven.client.ClientProfileState;
import com.voxelhaven.compat.IEventHelper;
import com.voxelhaven.compat.INetworkHelper;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.gameplay.RealmCommands;
import com.voxelhaven.gameplay.RealmDataStore;
import com.voxelhaven.gameplay.VoxelHavenRegistry;
import com.voxelhaven.modules.ModuleManager;
import com.voxelhaven.network.CosmeticActionPayload;
import com.voxelhaven.network.QuickActionPayload;
import com.voxelhaven.network.SyncProfilePayload;
import com.voxelhaven.network.WaystoneTeleportPayload;
import com.voxelhaven.server.PanelSyncClient;
import com.voxelhaven.server.ServerPersonalizationService;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;

import java.util.List;
import java.util.Optional;

public final class VoxelHavenCommon {
    private static volatile RealmDataStore dataStore;
    private static volatile ServerBridgeHttp bridgeHttp;
    private static volatile Runnable waystoneScreenOpener = () -> {
    };
    private static boolean initialized = false;

    private VoxelHavenCommon() {
    }

    public static void init() {
        if (initialized) {
            return;
        }
        initialized = true;

        VoxelHavenConfig.get();
        VoxelHavenRegistry.init();
        ModuleManager.initDefaults();
        registerNetworking();
        registerEvents();

        VoxelHavenConstants.LOG.info(
                "VoxelHaven {} initialized on {} via Compat Layer v{}",
                VoxelHavenConstants.MOD_VERSION,
                PlatformServices.PLATFORM.getRuntimeLabel(),
                VoxelHavenConstants.COMPAT_VERSION
        );
        if (PlatformServices.PLATFORM.isHybridMode()) {
            VoxelHavenConstants.LOG.info(
                    "Hybrid runtime active via {} | NeoForge mods: {} | Fabric mods: {}",
                    PlatformServices.PLATFORM.getHybridEngine(),
                    PlatformServices.PLATFORM.getNativeModIds(),
                    PlatformServices.PLATFORM.getFabricModIds()
            );
        }
    }

    public static RealmDataStore getDataStore() {
        return dataStore;
    }

    public static ServerBridgeHttp getBridgeHttp() {
        return bridgeHttp;
    }

    public static void setWaystoneScreenOpener(Runnable opener) {
        waystoneScreenOpener = opener != null ? opener : () -> {
        };
    }

    public static void openWaystoneScreenHook() {
        waystoneScreenOpener.run();
    }

    private static void registerNetworking() {
        INetworkHelper net = PlatformServices.NETWORK;

        net.registerS2C(SyncProfilePayload.TYPE, SyncProfilePayload.STREAM_CODEC, (payload, ctx) ->
                ctx.execute(() -> ClientProfileState.apply(payload))
        );

        net.registerC2S(WaystoneTeleportPayload.TYPE, WaystoneTeleportPayload.STREAM_CODEC, (payload, ctx) ->
                ctx.execute(() -> handleWaystoneTeleport(ctx.player(), payload.waystoneName()))
        );

        net.registerC2S(QuickActionPayload.TYPE, QuickActionPayload.STREAM_CODEC, (payload, ctx) ->
                ctx.execute(() -> ModuleManager.handleQuickAction(ctx.player(), payload.action()))
        );

        net.registerC2S(CosmeticActionPayload.TYPE, CosmeticActionPayload.STREAM_CODEC, (payload, ctx) ->
                ctx.execute(() -> ServerPersonalizationService.handleCosmeticAction(
                        ctx.player(), payload.action(), payload.targetId()
                ))
        );
    }

    private static void registerEvents() {
        IEventHelper events = PlatformServices.EVENTS;

        events.onServerStarting(server -> {
            dataStore = new RealmDataStore(server);
            bridgeHttp = new ServerBridgeHttp(server);
            bridgeHttp.start();
            PanelSyncClient.pullPersonalizationAsync(server);
            ModuleManager.onServerStarting(server);
        });

        events.onServerStopping(server -> {
            if (bridgeHttp != null) {
                bridgeHttp.stop();
                bridgeHttp = null;
            }
            if (dataStore != null) {
                if (!dataStore.flushSync()) {
                    VoxelHavenConstants.LOG.error("Realm data flush did not complete cleanly on server stop");
                }
                dataStore = null;
            }
        });

        events.onServerTick(server -> {
            if (bridgeHttp != null) {
                bridgeHttp.onServerTick();
            }
            ServerPersonalizationService.onServerTick(server);
        });

        events.onRegisterCommands(RealmCommands::register);

        events.onPlayerJoin(player -> {
            if (dataStore != null) {
                dataStore.getOrCreatePlayer(player);
            }
            ServerPersonalizationService.onPlayerJoin(player);
            syncPlayerProfile(player);
            player.displayClientMessage(
                    Component.literal("§6[VoxelHaven] §7欢迎来到体素秘境！加载器: §b"
                            + PlatformServices.PLATFORM.getPlatformName()
                            + " §7| §e/vh shop §7商城 · §e/vh nick <中文名> §7· §e/vh checkin §7签到 · §eK §7工坊"),
                    false
            );
            if (bridgeHttp != null) {
                bridgeHttp.appendLog("JOIN", player.getGameProfile().getName() + " joined the realm");
            }
        });

        events.onPlayerLeave(player -> {
            if (bridgeHttp != null) {
                bridgeHttp.appendLog("LEAVE", player.getGameProfile().getName() + " left the realm");
            }
        });

        events.onServerChat(ServerPersonalizationService::handleChatMessage);
        events.onFormatDisplayName(ServerPersonalizationService::formatDisplayName);
        events.onFormatTabListName(ServerPersonalizationService::formatTabListName);

        events.onBlockBreak(ModuleManager::onBlockBreak);
        events.onPlayerDeath(ModuleManager::onPlayerDeath);
    }

    private static void handleWaystoneTeleport(ServerPlayer player, String waystoneName) {
        if (dataStore == null) {
            return;
        }
        Optional<RealmDataStore.WaystoneRecord> opt = dataStore.getWaystone(waystoneName);
        if (opt.isEmpty()) {
            player.displayClientMessage(Component.literal("§c未找到该传送界碑: " + waystoneName), true);
            return;
        }
        RealmDataStore.PlayerRecord rec = dataStore.getOrCreatePlayer(player);
        int cost = VoxelHavenConfig.get().waystoneTeleportCostCoins;
        if (rec.starCoins < cost) {
            player.displayClientMessage(Component.literal("§c星币不足！需要 " + cost + " 星币，当前: " + rec.starCoins), true);
            return;
        }
        RealmDataStore.WaystoneRecord ws = opt.get();
        ServerLevel targetLevel = RealmCommands.findLevel(player, ws.dimension);
        rec.starCoins -= cost;
        dataStore.save();
        RealmDataStore.PendingSyncOp op = PanelSyncClient.newOp(rec.uuid, "delta_coins");
        op.deltaCoins = -cost;
        PanelSyncClient.enqueueAndFlush(player.server, op);
        RealmCommands.teleport(player, targetLevel, new BlockPos(ws.x, ws.y + 1, ws.z));
        player.displayClientMessage(Component.literal("§b[传送界碑] §a已传送至 §e" + ws.name + " §7(-" + cost + " 星币)"), true);
        syncPlayerProfile(player);
    }

    public static void syncPlayerProfile(ServerPlayer player) {
        if (dataStore == null) {
            return;
        }
        RealmDataStore.PlayerRecord rec = dataStore.getOrCreatePlayer(player);
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        SyncProfilePayload payload = new SyncProfilePayload(
                rec.displayName != null ? rec.displayName : rec.name,
                rec.title,
                rec.starCoins,
                cfg.motd,
                cfg.waystoneTeleportCostCoins,
                ModuleManager.getActiveModuleIds(),
                dataStore.toNetworkWaystones(),
                rec.equippedCapeId,
                rec.equippedTrailId,
                rec.ownedCosmetics != null ? rec.ownedCosmetics : List.of()
        );
        PlatformServices.NETWORK.sendToPlayer(player, payload);
    }

    public static void broadcastSyncToAll(MinecraftServer server) {
        for (ServerPlayer p : server.getPlayerList().getPlayers()) {
            syncPlayerProfile(p);
        }
    }
}
