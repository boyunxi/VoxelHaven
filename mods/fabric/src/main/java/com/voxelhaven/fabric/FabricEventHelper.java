package com.voxelhaven.fabric;

import com.mojang.brigadier.CommandDispatcher;
import com.voxelhaven.compat.IEventHelper;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.fabricmc.fabric.api.entity.event.v1.ServerLivingEntityEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents;
import net.fabricmc.fabric.api.message.v1.ServerMessageEvents;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.player.Player;

import java.util.function.Consumer;

public class FabricEventHelper implements IEventHelper {
    private static volatile NameFormatCallback displayNameFormatter;
    private static volatile NameFormatCallback tabListNameFormatter;

    public static Component applyDisplayNameFormat(Player player, Component original) {
        NameFormatCallback cb = displayNameFormatter;
        return cb != null ? cb.format(player, original) : original;
    }

    public static Component applyTabListNameFormat(ServerPlayer player, Component original) {
        NameFormatCallback cb = tabListNameFormatter;
        return cb != null ? cb.format(player, original) : original;
    }

    @Override
    public void onServerStarting(Consumer<MinecraftServer> listener) {
        ServerLifecycleEvents.SERVER_STARTING.register(listener::accept);
    }

    @Override
    public void onServerStopping(Consumer<MinecraftServer> listener) {
        ServerLifecycleEvents.SERVER_STOPPING.register(listener::accept);
    }

    @Override
    public void onServerTick(Consumer<MinecraftServer> listener) {
        ServerTickEvents.END_SERVER_TICK.register(listener::accept);
    }

    @Override
    public void onRegisterCommands(Consumer<CommandDispatcher<CommandSourceStack>> listener) {
        CommandRegistrationCallback.EVENT.register((dispatcher, registryAccess, env) -> listener.accept(dispatcher));
    }

    @Override
    public void onPlayerJoin(Consumer<ServerPlayer> listener) {
        ServerPlayConnectionEvents.JOIN.register((handler, sender, server) -> listener.accept(handler.getPlayer()));
    }

    @Override
    public void onPlayerLeave(Consumer<ServerPlayer> listener) {
        ServerPlayConnectionEvents.DISCONNECT.register((handler, server) -> listener.accept(handler.getPlayer()));
    }

    @Override
    public void onBlockBreak(BlockBreakCallback listener) {
        PlayerBlockBreakEvents.BEFORE.register((world, player, pos, state, blockEntity) -> {
            if (world instanceof ServerLevel serverLevel && player instanceof ServerPlayer serverPlayer) {
                return listener.allowBreak(serverLevel, serverPlayer, pos, state);
            }
            return true;
        });
    }

    @Override
    public void onPlayerDeath(PlayerDeathCallback listener) {
        ServerLivingEntityEvents.ALLOW_DEATH.register((entity, damageSource, damageAmount) -> {
            if (entity instanceof ServerPlayer serverPlayer) {
                return listener.allowDefaultDeathDrops(serverPlayer, damageSource);
            }
            return true;
        });
    }

    @Override
    public void onServerChat(ChatCallback listener) {
        ServerMessageEvents.ALLOW_CHAT_MESSAGE.register((message, sender, params) ->
                listener.allowChatMessage(sender, message.signedContent())
        );
    }

    @Override
    public void onFormatDisplayName(NameFormatCallback listener) {
        displayNameFormatter = listener;
    }

    @Override
    public void onFormatTabListName(NameFormatCallback listener) {
        tabListNameFormatter = listener;
    }

    @Override
    public void refreshPlayerNames(ServerPlayer player) {
        if (player.server != null) {
            player.server.getPlayerList().broadcastAll(
                    new ClientboundPlayerInfoUpdatePacket(ClientboundPlayerInfoUpdatePacket.Action.UPDATE_DISPLAY_NAME, player)
            );
        }
    }
}
