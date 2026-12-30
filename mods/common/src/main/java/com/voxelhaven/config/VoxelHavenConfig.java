package com.voxelhaven.config;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.PlatformServices;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.SecureRandom;
import java.util.LinkedHashMap;
import java.util.Map;

public class VoxelHavenConfig {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
    private static volatile VoxelHavenConfig instance;

    // Client visual & UI customization
    public String theme = ThemePreset.CLASSIC_OAK.id;
    public boolean hudEnabled = true;
    public String hudPosition = "TOP_LEFT";
    public boolean showCoords = true;
    public boolean showBiome = true;
    public boolean showFps = true;
    public boolean showTargetHealth = true;
    public boolean showDurabilityWarning = true;
    public boolean customTitleScreen = true;
    public String defaultServerName = "VoxelHaven 体素秘境";
    public String defaultServerAddress = "127.0.0.1:25565";

    // Server gameplay & bridge settings
    public boolean bridgeEnabled = true;
    public String bridgeHost = "127.0.0.1";
    public int bridgePort = 25580;
    public String bridgeToken = generateToken();
    public String panelUrl = "http://127.0.0.1:3800";
    public String motd = "欢迎来到 VoxelHaven 体素秘境 · 复古像素原版增强服";
    public int startingCoins = 100;
    public int returnCompassCooldownSec = 15;
    public int waystoneTeleportCostCoins = 5;

    // Server personalization (hot-editable via Web Panel)
    public String welcomeTitle = "§6✦ 体素秘境 VoxelHaven";
    public String welcomeSubtitle = "§7欢迎回来，§e{name} §7· 当前星币 §6{coins}";
    public String tabHeader = "§6✦ §lVoxelHaven · 体素秘境 §6✦\n§7玩家: §e{name} §7| 星币: §6{coins}";
    public String tabFooter = "§7在线: §a{online}/{max} §7| TPS: §b{tps} §7| 输入 §e/vh shop §7打开商城";
    public boolean chatFormatEnabled = true;
    public int dailyCheckinBaseCoins = 30;
    public int nickChangeCostCoins = 0;
    public java.util.List<String> excludedClientMods = new java.util.ArrayList<>();

    // Modular feature toggles & parameters
    public Map<String, Boolean> enabledModules = defaultModules();
    public int veinMinerMaxBlocks = 32;
    public boolean veinMinerRequireSneak = true;
    public boolean deathGraveEnabled = true;
    public boolean quickToolsAllowPocketWorkbench = true;
    public boolean quickToolsAllowEnderChest = true;
    /** Monotonic revision bumped on every module toggle so caches can refresh on direct config edits. */
    private transient volatile int moduleRevision = 0;

    public static VoxelHavenConfig get() {
        VoxelHavenConfig local = instance;
        if (local == null) {
            synchronized (VoxelHavenConfig.class) {
                local = instance;
                if (local == null) {
                    local = load();
                    instance = local;
                }
            }
        }
        return local;
    }

    public ThemePreset getThemePreset() {
        return ThemePreset.fromId(theme);
    }

    public boolean isModuleEnabled(String moduleId, boolean fallback) {
        return enabledModules.getOrDefault(moduleId, fallback);
    }

    public int getModuleRevision() {
        return moduleRevision;
    }

    public void setModuleEnabled(String moduleId, boolean enabled) {
        enabledModules.put(moduleId, enabled);
        moduleRevision++;
    }

    public static Path configPath() {
        return PlatformServices.PLATFORM.getConfigDir().resolve(VoxelHavenConstants.MOD_ID + ".json");
    }

    public static synchronized VoxelHavenConfig load() {
        Path path = configPath();
        VoxelHavenConfig cfg;
        if (Files.exists(path)) {
            try {
                String json = Files.readString(path, StandardCharsets.UTF_8);
                cfg = GSON.fromJson(json, VoxelHavenConfig.class);
                if (cfg == null) {
                    cfg = new VoxelHavenConfig();
                }
            } catch (Exception e) {
                VoxelHavenConstants.LOG.warn("Failed to read {}, recreating defaults: {}", path, e.getMessage());
                cfg = new VoxelHavenConfig();
            }
        } else {
            cfg = new VoxelHavenConfig();
        }

        if (cfg.enabledModules == null) {
            cfg.enabledModules = defaultModules();
        } else {
            defaultModules().forEach(cfg.enabledModules::putIfAbsent);
        }
        if (cfg.bridgeToken == null || cfg.bridgeToken.isBlank()) {
            cfg.bridgeToken = generateToken();
        }
        if (cfg.theme == null || cfg.theme.isBlank()) {
            cfg.theme = ThemePreset.CLASSIC_OAK.id;
        }
        if (cfg.hudPosition == null || (!cfg.hudPosition.equals("TOP_LEFT") && !cfg.hudPosition.equals("TOP_RIGHT"))) {
            cfg.hudPosition = "TOP_LEFT";
        }
        if (cfg.panelUrl == null || cfg.panelUrl.isBlank()) {
            cfg.panelUrl = "http://127.0.0.1:3800";
        }
        if (cfg.excludedClientMods == null) {
            cfg.excludedClientMods = new java.util.ArrayList<>();
        }
        if (cfg.welcomeTitle == null || cfg.welcomeTitle.isBlank()) {
            cfg.welcomeTitle = "§6✦ 体素秘境 VoxelHaven";
        }
        if (cfg.welcomeSubtitle == null) {
            cfg.welcomeSubtitle = "§7欢迎回来，§e{name} §7· 当前星币 §6{coins}";
        }
        if (cfg.tabHeader == null) {
            cfg.tabHeader = "§6✦ §lVoxelHaven · 体素秘境 §6✦\n§7玩家: §e{name} §7| 星币: §6{coins}";
        }
        if (cfg.tabFooter == null) {
            cfg.tabFooter = "§7在线: §a{online}/{max} §7| TPS: §b{tps} §7| 输入 §e/vh shop §7打开商城";
        }
        cfg.save();
        instance = cfg;
        return cfg;
    }

    public synchronized void save() {
        Path path = configPath();
        try {
            Files.createDirectories(path.getParent());
            Path tmp = path.resolveSibling(path.getFileName() + ".tmp");
            Files.writeString(tmp, GSON.toJson(this), StandardCharsets.UTF_8);
            try {
                Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            VoxelHavenConstants.LOG.error("Failed to save {}: {}", path, e.getMessage());
        }
    }

    private static Map<String, Boolean> defaultModules() {
        Map<String, Boolean> map = new LinkedHashMap<>();
        map.put("vein_miner", true);
        map.put("death_grave", true);
        map.put("quick_tools", true);
        map.put("pixel_ambience", true);
        map.put("example_template", false);
        return map;
    }

    private static String generateToken() {
        byte[] bytes = new byte[18];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder("vh_");
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }
}
