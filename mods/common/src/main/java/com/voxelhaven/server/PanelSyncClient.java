package com.voxelhaven.server;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.gameplay.RealmDataStore;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public final class PanelSyncClient {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(2))
            .build();
    // Dedicated daemon thread for the single-flight outbox drain: never blocks the ForkJoin
    // common pool used by HttpClient's async callbacks.
    private static final ExecutorService OUTBOX_EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "VoxelHaven-PanelSync-Outbox");
        t.setDaemon(true);
        return t;
    });
    private static final AtomicBoolean FLUSHING = new AtomicBoolean(false);
    private static final AtomicBoolean PULLING_PERSONALIZATION = new AtomicBoolean(false);
    private static volatile boolean personalizationSynced = false;

    public record AccountSnapshot(
            String displayName,
            String title,
            String titleColor,
            String equippedTitleId,
            int starCoins,
            List<String> ownedCosmetics,
            String equippedCapeId,
            String equippedTrailId,
            long version
    ) {
    }

    public record OpResult(
            int statusCode,
            boolean networkError,
            String errorMessage,
            AccountSnapshot account
    ) {
        public boolean isOk() {
            return !networkError && statusCode >= 200 && statusCode < 300 && account != null;
        }

        public boolean isPermanentRejection() {
            return !networkError && statusCode >= 400 && statusCode < 500;
        }
    }

    private PanelSyncClient() {
    }

    public static boolean isConfigured() {
        return !resolvePanelUrl().isEmpty() && !resolveBridgeToken().isEmpty();
    }

    public static boolean isPersonalizationSynced() {
        return personalizationSynced;
    }

    public static void pullPersonalizationAsync(MinecraftServer server) {
        String base = resolvePanelUrl();
        String token = resolveBridgeToken();
        if (base.isEmpty() || token.isEmpty() || !PULLING_PERSONALIZATION.compareAndSet(false, true)) {
            return;
        }
        String url = base + "/api/internal/personalization";
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(3))
                .header("Authorization", "Bearer " + token)
                .GET()
                .build();
        HTTP.sendAsync(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
                .whenComplete((resp, err) -> {
                    try {
                        if (err != null || resp == null || resp.statusCode() != 200) {
                            if (err != null) {
                                VoxelHavenConstants.LOG.debug("Panel pullPersonalization deferred: {}", err.getMessage());
                            }
                            return;
                        }
                        JsonObject obj = GSON.fromJson(resp.body(), JsonObject.class);
                        if (obj == null) return;
                        Runnable apply = () -> {
                            VoxelHavenConfig cfg = VoxelHavenConfig.get();
                            if (obj.has("welcomeTitle") && obj.get("welcomeTitle").isJsonPrimitive()) {
                                cfg.welcomeTitle = obj.get("welcomeTitle").getAsString();
                            }
                            if (obj.has("welcomeSubtitle") && obj.get("welcomeSubtitle").isJsonPrimitive()) {
                                cfg.welcomeSubtitle = obj.get("welcomeSubtitle").getAsString();
                            }
                            if (obj.has("tabHeader") && obj.get("tabHeader").isJsonPrimitive()) {
                                cfg.tabHeader = obj.get("tabHeader").getAsString();
                            }
                            if (obj.has("tabFooter") && obj.get("tabFooter").isJsonPrimitive()) {
                                cfg.tabFooter = obj.get("tabFooter").getAsString();
                            }
                            if (obj.has("chatFormatEnabled") && obj.get("chatFormatEnabled").isJsonPrimitive()) {
                                cfg.chatFormatEnabled = obj.get("chatFormatEnabled").getAsBoolean();
                            }
                            if (obj.has("dailyCheckinBaseCoins") && obj.get("dailyCheckinBaseCoins").isJsonPrimitive()) {
                                cfg.dailyCheckinBaseCoins = Math.max(0, obj.get("dailyCheckinBaseCoins").getAsInt());
                            }
                            if (obj.has("nickChangeCostCoins") && obj.get("nickChangeCostCoins").isJsonPrimitive()) {
                                cfg.nickChangeCostCoins = Math.max(0, obj.get("nickChangeCostCoins").getAsInt());
                            }
                            if (obj.has("excludedClientMods") && obj.get("excludedClientMods").isJsonArray()) {
                                List<String> excluded = new ArrayList<>();
                                for (JsonElement el : obj.getAsJsonArray("excludedClientMods")) {
                                    if (el.isJsonPrimitive()) {
                                        String v = el.getAsString().trim();
                                        if (!v.isEmpty()) excluded.add(v);
                                    }
                                }
                                cfg.excludedClientMods = excluded;
                            }
                            cfg.save();
                            personalizationSynced = true;
                            if (server != null) {
                                RealmDataStore ds = VoxelHavenCommon.getDataStore();
                                if (ds != null) {
                                    for (ServerPlayer sp : server.getPlayerList().getPlayers()) {
                                        RealmDataStore.PlayerRecord rec = ds.getOrCreatePlayer(sp);
                                        ServerPersonalizationService.sendTabListPacket(server, sp, rec);
                                    }
                                }
                            }
                            VoxelHavenConstants.LOG.info("Pulled authoritative personalization from Web Panel (nickChangeCostCoins={})", cfg.nickChangeCostCoins);
                        };
                        if (server != null) {
                            server.execute(apply);
                        } else {
                            apply.run();
                        }
                    } catch (Exception parseErr) {
                        VoxelHavenConstants.LOG.warn("Failed to parse panel personalization: {}", parseErr.getMessage());
                    } finally {
                        PULLING_PERSONALIZATION.set(false);
                    }
                });
    }

    private static String resolvePanelUrl() {
        String env = System.getenv("VOXELHAVEN_PANEL_URL");
        String raw = (env != null && !env.isBlank()) ? env.trim() : VoxelHavenConfig.get().panelUrl;
        return raw == null ? "" : raw.trim().replaceAll("/+$", "");
    }

    private static String resolveBridgeToken() {
        String env = System.getenv("VOXELHAVEN_BRIDGE_TOKEN");
        String raw = (env != null && !env.isBlank()) ? env.trim() : VoxelHavenConfig.get().bridgeToken;
        return raw == null ? "" : raw.trim();
    }

    public static RealmDataStore.PendingSyncOp newOp(String playerUuid, String kind) {
        RealmDataStore.PendingSyncOp op = new RealmDataStore.PendingSyncOp();
        op.opId = UUID.randomUUID().toString();
        op.playerUuid = playerUuid;
        op.kind = kind;
        op.createdAtEpochMs = System.currentTimeMillis();
        return op;
    }

    public static CompletableFuture<Optional<AccountSnapshot>> fetchAccountAsync(String uuid) {
        String base = resolvePanelUrl();
        String token = resolveBridgeToken();
        if (base.isEmpty() || token.isEmpty()) {
            return CompletableFuture.completedFuture(Optional.empty());
        }
        String url = base + "/api/internal/account/" + uuid;
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(3))
                .header("Authorization", "Bearer " + token)
                .GET()
                .build();
        return HTTP.sendAsync(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
                .thenApply(resp -> {
                    if (resp.statusCode() != 200) {
                        return Optional.<AccountSnapshot>empty();
                    }
                    return Optional.ofNullable(parseSnapshot(resp.body()));
                })
                .exceptionally(err -> {
                    VoxelHavenConstants.LOG.debug("Panel fetchAccount skipped ({}): {}", uuid, err.getMessage());
                    return Optional.empty();
                });
    }

    public static CompletableFuture<OpResult> applyOpAsync(String uuid, RealmDataStore.PendingSyncOp op) {
        String base = resolvePanelUrl();
        String token = resolveBridgeToken();
        if (base.isEmpty() || token.isEmpty()) {
            return CompletableFuture.completedFuture(new OpResult(0, true, "账号中心未配置", null));
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("opId", op.opId);
        body.put("kind", op.kind);
        body.put("deltaCoins", op.deltaCoins);
        if (!"nick".equals(op.kind)) {
            body.put("costCoins", op.costCoins);
        }
        if (op.itemId != null) body.put("itemId", op.itemId);
        if (op.itemType != null) body.put("itemType", op.itemType);
        if (op.textValue != null) body.put("textValue", op.textValue);
        if (op.colorValue != null) body.put("colorValue", op.colorValue);

        String url = base + "/api/internal/account/" + uuid + "/apply-op";
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(4))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(GSON.toJson(body), StandardCharsets.UTF_8))
                .build();
        return HTTP.sendAsync(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
                .thenApply(resp -> {
                    int code = resp.statusCode();
                    if (code >= 200 && code < 300) {
                        return new OpResult(code, false, null, parseSnapshot(resp.body()));
                    }
                    String msg = extractError(resp.body(), "HTTP " + code);
                    return new OpResult(code, false, msg, null);
                })
                .exceptionally(err -> new OpResult(0, true, err.getMessage(), null));
    }

    public static void enqueueAndFlush(MinecraftServer server, RealmDataStore.PendingSyncOp op) {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null || op == null) {
            return;
        }
        store.enqueueSyncOp(op);
        flushOutboxAsync(server);
    }

    /** Single-flight FIFO outbox drain so offline ops retry cleanly without out-of-order overwrites. */
    public static void flushOutboxAsync(MinecraftServer server) {
        if (!isConfigured()) {
            return;
        }
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null || !store.hasAnyPendingOps()) {
            return;
        }
        if (!FLUSHING.compareAndSet(false, true)) {
            return;
        }
        OUTBOX_EXECUTOR.execute(() -> {
            try {
                while (true) {
                    RealmDataStore ds = VoxelHavenCommon.getDataStore();
                    if (ds == null) break;
                    List<RealmDataStore.PendingSyncOp> pending = ds.peekPendingOps();
                    if (pending.isEmpty()) break;
                    RealmDataStore.PendingSyncOp head = pending.get(0);
                    OpResult res = applyOpAsync(head.playerUuid, head).join();
                    if (res.networkError() || res.statusCode() >= 500) {
                        VoxelHavenConstants.LOG.debug("Outbox flush paused at op {} ({}): {}", head.opId, head.kind, res.errorMessage());
                        break;
                    }
                    ds.removePendingOp(head.opId);
                    if (res.isOk()) {
                        AccountSnapshot snap = res.account();
                        if (server != null) {
                            server.execute(() -> {
                                RealmDataStore inner = VoxelHavenCommon.getDataStore();
                                if (inner == null) return;
                                RealmDataStore.PlayerRecord rec = inner.getOrCreateByUuid(head.playerUuid, head.playerUuid);
                                if (snap.version() >= rec.syncedVersion && !inner.hasPendingOpsFor(head.playerUuid)) {
                                    applySnapshotToRecord(rec, snap);
                                    inner.save();
                                    notifyOnlinePlayer(server, head.playerUuid, rec, null);
                                } else {
                                    rec.syncedVersion = Math.max(rec.syncedVersion, snap.version());
                                    inner.save();
                                }
                            });
                        }
                    } else if (res.isPermanentRejection()) {
                        VoxelHavenConstants.LOG.warn("Outbox op {} ({}) rejected by panel ({}): {}", head.opId, head.kind, res.statusCode(), res.errorMessage());
                        if (server != null) {
                            // Reconcile from authoritative panel snapshot once pending queue clears.
                            fetchAccountAsync(head.playerUuid).thenAccept(opt -> opt.ifPresent(snap -> server.execute(() -> {
                                RealmDataStore inner = VoxelHavenCommon.getDataStore();
                                if (inner == null || inner.hasPendingOpsFor(head.playerUuid)) return;
                                RealmDataStore.PlayerRecord rec = inner.getOrCreateByUuid(head.playerUuid, head.playerUuid);
                                if (snap.version() >= rec.syncedVersion) {
                                    applySnapshotToRecord(rec, snap);
                                    inner.save();
                                    notifyOnlinePlayer(server, head.playerUuid, rec, "§c[账号同步] 操作未通过中心校验: " + res.errorMessage());
                                }
                            })));
                        }
                    }
                }
            } finally {
                FLUSHING.set(false);
            }
        });
    }

    public static void applySnapshotToRecord(RealmDataStore.PlayerRecord rec, AccountSnapshot snap) {
        if (snap.displayName() != null && !snap.displayName().isBlank()) {
            rec.displayName = snap.displayName();
        }
        if (snap.title() != null && !snap.title().isBlank()) {
            rec.title = snap.title();
        }
        if (snap.titleColor() != null && !snap.titleColor().isBlank()) {
            rec.titleColor = snap.titleColor();
        }
        rec.equippedTitleId = snap.equippedTitleId();
        rec.starCoins = Math.max(0, snap.starCoins());
        if (snap.ownedCosmetics() != null) {
            rec.ownedCosmetics = new ArrayList<>(snap.ownedCosmetics());
        }
        rec.equippedCapeId = snap.equippedCapeId();
        rec.equippedTrailId = snap.equippedTrailId();
        rec.syncedVersion = Math.max(rec.syncedVersion, snap.version());
    }

    private static void notifyOnlinePlayer(MinecraftServer server, String uuid, RealmDataStore.PlayerRecord rec, String msg) {
        for (ServerPlayer sp : server.getPlayerList().getPlayers()) {
            if (sp.getUUID().toString().equalsIgnoreCase(uuid)) {
                ServerPersonalizationService.applyScoreboardTeam(sp, rec);
                PlatformServices.EVENTS.refreshPlayerNames(sp);
                ServerPersonalizationService.sendTabListPacket(server, sp, rec);
                VoxelHavenCommon.syncPlayerProfile(sp);
                if (msg != null && !msg.isBlank()) {
                    sp.displayClientMessage(Component.literal(msg), false);
                }
                break;
            }
        }
    }

    private static AccountSnapshot parseSnapshot(String rawJson) {
        try {
            JsonObject obj = GSON.fromJson(rawJson, JsonObject.class);
            if (obj == null) return null;
            String displayName = optStr(obj, "displayName");
            String title = optStr(obj, "title");
            String titleColor = optStr(obj, "titleColor");
            String equippedTitleId = optStr(obj, "equippedTitleId");
            int starCoins = obj.has("starCoins") ? obj.get("starCoins").getAsInt() : 0;
            long version = obj.has("version") ? obj.get("version").getAsLong() : 0L;
            List<String> owned = new ArrayList<>();
            if (obj.has("ownedCosmetics") && obj.get("ownedCosmetics").isJsonArray()) {
                JsonArray arr = obj.getAsJsonArray("ownedCosmetics");
                for (JsonElement el : arr) {
                    if (el.isJsonPrimitive()) owned.add(el.getAsString());
                }
            }
            String cape = optStr(obj, "equippedCapeId");
            String trail = optStr(obj, "equippedTrailId");
            return new AccountSnapshot(displayName, title, titleColor, equippedTitleId, starCoins, owned, cape, trail, version);
        } catch (Exception e) {
            return null;
        }
    }

    private static String extractError(String rawJson, String fallback) {
        try {
            JsonObject obj = GSON.fromJson(rawJson, JsonObject.class);
            if (obj != null && obj.has("error") && obj.get("error").isJsonPrimitive()) {
                return obj.get("error").getAsString();
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private static String optStr(JsonObject obj, String key) {
        if (!obj.has(key) || obj.get(key).isJsonNull()) {
            return null;
        }
        return obj.get(key).getAsString();
    }
}
