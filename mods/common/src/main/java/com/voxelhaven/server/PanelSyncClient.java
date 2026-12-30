package com.voxelhaven.server;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.gameplay.RealmDataStore;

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
import java.util.concurrent.CompletableFuture;

public final class PanelSyncClient {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(2))
            .build();

    public record AccountSnapshot(
            String displayName,
            String title,
            String titleColor,
            int starCoins,
            List<String> ownedCosmetics,
            String equippedCapeId,
            String equippedTrailId
    ) {
    }

    private PanelSyncClient() {
    }

    private static String resolvePanelUrl() {
        String env = System.getenv("VOXELHAVEN_PANEL_URL");
        String raw = (env != null && !env.isBlank()) ? env.trim() : VoxelHavenConfig.get().panelUrl;
        return raw == null ? "" : raw.trim().replaceAll("/+$", "");
    }

    private static String resolveBridgeToken() {
        String env = System.getenv("VOXELHAVEN_BRIDGE_TOKEN");
        return (env != null && !env.isBlank()) ? env.trim() : VoxelHavenConfig.get().bridgeToken;
    }

    public static CompletableFuture<Optional<AccountSnapshot>> fetchAccountAsync(String uuid) {
        String base = resolvePanelUrl();
        String token = resolveBridgeToken();
        if (base.isEmpty() || token == null || token.isBlank()) {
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
                    try {
                        JsonObject obj = GSON.fromJson(resp.body(), JsonObject.class);
                        if (obj == null) return Optional.<AccountSnapshot>empty();
                        String displayName = optStr(obj, "displayName");
                        String title = optStr(obj, "title");
                        String titleColor = optStr(obj, "titleColor");
                        int starCoins = obj.has("starCoins") ? obj.get("starCoins").getAsInt() : 0;
                        List<String> owned = new ArrayList<>();
                        if (obj.has("ownedCosmetics") && obj.get("ownedCosmetics").isJsonArray()) {
                            JsonArray arr = obj.getAsJsonArray("ownedCosmetics");
                            for (JsonElement el : arr) {
                                if (el.isJsonPrimitive()) owned.add(el.getAsString());
                            }
                        }
                        String cape = optStr(obj, "equippedCapeId");
                        String trail = optStr(obj, "equippedTrailId");
                        return Optional.of(new AccountSnapshot(displayName, title, titleColor, starCoins, owned, cape, trail));
                    } catch (Exception e) {
                        return Optional.<AccountSnapshot>empty();
                    }
                })
                .exceptionally(err -> {
                    VoxelHavenConstants.LOG.debug("Panel fetchAccount skipped ({}): {}", uuid, err.getMessage());
                    return Optional.empty();
                });
    }

    public static void pushAccountSyncAsync(RealmDataStore.PlayerRecord rec) {
        String base = resolvePanelUrl();
        String token = resolveBridgeToken();
        if (base.isEmpty() || token == null || token.isBlank() || rec == null || rec.uuid == null) {
            return;
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("displayName", rec.displayName);
        body.put("title", rec.title);
        body.put("titleColor", rec.titleColor != null ? rec.titleColor : "b");
        body.put("starCoins", rec.starCoins);
        body.put("ownedCosmetics", rec.ownedCosmetics != null ? rec.ownedCosmetics : List.of());
        body.put("equippedCapeId", rec.equippedCapeId);
        body.put("equippedTrailId", rec.equippedTrailId);

        String url = base + "/api/internal/account/" + rec.uuid + "/sync";
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(3))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(GSON.toJson(body), StandardCharsets.UTF_8))
                .build();
        HTTP.sendAsync(req, HttpResponse.BodyHandlers.discarding())
                .exceptionally(err -> {
                    VoxelHavenConstants.LOG.debug("Panel sync push skipped ({}): {}", rec.uuid, err.getMessage());
                    return null;
                });
    }

    private static String optStr(JsonObject obj, String key) {
        if (!obj.has(key) || obj.get(key).isJsonNull()) {
            return null;
        }
        return obj.get(key).getAsString();
    }
}
