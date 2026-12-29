package com.voxelhaven.network;

import com.voxelhaven.VoxelHavenConstants;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;

import java.util.ArrayList;
import java.util.List;

public record SyncProfilePayload(
        String title,
        int starCoins,
        String serverMotd,
        int waystoneCost,
        List<String> allowedModules,
        List<WaystoneEntry> waystones
) implements CustomPacketPayload {

    public record WaystoneEntry(String name, String dimension, int x, int y, int z) {
    }

    public static final Type<SyncProfilePayload> TYPE =
            new Type<>(ResourceLocation.fromNamespaceAndPath(VoxelHavenConstants.MOD_ID, "sync_profile"));

    public static final StreamCodec<RegistryFriendlyByteBuf, SyncProfilePayload> STREAM_CODEC =
            StreamCodec.of(SyncProfilePayload::encode, SyncProfilePayload::decode);

    private static void encode(RegistryFriendlyByteBuf buf, SyncProfilePayload payload) {
        buf.writeUtf(payload.title, 64);
        buf.writeVarInt(payload.starCoins);
        buf.writeUtf(payload.serverMotd, 256);
        buf.writeVarInt(payload.waystoneCost);
        buf.writeVarInt(payload.allowedModules.size());
        for (String modId : payload.allowedModules) {
            buf.writeUtf(modId, 64);
        }
        buf.writeVarInt(payload.waystones.size());
        for (WaystoneEntry entry : payload.waystones) {
            buf.writeUtf(entry.name, 64);
            buf.writeUtf(entry.dimension, 128);
            buf.writeVarInt(entry.x);
            buf.writeVarInt(entry.y);
            buf.writeVarInt(entry.z);
        }
    }

    private static SyncProfilePayload decode(RegistryFriendlyByteBuf buf) {
        String title = buf.readUtf(64);
        int starCoins = buf.readVarInt();
        String serverMotd = buf.readUtf(256);
        int waystoneCost = buf.readVarInt();
        int modCount = buf.readVarInt();
        List<String> allowedModules = new ArrayList<>(Math.min(modCount, 64));
        for (int i = 0; i < modCount; i++) {
            allowedModules.add(buf.readUtf(64));
        }
        int wsCount = buf.readVarInt();
        List<WaystoneEntry> waystones = new ArrayList<>(Math.min(wsCount, 256));
        for (int i = 0; i < wsCount; i++) {
            waystones.add(new WaystoneEntry(
                    buf.readUtf(64),
                    buf.readUtf(128),
                    buf.readVarInt(),
                    buf.readVarInt(),
                    buf.readVarInt()
            ));
        }
        return new SyncProfilePayload(title, starCoins, serverMotd, waystoneCost, allowedModules, waystones);
    }

    @Override
    public Type<? extends CustomPacketPayload> type() {
        return TYPE;
    }
}
