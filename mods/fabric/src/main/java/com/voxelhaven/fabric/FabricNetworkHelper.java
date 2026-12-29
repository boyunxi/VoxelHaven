package com.voxelhaven.fabric;

import com.voxelhaven.compat.INetworkHelper;
import net.fabricmc.api.EnvType;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

import java.util.function.BiConsumer;

public class FabricNetworkHelper implements INetworkHelper {
    @Override
    public <T extends CustomPacketPayload> void registerS2C(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ClientPayloadContext> handler
    ) {
        PayloadTypeRegistry.playS2C().register(type, codec);
        if (FabricLoader.getInstance().getEnvironmentType() == EnvType.CLIENT) {
            ClientRegistrar.registerS2C(type, handler);
        }
    }

    @Override
    public <T extends CustomPacketPayload> void registerC2S(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ServerPayloadContext> handler
    ) {
        PayloadTypeRegistry.playC2S().register(type, codec);
        ServerPlayNetworking.registerGlobalReceiver(type, (payload, ctx) -> {
            ServerPayloadContext compatCtx = new ServerPayloadContext() {
                @Override
                public ServerPlayer player() {
                    return ctx.player();
                }

                @Override
                public void execute(Runnable task) {
                    ctx.server().execute(task);
                }
            };
            handler.accept(payload, compatCtx);
        });
    }

    @Override
    public void sendToPlayer(ServerPlayer player, CustomPacketPayload payload) {
        if (ServerPlayNetworking.canSend(player, payload.type())) {
            ServerPlayNetworking.send(player, payload);
        }
    }

    @Override
    public void sendToAllPlayers(MinecraftServer server, CustomPacketPayload payload) {
        for (ServerPlayer player : server.getPlayerList().getPlayers()) {
            sendToPlayer(player, payload);
        }
    }

    @Override
    public void sendToServer(CustomPacketPayload payload) {
        if (FabricLoader.getInstance().getEnvironmentType() == EnvType.CLIENT) {
            ClientRegistrar.sendToServer(payload);
        }
    }

    private static final class ClientRegistrar {
        private static <T extends CustomPacketPayload> void registerS2C(
                CustomPacketPayload.Type<T> type,
                BiConsumer<T, ClientPayloadContext> handler
        ) {
            ClientPlayNetworking.registerGlobalReceiver(type, (payload, ctx) -> {
                ClientPayloadContext compatCtx = task -> ctx.client().execute(task);
                handler.accept(payload, compatCtx);
            });
        }

        private static void sendToServer(CustomPacketPayload payload) {
            if (ClientPlayNetworking.canSend(payload.type())) {
                ClientPlayNetworking.send(payload);
            }
        }
    }
}
