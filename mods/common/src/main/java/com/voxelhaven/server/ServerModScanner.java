package com.voxelhaven.server;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.VoxelHavenConfig;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

public final class ServerModScanner {
    private static final Gson GSON = new Gson();
    private static final int MAX_METADATA_BYTES = 128 * 1024;
    private static final Map<String, CachedEntry> CACHE = new ConcurrentHashMap<>();

    private record CachedEntry(long size, long mtimeMs, Map<String, Object> info) {
    }

    private ServerModScanner() {
    }

    public static List<Map<String, Object>> scanServerMods() {
        Path modsDir = PlatformServices.PLATFORM.getModsDir();
        if (modsDir == null || !Files.isDirectory(modsDir)) {
            return List.of();
        }
        Set<String> excluded = new LinkedHashSet<>(
                VoxelHavenConfig.get().excludedClientMods != null
                        ? VoxelHavenConfig.get().excludedClientMods
                        : List.of()
        );
        List<Map<String, Object>> result = new ArrayList<>();
        try (DirectoryStream<Path> stream = Files.newDirectoryStream(modsDir, "*.jar")) {
            for (Path jar : stream) {
                if (!Files.isRegularFile(jar)) continue;
                String fileName = jar.getFileName().toString();
                if (fileName.endsWith("-sources.jar") || fileName.endsWith("-dev.jar")
                        || fileName.endsWith("-javadoc.jar") || excluded.contains(fileName)) {
                    continue;
                }
                Map<String, Object> info = inspectCached(jar, fileName);
                if (info != null) {
                    result.add(info);
                }
            }
        } catch (IOException e) {
            VoxelHavenConstants.LOG.warn("Failed to scan server mods dir {}: {}", modsDir, e.getMessage());
        }
        result.sort(Comparator.comparing(m -> String.valueOf(m.get("fileName"))));
        return result;
    }

    public static Optional<Path> resolveSafeModFile(String rawFileName) {
        if (rawFileName == null || rawFileName.isBlank()) {
            return Optional.empty();
        }
        if (rawFileName.contains("/") || rawFileName.contains("\\") || rawFileName.contains("..")) {
            return Optional.empty();
        }
        if (!rawFileName.toLowerCase().endsWith(".jar")) {
            return Optional.empty();
        }
        Set<String> excluded = new LinkedHashSet<>(
                VoxelHavenConfig.get().excludedClientMods != null
                        ? VoxelHavenConfig.get().excludedClientMods
                        : List.of()
        );
        if (excluded.contains(rawFileName)) {
            return Optional.empty();
        }
        Path modsDir = PlatformServices.PLATFORM.getModsDir();
        if (modsDir == null || !Files.isDirectory(modsDir)) {
            return Optional.empty();
        }
        Path resolved = modsDir.resolve(rawFileName).normalize();
        if (!resolved.startsWith(modsDir.normalize()) || !Files.isRegularFile(resolved)) {
            return Optional.empty();
        }
        return Optional.of(resolved);
    }

    private static Map<String, Object> inspectCached(Path jar, String fileName) {
        try {
            long size = Files.size(jar);
            long mtime = Files.getLastModifiedTime(jar).toMillis();
            CachedEntry cached = CACHE.get(fileName);
            if (cached != null && cached.size() == size && cached.mtimeMs() == mtime) {
                return cached.info();
            }
            String sha256 = computeSha256(jar);
            String lower = fileName.toLowerCase();
            String modLoader = "unknown";
            String id = "server-" + stripExt(fileName);
            String name = stripExt(fileName);
            String version = "1.0.0";
            String description = "服务端已安装必需模组";

            if (lower.startsWith("connector-") || lower.startsWith("forgified-fabric-api-")
                    || lower.startsWith("connectorextras-")) {
                modLoader = "hybrid-core";
                id = lower.startsWith("connector-") ? "sinytra-connector"
                        : lower.startsWith("forgified-fabric-api-") ? "forgified-fabric-api"
                        : "connector-extras";
            } else {
                try (ZipFile zf = new ZipFile(jar.toFile())) {
                    ZipEntry fabricEntry = zf.getEntry("fabric.mod.json");
                    ZipEntry neoEntry = zf.getEntry("META-INF/neoforge.mods.toml");
                    boolean hasFabric = fabricEntry != null;
                    boolean hasNeo = neoEntry != null;
                    if (hasFabric && hasNeo) {
                        modLoader = "dual";
                    } else if (hasNeo) {
                        modLoader = "neoforge";
                    } else if (hasFabric) {
                        modLoader = "fabric";
                    }
                    if (hasFabric) {
                        String raw = readBounded(zf, fabricEntry);
                        JsonObject obj = GSON.fromJson(raw, JsonObject.class);
                        if (obj != null) {
                            if (obj.has("id") && obj.get("id").isJsonPrimitive()) id = obj.get("id").getAsString();
                            if (obj.has("name") && obj.get("name").isJsonPrimitive()) name = obj.get("name").getAsString();
                            if (obj.has("version") && obj.get("version").isJsonPrimitive()) version = obj.get("version").getAsString();
                            if (obj.has("description") && obj.get("description").isJsonPrimitive()) {
                                description = obj.get("description").getAsString();
                            }
                        }
                    } else if (hasNeo) {
                        String toml = readBounded(zf, neoEntry);
                        String parsedId = parseTomlString(toml, "modId");
                        String parsedName = parseTomlString(toml, "displayName");
                        String parsedVer = parseTomlString(toml, "version");
                        if (parsedId != null) id = parsedId;
                        if (parsedName != null) name = parsedName;
                        if (parsedVer != null) version = parsedVer;
                    }
                } catch (Exception ignored) {
                    // Leave fallback metadata if JAR is non-standard.
                }
            }

            Map<String, Object> info = new LinkedHashMap<>();
            info.put("id", id);
            info.put("name", name);
            info.put("fileName", fileName);
            info.put("version", version);
            info.put("size", size);
            info.put("sha256", sha256);
            info.put("modLoader", modLoader);
            info.put("description", description);
            CACHE.put(fileName, new CachedEntry(size, mtime, info));
            return info;
        } catch (IOException e) {
            return null;
        }
    }

    private static String computeSha256(Path path) throws IOException {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (InputStream is = Files.newInputStream(path)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) >= 0) {
                    md.update(buf, 0, n);
                }
            }
            return HexFormat.of().formatHex(md.digest());
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private static String readBounded(ZipFile zf, ZipEntry entry) throws IOException {
        try (InputStream is = zf.getInputStream(entry)) {
            byte[] buf = is.readNBytes(MAX_METADATA_BYTES);
            return new String(buf, StandardCharsets.UTF_8);
        }
    }

    private static String parseTomlString(String toml, String key) {
        String[] lines = toml.split("\\R");
        for (String line : lines) {
            String t = line.trim();
            if (t.startsWith(key) && t.contains("=")) {
                String[] parts = t.split("=", 2);
                if (parts[0].trim().equals(key)) {
                    String val = parts[1].trim();
                    if ((val.startsWith("\"") && val.endsWith("\""))
                            || (val.startsWith("'") && val.endsWith("'"))) {
                        return val.substring(1, val.length() - 1);
                    }
                }
            }
        }
        return null;
    }

    private static String stripExt(String name) {
        return name.toLowerCase().endsWith(".jar") ? name.substring(0, name.length() - 4) : name;
    }
}
