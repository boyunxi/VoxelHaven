package com.voxelhaven.bridge;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.gameplay.RealmDataStore;
import com.voxelhaven.modules.IVoxelModule;
import com.voxelhaven.modules.ModuleManager;
import com.voxelhaven.server.PanelSyncClient;
import com.voxelhaven.server.ServerModScanner;
import com.voxelhaven.server.ServerPersonalizationService;
import net.minecraft.commands.CommandSource;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class ServerBridgeHttp {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final int MAX_LOGS = 200;

    private final MinecraftServer server;
    private final Deque<Map<String, Object>> logs = new ArrayDeque<>();
    private final double[] tickSamplesMs = new double[20];
    private double tickSampleSumMs = 0;
    private int tickSampleCount = 0;
    private int tickCursor = 0;
    private long lastTickNanos = System.nanoTime();
    private volatile double lastMspt = 12.0;
    private volatile double lastTps = 20.0;
    private HttpServer httpServer;
    private ExecutorService bridgeExecutor;

    public ServerBridgeHttp(MinecraftServer server) {
        this.server = server;
    }

    private static String resolveBridgeHost() {
        String env = System.getenv("VOXELHAVEN_BRIDGE_HOST");
        return (env != null && !env.isBlank()) ? env.trim() : VoxelHavenConfig.get().bridgeHost;
    }

    private static int resolveBridgePort() {
        String env = System.getenv("VOXELHAVEN_BRIDGE_PORT");
        if (env != null && !env.isBlank()) {
            try {
                int p = Integer.parseInt(env.trim());
                if (p >= 1 && p <= 65535) {
                    return p;
                }
                throw new NumberFormatException("port out of range");
            } catch (NumberFormatException ignored) {
                VoxelHavenConstants.LOG.warn("Invalid VOXELHAVEN_BRIDGE_PORT '{}', falling back to config", env);
            }
        }
        return VoxelHavenConfig.get().bridgePort;
    }

    private static String resolveBridgeToken() {
        String env = System.getenv("VOXELHAVEN_BRIDGE_TOKEN");
        return (env != null && !env.isBlank()) ? env.trim() : VoxelHavenConfig.get().bridgeToken;
    }

    public void start() {
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        if (!cfg.bridgeEnabled) {
            return;
        }
        String host = resolveBridgeHost();
        int port = resolveBridgePort();
        try {
            InetSocketAddress addr = new InetSocketAddress(host, port);
            httpServer = HttpServer.create(addr, 0);
            httpServer.createContext("/api/status", ex -> handleAuth(ex, this::handleStatus));
            httpServer.createContext("/api/players", ex -> handleAuth(ex, this::handlePlayers));
            httpServer.createContext("/api/waystones", ex -> handleAuth(ex, this::handleWaystones));
            httpServer.createContext("/api/modules", ex -> handleAuth(ex, this::handleModules));
            httpServer.createContext("/api/modules/toggle", ex -> handleAuth(ex, this::handleModuleToggle));
            httpServer.createContext("/api/command", ex -> handleAuth(ex, this::handleCommand));
            httpServer.createContext("/api/logs", ex -> handleAuth(ex, this::handleLogs));
            httpServer.createContext("/api/server-mods/download/", ex -> handleAuth(ex, this::handleServerModDownload));
            httpServer.createContext("/api/server-mods", ex -> handleAuth(ex, this::handleServerMods));
            httpServer.createContext("/api/personalization", ex -> handleAuth(ex, this::handlePersonalization));
            httpServer.createContext("/api/player/sync-account", ex -> handleAuth(ex, this::handlePlayerAccountSync));
            // Java 21 virtual threads: blocking handlers (mod downloads, command futures) never
            // starve status/telemetry requests and add no thread-pool queue latency.
            bridgeExecutor = Executors.newThreadPerTaskExecutor(
                    Thread.ofVirtual().name("VoxelHaven-Bridge-", 0).factory()
            );
            httpServer.setExecutor(bridgeExecutor);
            httpServer.start();
            appendLog("INFO", "ServerBridge HTTP started on http://" + host + ":" + port + " (" + PlatformServices.PLATFORM.getPlatformName() + ")");
            VoxelHavenConstants.LOG.info("VoxelHaven ServerBridge listening on {}:{}", host, port);
        } catch (IOException | IllegalArgumentException e) {
            if (bridgeExecutor != null) {
                bridgeExecutor.shutdownNow();
                bridgeExecutor = null;
            }
            VoxelHavenConstants.LOG.warn("Could not start VoxelHaven ServerBridge on {}:{}: {}", host, port, e.getMessage(), e);
        }
    }

    public void stop() {
        if (httpServer != null) {
            httpServer.stop(0);
            httpServer = null;
            if (bridgeExecutor != null) {
                bridgeExecutor.shutdownNow();
                bridgeExecutor = null;
            }
            appendLog("INFO", "ServerBridge HTTP stopped");
        }
    }

    public void onServerTick() {
        long now = System.nanoTime();
        double deltaMs = (now - lastTickNanos) / 1_000_000.0;
        lastTickNanos = now;
        if (deltaMs > 0 && deltaMs < 10_000) {
            // Rolling 20-sample average maintained incrementally (O(1) per tick instead of O(20)).
            double evicted = tickSamplesMs[tickCursor];
            if (evicted > 0) {
                tickSampleSumMs -= evicted;
            } else {
                tickSampleCount++;
            }
            tickSamplesMs[tickCursor] = deltaMs;
            tickSampleSumMs += deltaMs;
            tickCursor = (tickCursor + 1) % tickSamplesMs.length;
            if (tickSampleCount > 0) {
                double avgIntervalMs = tickSampleSumMs / tickSampleCount;
                lastTps = Math.min(20.0, Math.round((1000.0 / Math.max(50.0, avgIntervalMs)) * 100.0) / 100.0);
            }
        }
        double rawMspt = server.getAverageTickTimeNanos() / 1_000_000.0;
        lastMspt = Math.round(rawMspt * 100.0) / 100.0;
    }

    public double getLastTps() {
        return lastTps;
    }

    public synchronized void appendLog(String level, String message) {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("ts", Instant.now().toString());
        entry.put("level", level);
        entry.put("message", message);
        logs.addLast(entry);
        while (logs.size() > MAX_LOGS) {
            logs.removeFirst();
        }
    }

    @FunctionalInterface
    private interface Handler {
        void handle(HttpExchange exchange) throws IOException;
    }

    private void handleAuth(HttpExchange exchange, Handler handler) throws IOException {
        String expected = "Bearer " + resolveBridgeToken();
        String auth = exchange.getRequestHeaders().getFirst("Authorization");
        if (auth == null || !auth.equals(expected)) {
            sendJson(exchange, 401, Map.of("error", "Unauthorized"));
            return;
        }
        try {
            handler.handle(exchange);
        } catch (Exception e) {
            sendJson(exchange, 500, Map.of("error", e.getMessage() != null ? e.getMessage() : "Internal error"));
        }
    }

    private void handleStatus(HttpExchange ex) throws IOException {
        Runtime rt = Runtime.getRuntime();
        long usedMb = (rt.totalMemory() - rt.freeMemory()) / (1024 * 1024);
        long maxMb = rt.maxMemory() / (1024 * 1024);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("online", true);
        body.put("brand", VoxelHavenConstants.DISPLAY_NAME);
        body.put("loader", PlatformServices.PLATFORM.getPlatformName());
        body.put("runtimeLabel", PlatformServices.PLATFORM.getRuntimeLabel());
        body.put("hybridMode", PlatformServices.PLATFORM.isHybridMode());
        body.put("hybridEngine", PlatformServices.PLATFORM.getHybridEngine());
        body.put("loadedNeoForgeMods", PlatformServices.PLATFORM.getNativeModIds());
        body.put("loadedFabricMods", PlatformServices.PLATFORM.getFabricModIds());
        body.put("minecraftVersion", server.getServerVersion());
        body.put("modVersion", VoxelHavenConstants.MOD_VERSION);
        body.put("motd", VoxelHavenConfig.get().motd);
        body.put("tps", lastTps);
        body.put("mspt", lastMspt);
        body.put("memoryUsedMb", usedMb);
        body.put("memoryMaxMb", maxMb);
        body.put("playersOnline", server.getPlayerCount());
        body.put("maxPlayers", server.getMaxPlayers());
        body.put("activeModules", ModuleManager.getActiveModuleIds());
        body.put("timestamp", Instant.now().toString());
        sendJson(ex, 200, body);
    }

    private void handlePlayers(HttpExchange ex) throws IOException {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        List<Map<String, Object>> result = new ArrayList<>();
        Map<String, ServerPlayer> onlineMap = new LinkedHashMap<>();
        for (ServerPlayer p : server.getPlayerList().getPlayers()) {
            onlineMap.put(p.getUUID().toString(), p);
        }
        if (store != null) {
            for (RealmDataStore.PlayerRecord rec : store.getAllPlayers()) {
                Map<String, Object> item = new LinkedHashMap<>();
                ServerPlayer sp = onlineMap.remove(rec.uuid);
                item.put("uuid", rec.uuid);
                item.put("name", rec.name);
                item.put("displayName", rec.displayName != null ? rec.displayName : rec.name);
                item.put("title", rec.title);
                item.put("titleColor", rec.titleColor != null ? rec.titleColor : "b");
                item.put("starCoins", rec.starCoins);
                item.put("equippedCapeId", rec.equippedCapeId);
                item.put("equippedTrailId", rec.equippedTrailId);
                item.put("online", sp != null);
                item.put("ping", sp != null ? sp.connection.latency() : 0);
                item.put("x", sp != null ? sp.getBlockX() : rec.homeX);
                item.put("y", sp != null ? sp.getBlockY() : rec.homeY);
                item.put("z", sp != null ? sp.getBlockZ() : rec.homeZ);
                item.put("dimension", sp != null ? sp.level().dimension().location().toString() : "minecraft:overworld");
                result.add(item);
            }
        }
        sendJson(ex, 200, Map.of("players", result));
    }

    private void handleWaystones(HttpExchange ex) throws IOException {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        sendJson(ex, 200, Map.of("waystones", store != null ? store.getAllWaystones() : List.of()));
    }

    private void handleModules(HttpExchange ex) throws IOException {
        List<Map<String, Object>> list = new ArrayList<>();
        for (IVoxelModule mod : ModuleManager.getAllModules()) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", mod.id());
            item.put("name", mod.displayName());
            item.put("description", mod.description());
            item.put("enabled", ModuleManager.isEnabled(mod.id()));
            list.add(item);
        }
        sendJson(ex, 200, Map.of("modules", list));
    }

    private void handleModuleToggle(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            sendJson(ex, 405, Map.of("error", "Method not allowed"));
            return;
        }
        String raw = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        JsonObject obj;
        try {
            JsonElement parsed = GSON.fromJson(raw, JsonElement.class);
            obj = (parsed != null && parsed.isJsonObject()) ? parsed.getAsJsonObject() : null;
        } catch (JsonParseException e) {
            obj = null;
        }
        if (obj == null || !obj.has("moduleId") || !obj.get("moduleId").isJsonPrimitive()
                || !obj.getAsJsonPrimitive("moduleId").isString()
                || !obj.has("enabled") || !obj.get("enabled").isJsonPrimitive()
                || !obj.getAsJsonPrimitive("enabled").isBoolean()) {
            sendJson(ex, 400, Map.of("error", "Expected JSON object with string moduleId and boolean enabled"));
            return;
        }
        String moduleId = obj.get("moduleId").getAsString().trim();
        if (moduleId.isEmpty()) {
            sendJson(ex, 400, Map.of("error", "moduleId must not be blank"));
            return;
        }
        boolean enabled = obj.get("enabled").getAsBoolean();
        boolean ok = ModuleManager.setModuleEnabled(moduleId, enabled);
        if (!ok) {
            sendJson(ex, 404, Map.of("error", "Unknown module: " + moduleId));
            return;
        }
        server.execute(() -> VoxelHavenCommon.broadcastSyncToAll(server));
        appendLog("INFO", "Module " + moduleId + " -> " + (enabled ? "enabled" : "disabled"));
        sendJson(ex, 200, Map.of("moduleId", moduleId, "enabled", enabled));
    }

    private void handleCommand(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            sendJson(ex, 405, Map.of("error", "Method not allowed"));
            return;
        }
        String raw = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        JsonObject obj;
        try {
            JsonElement parsed = GSON.fromJson(raw, JsonElement.class);
            obj = (parsed != null && parsed.isJsonObject()) ? parsed.getAsJsonObject() : null;
        } catch (JsonParseException e) {
            obj = null;
        }
        if (obj == null || !obj.has("command") || !obj.get("command").isJsonPrimitive()
                || !obj.getAsJsonPrimitive("command").isString()) {
            sendJson(ex, 400, Map.of("error", "Expected JSON object with string command"));
            return;
        }
        String cmd = obj.get("command").getAsString().trim();
        if (cmd.startsWith("/")) {
            cmd = cmd.substring(1).trim();
        }
        if (cmd.isEmpty()) {
            sendJson(ex, 400, Map.of("error", "command must not be blank"));
            return;
        }
        String finalCmd = cmd;
        CompletableFuture<List<String>> future = new CompletableFuture<>();
        server.execute(() -> {
            List<String> lines = new ArrayList<>();
            CommandSource capture = new CommandSource() {
                @Override
                public void sendSystemMessage(Component component) {
                    lines.add(component.getString());
                }

                @Override
                public boolean acceptsSuccess() {
                    return true;
                }

                @Override
                public boolean acceptsFailure() {
                    return true;
                }

                @Override
                public boolean shouldInformAdmins() {
                    return false;
                }
            };
            CommandSourceStack stack = server.createCommandSourceStack().withSource(capture);
            try {
                server.getCommands().performPrefixedCommand(stack, finalCmd);
            } catch (Exception e) {
                lines.add("Error: " + e.getMessage());
            }
            future.complete(lines);
        });
        try {
            List<String> output = future.get(5, TimeUnit.SECONDS);
            appendLog("CMD", "/" + finalCmd + (output.isEmpty() ? "" : " -> " + String.join(" | ", output)));
            sendJson(ex, 200, Map.of("command", finalCmd, "output", output));
        } catch (Exception e) {
            sendJson(ex, 504, Map.of("error", "Command execution timed out"));
        }
    }

    private void handleLogs(HttpExchange ex) throws IOException {
        List<Map<String, Object>> snapshot;
        synchronized (this) {
            snapshot = new ArrayList<>(logs);
        }
        sendJson(ex, 200, Map.of("logs", snapshot));
    }

    private void handleServerMods(HttpExchange ex) throws IOException {
        List<Map<String, Object>> mods = ServerModScanner.scanServerMods();
        List<Map<String, Object>> skipped = ServerModScanner.scanSkippedServerOnlyMods();
        sendJson(ex, 200, Map.of("mods", mods, "skippedServerOnlyMods", skipped));
    }

    private void handleServerModDownload(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getPath();
        String prefix = "/api/server-mods/download/";
        if (!path.startsWith(prefix)) {
            sendJson(ex, 404, Map.of("error", "Not found"));
            return;
        }
        String fileName = URLDecoder.decode(path.substring(prefix.length()), StandardCharsets.UTF_8);
        var opt = ServerModScanner.resolveSafeModFile(fileName);
        if (opt.isEmpty()) {
            sendJson(ex, 404, Map.of("error", "Mod file not found or forbidden"));
            return;
        }
        Path jar = opt.get();
        // Stream the JAR instead of slurping tens of megabytes into the server heap per request.
        long size = Files.size(jar);
        ex.getResponseHeaders().set("Content-Type", "application/java-archive");
        ex.getResponseHeaders().set("Content-Disposition", "attachment; filename=\"" + jar.getFileName() + "\"");
        ex.sendResponseHeaders(200, size);
        try (InputStream in = Files.newInputStream(jar); OutputStream os = ex.getResponseBody()) {
            in.transferTo(os);
        }
    }

    private void handlePersonalization(HttpExchange ex) throws IOException {
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        if ("GET".equalsIgnoreCase(ex.getRequestMethod())) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("welcomeTitle", cfg.welcomeTitle);
            body.put("welcomeSubtitle", cfg.welcomeSubtitle);
            body.put("tabHeader", cfg.tabHeader);
            body.put("tabFooter", cfg.tabFooter);
            body.put("chatFormatEnabled", cfg.chatFormatEnabled);
            body.put("dailyCheckinBaseCoins", cfg.dailyCheckinBaseCoins);
            body.put("nickChangeCostCoins", cfg.nickChangeCostCoins);
            body.put("excludedClientMods", cfg.excludedClientMods != null ? cfg.excludedClientMods : List.of());
            sendJson(ex, 200, body);
            return;
        }
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            sendJson(ex, 405, Map.of("error", "Method not allowed"));
            return;
        }
        String raw = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        JsonObject obj;
        try {
            JsonElement parsed = GSON.fromJson(raw, JsonElement.class);
            obj = (parsed != null && parsed.isJsonObject()) ? parsed.getAsJsonObject() : null;
        } catch (JsonParseException e) {
            obj = null;
        }
        if (obj == null) {
            sendJson(ex, 400, Map.of("error", "Expected JSON object"));
            return;
        }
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
            cfg.dailyCheckinBaseCoins = Math.max(0, Math.min(10000, obj.get("dailyCheckinBaseCoins").getAsInt()));
        }
        if (obj.has("nickChangeCostCoins") && obj.get("nickChangeCostCoins").isJsonPrimitive()) {
            cfg.nickChangeCostCoins = Math.max(0, Math.min(10000, obj.get("nickChangeCostCoins").getAsInt()));
        }
        if (obj.has("excludedClientMods") && obj.get("excludedClientMods").isJsonArray()) {
            List<String> excluded = new ArrayList<>();
            for (JsonElement el : obj.getAsJsonArray("excludedClientMods")) {
                if (el.isJsonPrimitive()) excluded.add(el.getAsString().trim());
            }
            cfg.excludedClientMods = excluded;
        }
        cfg.save();
        server.execute(() -> {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store != null) {
                for (ServerPlayer sp : server.getPlayerList().getPlayers()) {
                    RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(sp);
                    ServerPersonalizationService.sendTabListPacket(server, sp, rec);
                }
            }
        });
        appendLog("INFO", "Server personalization updated via Web Panel");
        sendJson(ex, 200, Map.of("ok", true));
    }

    private void handlePlayerAccountSync(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            sendJson(ex, 405, Map.of("error", "Method not allowed"));
            return;
        }
        String raw = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        JsonObject obj;
        try {
            JsonElement parsed = GSON.fromJson(raw, JsonElement.class);
            obj = (parsed != null && parsed.isJsonObject()) ? parsed.getAsJsonObject() : null;
        } catch (JsonParseException e) {
            obj = null;
        }
        if (obj == null || !obj.has("uuid") || !obj.get("uuid").isJsonPrimitive()) {
            sendJson(ex, 400, Map.of("error", "Missing uuid"));
            return;
        }
        String uuid = obj.get("uuid").getAsString().trim();
        String fallbackName = obj.has("username") && obj.get("username").isJsonPrimitive()
                ? obj.get("username").getAsString()
                : uuid;
        JsonObject finalObj = obj;
        server.execute(() -> {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store == null) return;
            // Never overwrite local player state while unacknowledged outbox ops exist.
            if (store.hasPendingOpsFor(uuid)) {
                PanelSyncClient.flushOutboxAsync(server);
                return;
            }
            RealmDataStore.PlayerRecord rec = store.getOrCreateByUuid(uuid, fallbackName);
            long incomingVersion = finalObj.has("version") && finalObj.get("version").isJsonPrimitive()
                    ? finalObj.get("version").getAsLong()
                    : 0L;
            if (incomingVersion > 0 && incomingVersion < rec.syncedVersion) {
                return;
            }
            if (finalObj.has("displayName") && finalObj.get("displayName").isJsonPrimitive()) {
                rec.displayName = finalObj.get("displayName").getAsString();
            }
            if (finalObj.has("title") && finalObj.get("title").isJsonPrimitive()) {
                rec.title = finalObj.get("title").getAsString();
            }
            if (finalObj.has("titleColor") && finalObj.get("titleColor").isJsonPrimitive()) {
                rec.titleColor = finalObj.get("titleColor").getAsString();
            }
            if (finalObj.has("equippedTitleId")) {
                rec.equippedTitleId = finalObj.get("equippedTitleId").isJsonNull()
                        ? null
                        : finalObj.get("equippedTitleId").getAsString();
            }
            if (finalObj.has("starCoins") && finalObj.get("starCoins").isJsonPrimitive()) {
                rec.starCoins = Math.max(0, finalObj.get("starCoins").getAsInt());
            }
            if (finalObj.has("ownedCosmetics") && finalObj.get("ownedCosmetics").isJsonArray()) {
                List<String> owned = new ArrayList<>();
                for (JsonElement el : finalObj.getAsJsonArray("ownedCosmetics")) {
                    if (el.isJsonPrimitive()) owned.add(el.getAsString());
                }
                rec.ownedCosmetics = owned;
            }
            if (finalObj.has("equippedCapeId")) {
                rec.equippedCapeId = finalObj.get("equippedCapeId").isJsonNull()
                        ? null
                        : finalObj.get("equippedCapeId").getAsString();
            }
            if (finalObj.has("equippedTrailId")) {
                rec.equippedTrailId = finalObj.get("equippedTrailId").isJsonNull()
                        ? null
                        : finalObj.get("equippedTrailId").getAsString();
            }
            if (incomingVersion > 0) {
                rec.syncedVersion = incomingVersion;
            }
            store.save();
            for (ServerPlayer sp : server.getPlayerList().getPlayers()) {
                if (sp.getUUID().toString().equalsIgnoreCase(uuid)) {
                    ServerPersonalizationService.applyScoreboardTeam(sp, rec);
                    PlatformServices.EVENTS.refreshPlayerNames(sp);
                    ServerPersonalizationService.sendTabListPacket(server, sp, rec);
                    VoxelHavenCommon.syncPlayerProfile(sp);
                    break;
                }
            }
        });
        appendLog("SYNC", "Synced account profile for " + fallbackName + " from Web Panel");
        sendJson(ex, 200, Map.of("ok", true));
    }

    private void sendJson(HttpExchange ex, int status, Object payload) throws IOException {
        byte[] bytes = GSON.toJson(payload).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }
}
