package com.voxelhaven.modules;

import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.network.QuickActionPayload;
import net.minecraft.core.BlockPos;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.damagesource.DamageSource;
import net.minecraft.world.level.block.state.BlockState;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class ModuleManager {
    private static final Map<String, IVoxelModule> MODULES = new LinkedHashMap<>();
    /** Snapshot of enabled modules, rebuilt only on registration/toggle so hot events skip lookups. */
    private static volatile IVoxelModule[] activeModules = new IVoxelModule[0];

    private ModuleManager() {
    }

    public static void initDefaults() {
        if (!MODULES.isEmpty()) {
            return;
        }
        register(new VeinMinerModule());
        register(new DeathGraveModule());
        register(new QuickToolsModule());
        register(new PixelAmbienceModule());
        register(new ExampleCustomModule());
        VoxelHavenConstants.LOG.info("Registered {} VoxelHaven modules", MODULES.size());
    }

    public static void register(IVoxelModule module) {
        MODULES.put(module.id(), module);
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        cfg.enabledModules.putIfAbsent(module.id(), module.defaultEnabled());
        rebuildActiveModules();
    }

    private static void rebuildActiveModules() {
        List<IVoxelModule> active = new ArrayList<>();
        for (IVoxelModule mod : MODULES.values()) {
            if (isEnabled(mod.id())) {
                active.add(mod);
            }
        }
        activeModules = active.toArray(new IVoxelModule[0]);
    }

    public static List<IVoxelModule> getAllModules() {
        return Collections.unmodifiableList(new ArrayList<>(MODULES.values()));
    }

    public static boolean isEnabled(String moduleId) {
        IVoxelModule mod = MODULES.get(moduleId);
        if (mod == null) {
            return false;
        }
        return VoxelHavenConfig.get().isModuleEnabled(moduleId, mod.defaultEnabled());
    }

    public static boolean setModuleEnabled(String moduleId, boolean enabled) {
        if (!MODULES.containsKey(moduleId)) {
            return false;
        }
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        cfg.setModuleEnabled(moduleId, enabled);
        cfg.save();
        rebuildActiveModules();
        return true;
    }

    public static List<String> getActiveModuleIds() {
        IVoxelModule[] active = activeModules;
        List<String> ids = new ArrayList<>(active.length);
        for (IVoxelModule mod : active) {
            ids.add(mod.id());
        }
        return ids;
    }

    public static void onServerStarting(MinecraftServer server) {
        for (IVoxelModule mod : activeModules) {
            mod.onServerStarting(server);
        }
    }

    public static boolean onBlockBreak(ServerLevel level, ServerPlayer player, BlockPos pos, BlockState state) {
        for (IVoxelModule mod : activeModules) {
            if (!mod.onBlockBreak(level, player, pos, state)) {
                return false;
            }
        }
        return true;
    }

    public static boolean onPlayerDeath(ServerPlayer player, DamageSource source) {
        for (IVoxelModule mod : activeModules) {
            if (!mod.onPlayerDeath(player, source)) {
                return false;
            }
        }
        return true;
    }

    public static void handleQuickAction(ServerPlayer player, QuickActionPayload.Action action) {
        for (IVoxelModule mod : activeModules) {
            if (mod.handleQuickAction(player, action)) {
                return;
            }
        }
    }
}
