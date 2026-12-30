package com.voxelhaven.compat;

import com.mojang.brigadier.CommandDispatcher;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

import java.util.function.Consumer;

/** No-op event stub for plain JVM self-tests. */
public final class TestEventHelper implements IEventHelper {
    @Override
    public void onServerStarting(Consumer<MinecraftServer> listener) {
    }

    @Override
    public void onServerStopping(Consumer<MinecraftServer> listener) {
    }

    @Override
    public void onServerTick(Consumer<MinecraftServer> listener) {
    }

    @Override
    public void onRegisterCommands(Consumer<CommandDispatcher<CommandSourceStack>> listener) {
    }

    @Override
    public void onPlayerJoin(Consumer<ServerPlayer> listener) {
    }

    @Override
    public void onPlayerLeave(Consumer<ServerPlayer> listener) {
    }

    @Override
    public void onBlockBreak(BlockBreakCallback listener) {
    }

    @Override
    public void onPlayerDeath(PlayerDeathCallback listener) {
    }
}
