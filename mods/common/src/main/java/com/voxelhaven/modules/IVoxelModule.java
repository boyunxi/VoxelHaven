package com.voxelhaven.modules;

import com.voxelhaven.network.QuickActionPayload;
import net.minecraft.core.BlockPos;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.damagesource.DamageSource;
import net.minecraft.world.level.block.state.BlockState;

public interface IVoxelModule {
    String id();

    String displayName();

    String description();

    default boolean defaultEnabled() {
        return true;
    }

    default void onServerStarting(MinecraftServer server) {
    }

    default boolean onBlockBreak(ServerLevel level, ServerPlayer player, BlockPos pos, BlockState state) {
        return true;
    }

    default boolean onPlayerDeath(ServerPlayer player, DamageSource source) {
        return true;
    }

    default boolean handleQuickAction(ServerPlayer player, QuickActionPayload.Action action) {
        return false;
    }
}
