package com.voxelhaven.network;

import com.voxelhaven.VoxelHavenConstants;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;

public record CosmeticActionPayload(String action, String targetId) implements CustomPacketPayload {
    public static final Type<CosmeticActionPayload> TYPE =
            new Type<>(ResourceLocation.fromNamespaceAndPath(VoxelHavenConstants.MOD_ID, "cosmetic_action"));

    public static final StreamCodec<RegistryFriendlyByteBuf, CosmeticActionPayload> STREAM_CODEC =
            StreamCodec.of(
                    (buf, payload) -> {
                        buf.writeUtf(payload.action, 32);
                        buf.writeUtf(payload.targetId != null ? payload.targetId : "", 64);
                    },
                    buf -> new CosmeticActionPayload(buf.readUtf(32), buf.readUtf(64))
            );

    @Override
    public Type<? extends CustomPacketPayload> type() {
        return TYPE;
    }
}
