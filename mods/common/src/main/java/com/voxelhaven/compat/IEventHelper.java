package com.voxelhaven.compat;

import com.mojang.brigadier.CommandDispatcher;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.damagesource.DamageSource;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.block.state.BlockState;

import java.util.function.Consumer;

public interface IEventHelper {
    @FunctionalInterface
    interface BlockBreakCallback {
        boolean allowBreak(ServerLevel level, ServerPlayer player, BlockPos pos, BlockState state);
    }

    @FunctionalInterface
    interface PlayerDeathCallback {
        boolean allowDefaultDeathDrops(ServerPlayer player, DamageSource source);
    }

    @FunctionalInterface
    interface ChatCallback {
        /** Return true to allow default vanilla chat broadcast, or false if handled/cancelled. */
        boolean allowChatMessage(ServerPlayer player, String rawMessage);
    }

    @FunctionalInterface
    interface NameFormatCallback {
        Component format(Player player, Component original);
    }

    void onServerStarting(Consumer<MinecraftServer> listener);

    void onServerStopping(Consumer<MinecraftServer> listener);

    void onServerTick(Consumer<MinecraftServer> listener);

    void onRegisterCommands(Consumer<CommandDispatcher<CommandSourceStack>> listener);

    void onPlayerJoin(Consumer<ServerPlayer> listener);

    void onPlayerLeave(Consumer<ServerPlayer> listener);

    void onBlockBreak(BlockBreakCallback listener);

    void onPlayerDeath(PlayerDeathCallback listener);

    default void onServerChat(ChatCallback listener) {
    }

    default void onFormatDisplayName(NameFormatCallback listener) {
    }

    default void onFormatTabListName(NameFormatCallback listener) {
    }

    default void refreshPlayerNames(ServerPlayer player) {
    }
}
