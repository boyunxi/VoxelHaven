package com.voxelhaven.neoforge;

import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.INetworkHelper;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.neoforged.fml.loading.FMLEnvironment;
import net.neoforged.neoforge.network.PacketDistributor;
import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;
import net.neoforged.neoforge.network.registration.PayloadRegistrar;

import java.util.ArrayList;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.function.Consumer;

public class NeoForgeNetworkHelper implements INetworkHelper {
    private static final List<Consumer<PayloadRegistrar>> REGISTRATIONS = new ArrayList<>();

    public static void onRegisterPayloadHandlers(RegisterPayloadHandlersEvent event) {
        PayloadRegistrar registrar = event.registrar(VoxelHavenConstants.MOD_ID).versioned("1").optional();
        for (Consumer<PayloadRegistrar> action : REGISTRATIONS) {
            action.accept(registrar);
        }
    }

    @Override
    public <T extends CustomPacketPayload> void registerS2C(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ClientPayloadContext> handler
    ) {
        REGISTRATIONS.add(registrar -> registrar.playToClient(type, codec, (payload, ctx) -> {
            ClientPayloadContext compatCtx = ctx::enqueueWork;
            handler.accept(payload, compatCtx);
        }));
    }

    @Override
    public <T extends CustomPacketPayload> void registerC2S(
            CustomPacketPayload.Type<T> type,
            StreamCodec<? super RegistryFriendlyByteBuf, T> codec,
            BiConsumer<T, ServerPayloadContext> handler
    ) {
        REGISTRATIONS.add(registrar -> registrar.playToServer(type, codec, (payload, ctx) -> {
            if (ctx.player() instanceof ServerPlayer serverPlayer) {
                ServerPayloadContext compatCtx = new ServerPayloadContext() {
                    @Override
                    public ServerPlayer player() {
                        return serverPlayer;
                    }

                    @Override
                    public void execute(Runnable task) {
                        ctx.enqueueWork(task);
                    }
                };
                handler.accept(payload, compatCtx);
            }
        }));
    }

    @Override
    public void sendToPlayer(ServerPlayer player, CustomPacketPayload payload) {
        if (player.connection != null && player.connection.hasChannel(payload)) {
            PacketDistributor.sendToPlayer(player, payload);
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
        if (FMLEnvironment.dist.isClient()) {
            ClientSender.send(payload);
        }
    }

    private static final class ClientSender {
        private static void send(CustomPacketPayload payload) {
            var conn = net.minecraft.client.Minecraft.getInstance().getConnection();
            if (conn != null && conn.hasChannel(payload)) {
                PacketDistributor.sendToServer(payload);
            }
        }
    }
}
