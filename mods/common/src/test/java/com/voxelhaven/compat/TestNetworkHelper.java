package com.voxelhaven.compat;

import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

import java.util.function.BiConsumer;

/** No-op network stub for plain JVM self-tests. */
public final class TestNetworkHelper implements INetworkHelper {
    @Override
    public <T extends CustomPacketPayload> void registerS2C(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ClientPayloadContext> handler) {
    }

    @Override
    public <T extends CustomPacketPayload> void registerC2S(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ServerPayloadContext> handler) {
    }

    @Override
    public void sendToPlayer(ServerPlayer player, CustomPacketPayload payload) {
    }

    @Override
    public void sendToAllPlayers(MinecraftServer server, CustomPacketPayload payload) {
    }

    @Override
    public void sendToServer(CustomPacketPayload payload) {
    }
}
