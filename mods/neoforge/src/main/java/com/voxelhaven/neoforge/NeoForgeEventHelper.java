package com.voxelhaven.neoforge;

import com.mojang.brigadier.CommandDispatcher;
import com.voxelhaven.compat.IEventHelper;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.event.ServerChatEvent;
import net.neoforged.neoforge.event.entity.living.LivingDeathEvent;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;
import net.neoforged.neoforge.event.level.BlockEvent;
import net.neoforged.neoforge.event.server.ServerStartingEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;

import java.util.function.Consumer;

public class NeoForgeEventHelper implements IEventHelper {
    @Override
    public void onServerStarting(Consumer<MinecraftServer> listener) {
        NeoForge.EVENT_BUS.addListener((ServerStartingEvent e) -> listener.accept(e.getServer()));
    }

    @Override
    public void onServerStopping(Consumer<MinecraftServer> listener) {
        NeoForge.EVENT_BUS.addListener((ServerStoppingEvent e) -> listener.accept(e.getServer()));
    }

    @Override
    public void onServerTick(Consumer<MinecraftServer> listener) {
        NeoForge.EVENT_BUS.addListener((ServerTickEvent.Post e) -> listener.accept(e.getServer()));
    }

    @Override
    public void onRegisterCommands(Consumer<CommandDispatcher<CommandSourceStack>> listener) {
        NeoForge.EVENT_BUS.addListener((RegisterCommandsEvent e) -> listener.accept(e.getDispatcher()));
    }

    @Override
    public void onPlayerJoin(Consumer<ServerPlayer> listener) {
        NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerLoggedInEvent e) -> {
            if (e.getEntity() instanceof ServerPlayer serverPlayer) {
                listener.accept(serverPlayer);
            }
        });
    }

    @Override
    public void onPlayerLeave(Consumer<ServerPlayer> listener) {
        NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerLoggedOutEvent e) -> {
            if (e.getEntity() instanceof ServerPlayer serverPlayer) {
                listener.accept(serverPlayer);
            }
        });
    }

    @Override
    public void onBlockBreak(BlockBreakCallback listener) {
        NeoForge.EVENT_BUS.addListener((BlockEvent.BreakEvent e) -> {
            if (e.getLevel() instanceof ServerLevel serverLevel && e.getPlayer() instanceof ServerPlayer serverPlayer) {
                if (!listener.allowBreak(serverLevel, serverPlayer, e.getPos(), e.getState())) {
                    e.setCanceled(true);
                }
            }
        });
    }

    @Override
    public void onPlayerDeath(PlayerDeathCallback listener) {
        NeoForge.EVENT_BUS.addListener((LivingDeathEvent e) -> {
            if (e.getEntity() instanceof ServerPlayer serverPlayer) {
                if (!listener.allowDefaultDeathDrops(serverPlayer, e.getSource())) {
                    e.setCanceled(true);
                }
            }
        });
    }

    @Override
    public void onServerChat(ChatCallback listener) {
        NeoForge.EVENT_BUS.addListener((ServerChatEvent e) -> {
            if (!listener.allowChatMessage(e.getPlayer(), e.getRawText())) {
                e.setCanceled(true);
            }
        });
    }

    @Override
    public void onFormatDisplayName(NameFormatCallback listener) {
        NeoForge.EVENT_BUS.addListener((PlayerEvent.NameFormat e) ->
                e.setDisplayname(listener.format(e.getEntity(), e.getDisplayname()))
        );
    }

    @Override
    public void onFormatTabListName(NameFormatCallback listener) {
        NeoForge.EVENT_BUS.addListener((PlayerEvent.TabListNameFormat e) ->
                e.setDisplayName(listener.format(e.getEntity(), e.getDisplayName()))
        );
    }

    @Override
    public void refreshPlayerNames(ServerPlayer player) {
        player.refreshDisplayName();
        player.refreshTabListName();
        if (player.server != null) {
            player.server.getPlayerList().broadcastAll(
                    new ClientboundPlayerInfoUpdatePacket(ClientboundPlayerInfoUpdatePacket.Action.UPDATE_DISPLAY_NAME, player)
            );
        }
    }
}
