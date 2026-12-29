package com.voxelhaven.network;

import com.voxelhaven.VoxelHavenConstants;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;

public record WaystoneTeleportPayload(String waystoneName) implements CustomPacketPayload {
    public static final Type<WaystoneTeleportPayload> TYPE =
            new Type<>(ResourceLocation.fromNamespaceAndPath(VoxelHavenConstants.MOD_ID, "waystone_teleport"));

    public static final StreamCodec<RegistryFriendlyByteBuf, WaystoneTeleportPayload> STREAM_CODEC =
            StreamCodec.of(
                    (buf, p) -> buf.writeUtf(p.waystoneName, 64),
                    buf -> new WaystoneTeleportPayload(buf.readUtf(64))
            );

    @Override
    public Type<? extends CustomPacketPayload> type() {
        return TYPE;
    }
}
