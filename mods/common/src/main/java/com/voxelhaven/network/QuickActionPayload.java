package com.voxelhaven.network;

import com.voxelhaven.VoxelHavenConstants;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;

public record QuickActionPayload(Action action) implements CustomPacketPayload {
    public enum Action {
        SORT_INVENTORY,
        OPEN_WORKBENCH,
        OPEN_ENDERCHEST
    }

    public static final Type<QuickActionPayload> TYPE =
            new Type<>(ResourceLocation.fromNamespaceAndPath(VoxelHavenConstants.MOD_ID, "quick_action"));

    public static final StreamCodec<RegistryFriendlyByteBuf, QuickActionPayload> STREAM_CODEC =
            StreamCodec.of(
                    (buf, p) -> buf.writeVarInt(p.action.ordinal()),
                    buf -> {
                        int idx = buf.readVarInt();
                        Action[] values = Action.values();
                        return new QuickActionPayload(values[Math.max(0, Math.min(idx, values.length - 1))]);
                    }
            );

    @Override
    public Type<? extends CustomPacketPayload> type() {
        return TYPE;
    }
}
