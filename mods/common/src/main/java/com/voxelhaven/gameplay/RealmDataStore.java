package com.voxelhaven.gameplay;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.network.SyncProfilePayload;
import net.minecraft.core.BlockPos;
import net.minecraft.core.HolderLookup;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtIo;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.storage.LevelResource;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class RealmDataStore {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    /** Single-threaded writer so disk I/O never blocks the server tick thread or serializes with handlers. */
    private static final ExecutorService IO_WRITER = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "VoxelHaven-RealmDataStore-IO");
        t.setDaemon(true);
        return t;
    });
    private static final ScheduledExecutorService RETRY_SCHEDULER = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "VoxelHaven-RealmDataStore-Retry");
        t.setDaemon(true);
        return t;
    });

    public static class PlayerRecord {
        public String uuid;
        public String name;
        public String displayName;
        public int starCoins;
        public String title;
        public String titleColor = "b";
        public String equippedTitleId;
        public List<String> ownedCosmetics = new ArrayList<>();
        public String equippedCapeId;
        public String equippedTrailId;
        public long syncedVersion = 0;
        public String lastCheckinDate;
        public int checkinStreak;
        public String homeDim;
        public int homeX;
        public int homeY;
        public int homeZ;
        public boolean hasHome;
        public long lastSeenEpochMs;
    }

    public static class PendingSyncOp {
        public String opId;
        public String playerUuid;
        public String kind; // "delta_coins" | "buy" | "equip" | "title" | "nick"
        public int deltaCoins;
        public int costCoins;
        public String itemId;
        public String itemType;
        public String textValue;
        public String colorValue;
        public long createdAtEpochMs;
    }

    public static class WaystoneRecord {
        public String name;
        public String ownerUuid;
        public String dimension;
        public int x;
        public int y;
        public int z;
        public long createdAtEpochMs;
    }

    public static class GraveRecord {
        public String id;
        public String playerUuid;
        public String dimension;
        public int x;
        public int y;
        public int z;
        public long createdAtEpochMs;
        public List<String> serializedItems = new ArrayList<>();
    }

    public static class RealmState {
        public Map<String, PlayerRecord> players = new LinkedHashMap<>();
        public Map<String, WaystoneRecord> waystones = new LinkedHashMap<>();
        public Map<String, GraveRecord> graves = new LinkedHashMap<>();
        public List<PendingSyncOp> pendingSyncOps = new ArrayList<>();
    }

    private final MinecraftServer server;
    private final Path filePath;
    private RealmState state = new RealmState();
    private boolean dirty = false;
    private boolean flushScheduled = false;

    public RealmDataStore(MinecraftServer server) {
        this.server = server;
        this.filePath = server.getWorldPath(LevelResource.ROOT).resolve("voxelhaven_realm.json");
        load();
    }

    public synchronized void load() {
        if (Files.exists(filePath)) {
            try {
                String json = Files.readString(filePath, StandardCharsets.UTF_8);
                RealmState loaded = GSON.fromJson(json, RealmState.class);
                if (loaded != null) {
                    if (loaded.players == null) loaded.players = new LinkedHashMap<>();
                    if (loaded.waystones == null) loaded.waystones = new LinkedHashMap<>();
                    if (loaded.graves == null) loaded.graves = new LinkedHashMap<>();
                    if (loaded.pendingSyncOps == null) loaded.pendingSyncOps = new ArrayList<>();
                    this.state = loaded;
                }
            } catch (Exception e) {
                VoxelHavenConstants.LOG.warn("Failed to load realm data from {}: {}", filePath, e.getMessage());
                this.state = new RealmState();
            }
        } else {
            this.state = new RealmState();
            save();
        }
    }

    /**
     * Marks the in-memory state dirty and coalesces persistence into a single flush per server tick
     * burst. Serialization happens on the server thread (consistent snapshot without blocking TCP
     * handlers), while the disk write + atomic rename runs on the dedicated I/O thread.
     */
    public void save() {
        boolean shouldSchedule;
        synchronized (this) {
            dirty = true;
            shouldSchedule = !flushScheduled;
            if (shouldSchedule) {
                flushScheduled = true;
            }
        }
        if (shouldSchedule) {
            server.execute(this::flushOnServerThread);
        }
    }

    private void flushOnServerThread() {
        String json;
        synchronized (this) {
            flushScheduled = false;
            if (!dirty) {
                return;
            }
            dirty = false;
            try {
                json = GSON.toJson(state);
            } catch (RuntimeException e) {
                dirty = true;
                VoxelHavenConstants.LOG.error("Failed to serialize realm data: {}", e.getMessage());
                return;
            }
        }
        enqueueDiskWrite(json);
    }

    /**
     * Synchronously serializes and persists the latest state (used on server shutdown). Waits for
     * the writer queue so previously queued snapshots can never overwrite this newer one.
     */
    public void flushSync() {
        String json;
        synchronized (this) {
            flushScheduled = false;
            dirty = false;
            try {
                json = GSON.toJson(state);
            } catch (RuntimeException e) {
                dirty = true;
                VoxelHavenConstants.LOG.error("Failed to serialize realm data on flush: {}", e.getMessage());
                return;
            }
        }
        try {
            IO_WRITER.submit(() -> writeJsonToDisk(json)).get(5, TimeUnit.SECONDS);
        } catch (Exception e) {
            VoxelHavenConstants.LOG.warn("Failed to flush realm data to {}: {}", filePath, e.getMessage());
        }
    }

    private void enqueueDiskWrite(String json) {
        IO_WRITER.execute(() -> writeJsonToDisk(json));
    }

    private void writeJsonToDisk(String json) {
        try {
            Files.createDirectories(filePath.getParent());
            Path tmp = filePath.resolveSibling(filePath.getFileName() + ".tmp");
            Files.writeString(tmp, json, StandardCharsets.UTF_8);
            try {
                Files.move(tmp, filePath, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, filePath, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            VoxelHavenConstants.LOG.error("Failed to save realm data to {}: {}", filePath, e.getMessage());
            boolean retry;
            synchronized (this) {
                dirty = true;
                retry = !flushScheduled;
                if (retry) {
                    flushScheduled = true;
                }
            }
            if (retry) {
                RETRY_SCHEDULER.schedule(() -> {
                    synchronized (this) {
                        flushScheduled = false;
                    }
                    save();
                }, 5, TimeUnit.SECONDS);
            }
        }
    }

    public synchronized PlayerRecord getOrCreatePlayer(ServerPlayer player) {
        String key = player.getUUID().toString();
        PlayerRecord rec = state.players.get(key);
        if (rec == null) {
            rec = new PlayerRecord();
            rec.uuid = key;
            rec.name = player.getGameProfile().getName();
            rec.displayName = rec.name;
            rec.starCoins = VoxelHavenConfig.get().startingCoins;
            rec.title = "初来乍到";
            rec.titleColor = "b";
            rec.ownedCosmetics = new ArrayList<>();
            rec.lastSeenEpochMs = System.currentTimeMillis();
            state.players.put(key, rec);
            save();
        } else {
            rec.name = player.getGameProfile().getName();
            if (rec.displayName == null || rec.displayName.isBlank()) {
                rec.displayName = rec.name;
            }
            if (rec.titleColor == null || rec.titleColor.isBlank()) {
                rec.titleColor = "b";
            }
            if (rec.ownedCosmetics == null) {
                rec.ownedCosmetics = new ArrayList<>();
            }
            rec.lastSeenEpochMs = System.currentTimeMillis();
        }
        return rec;
    }

    public synchronized boolean isDisplayNameTaken(String candidate, UUID excludeUuid) {
        if (candidate == null || candidate.isBlank()) {
            return false;
        }
        String needle = candidate.trim().toLowerCase();
        String exclude = excludeUuid != null ? excludeUuid.toString() : "";
        for (PlayerRecord rec : state.players.values()) {
            if (rec.uuid != null && rec.uuid.equals(exclude)) continue;
            if (rec.name != null && rec.name.toLowerCase().equals(needle)) {
                return true;
            }
            if (rec.displayName != null && !rec.displayName.isBlank()
                    && rec.displayName.toLowerCase().equals(needle)) {
                return true;
            }
        }
        return false;
    }

    public synchronized void enqueueSyncOp(PendingSyncOp op) {
        if (state.pendingSyncOps == null) {
            state.pendingSyncOps = new ArrayList<>();
        }
        state.pendingSyncOps.add(op);
        save();
    }

    public synchronized List<PendingSyncOp> peekPendingOps() {
        if (state.pendingSyncOps == null || state.pendingSyncOps.isEmpty()) {
            return List.of();
        }
        return new ArrayList<>(state.pendingSyncOps);
    }

    public synchronized void removePendingOp(String opId) {
        if (state.pendingSyncOps == null) return;
        if (state.pendingSyncOps.removeIf(op -> opId.equals(op.opId))) {
            save();
        }
    }

    public synchronized boolean hasPendingOpsFor(String playerUuid) {
        if (state.pendingSyncOps == null || playerUuid == null) return false;
        for (PendingSyncOp op : state.pendingSyncOps) {
            if (playerUuid.equalsIgnoreCase(op.playerUuid)) {
                return true;
            }
        }
        return false;
    }

    public synchronized boolean hasAnyPendingOps() {
        return state.pendingSyncOps != null && !state.pendingSyncOps.isEmpty();
    }

    public synchronized PlayerRecord getOrCreateByUuid(String uuid, String fallbackName) {
        PlayerRecord rec = state.players.get(uuid);
        if (rec == null) {
            rec = new PlayerRecord();
            rec.uuid = uuid;
            rec.name = fallbackName != null ? fallbackName : uuid;
            rec.displayName = rec.name;
            rec.starCoins = VoxelHavenConfig.get().startingCoins;
            rec.title = "初来乍到";
            rec.titleColor = "b";
            rec.ownedCosmetics = new ArrayList<>();
            rec.lastSeenEpochMs = System.currentTimeMillis();
            state.players.put(uuid, rec);
        }
        if (rec.ownedCosmetics == null) {
            rec.ownedCosmetics = new ArrayList<>();
        }
        if (rec.titleColor == null || rec.titleColor.isBlank()) {
            rec.titleColor = "b";
        }
        return rec;
    }

    public synchronized Optional<PlayerRecord> findPlayerByUuid(UUID uuid) {
        return Optional.ofNullable(state.players.get(uuid.toString()));
    }

    /** Allocation-free lookup for hot paths (display name formatting, tab list, particle trails). */
    public synchronized PlayerRecord getPlayerByUuid(UUID uuid) {
        return uuid == null ? null : state.players.get(uuid.toString());
    }

    public synchronized Collection<PlayerRecord> getAllPlayers() {
        return Collections.unmodifiableList(new ArrayList<>(state.players.values()));
    }

    public synchronized WaystoneRecord addOrUpdateWaystone(String name, String ownerUuid, String dimension, BlockPos pos) {
        WaystoneRecord rec = new WaystoneRecord();
        rec.name = name;
        rec.ownerUuid = ownerUuid;
        rec.dimension = dimension;
        rec.x = pos.getX();
        rec.y = pos.getY();
        rec.z = pos.getZ();
        rec.createdAtEpochMs = System.currentTimeMillis();
        state.waystones.put(name, rec);
        save();
        return rec;
    }

    public synchronized void removeWaystoneAt(String dimension, BlockPos pos) {
        boolean removed = state.waystones.values().removeIf(w ->
                w.dimension.equals(dimension) && w.x == pos.getX() && w.y == pos.getY() && w.z == pos.getZ());
        if (removed) {
            save();
        }
    }

    public synchronized Optional<WaystoneRecord> getWaystone(String name) {
        return Optional.ofNullable(state.waystones.get(name));
    }

    public synchronized List<WaystoneRecord> getAllWaystones() {
        return new ArrayList<>(state.waystones.values());
    }

    public synchronized List<SyncProfilePayload.WaystoneEntry> toNetworkWaystones() {
        List<SyncProfilePayload.WaystoneEntry> list = new ArrayList<>();
        for (WaystoneRecord w : state.waystones.values()) {
            list.add(new SyncProfilePayload.WaystoneEntry(w.name, w.dimension, w.x, w.y, w.z));
        }
        return list;
    }

    public synchronized GraveRecord saveGrave(ServerPlayer player, List<ItemStack> stacks, HolderLookup.Provider provider) {
        GraveRecord grave = new GraveRecord();
        grave.id = UUID.randomUUID().toString().substring(0, 8);
        grave.playerUuid = player.getUUID().toString();
        grave.dimension = player.level().dimension().location().toString();
        BlockPos pos = player.blockPosition();
        grave.x = pos.getX();
        grave.y = pos.getY();
        grave.z = pos.getZ();
        grave.createdAtEpochMs = System.currentTimeMillis();
        for (ItemStack stack : stacks) {
            if (!stack.isEmpty()) {
                try {
                    CompoundTag tag = (CompoundTag) stack.save(provider);
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    NbtIo.writeCompressed(tag, baos);
                    grave.serializedItems.add(Base64.getEncoder().encodeToString(baos.toByteArray()));
                } catch (Exception e) {
                    VoxelHavenConstants.LOG.warn("Failed to serialize grave item: {}", e.getMessage());
                }
            }
        }
        state.graves.put(grave.playerUuid, grave);
        save();
        return grave;
    }

    public synchronized Optional<GraveRecord> takeGrave(UUID playerUuid) {
        GraveRecord grave = state.graves.remove(playerUuid.toString());
        if (grave != null) {
            save();
        }
        return Optional.ofNullable(grave);
    }

    public synchronized Optional<GraveRecord> peekGrave(UUID playerUuid) {
        return Optional.ofNullable(state.graves.get(playerUuid.toString()));
    }

    public static List<ItemStack> deserializeItems(GraveRecord grave, HolderLookup.Provider provider) {
        List<ItemStack> result = new ArrayList<>();
        for (String encoded : grave.serializedItems) {
            try {
                byte[] bytes = Base64.getDecoder().decode(encoded);
                CompoundTag tag = NbtIo.readCompressed(new ByteArrayInputStream(bytes), net.minecraft.nbt.NbtAccounter.unlimitedHeap());
                ItemStack.parse(provider, tag).ifPresent(result::add);
            } catch (Exception e) {
                VoxelHavenConstants.LOG.warn("Failed to deserialize grave item: {}", e.getMessage());
            }
        }
        return result;
    }
}
