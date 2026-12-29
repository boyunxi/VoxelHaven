package com.voxelhaven.compat;

import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

import java.util.function.BiConsumer;

public interface INetworkHelper {
    interface ClientPayloadContext {
        void execute(Runnable task);
    }

    interface ServerPayloadContext {
        ServerPlayer player();

        void execute(Runnable task);
    }

    <T extends CustomPacketPayload> void registerS2C(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ClientPayloadContext> handler
    );

    <T extends CustomPacketPayload> void registerC2S(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ServerPayloadContext> handler
    );

    void sendToPlayer(ServerPlayer player, CustomPacketPayload payload);

    void sendToAllPlayers(MinecraftServer server, CustomPacketPayload payload);

    void sendToServer(CustomPacketPayload payload);
}
