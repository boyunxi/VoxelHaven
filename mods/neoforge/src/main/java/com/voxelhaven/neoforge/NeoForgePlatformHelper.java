package com.voxelhaven.neoforge;

import com.voxelhaven.compat.IPlatformHelper;
import net.neoforged.fml.ModList;
import net.neoforged.fml.loading.FMLEnvironment;
import net.neoforged.fml.loading.FMLLoader;
import net.neoforged.fml.loading.FMLPaths;
import net.neoforged.neoforgespi.language.IModInfo;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public class NeoForgePlatformHelper implements IPlatformHelper {
    @Override
    public String getPlatformName() {
        return "NeoForge";
    }

    @Override
    public boolean isModLoaded(String modId) {
        return ModList.get().isLoaded(modId);
    }

    @Override
    public boolean isDevelopmentEnvironment() {
        return !FMLLoader.isProduction();
    }

    @Override
    public boolean isClientSide() {
        return FMLEnvironment.dist.isClient();
    }

    @Override
    public Path getConfigDir() {
        return FMLPaths.CONFIGDIR.get();
    }

    @Override
    public Path getGameDir() {
        return FMLPaths.GAMEDIR.get();
    }

    @Override
    public Path getModsDir() {
        return FMLPaths.MODSDIR.get();
    }

    @Override
    public Collection<String> getLoadedModIds() {
        return ModList.get().getMods().stream()
                .map(IModInfo::getModId)
                .sorted()
                .toList();
    }

    @Override
    public boolean isHybridMode() {
        return ModList.get().isLoaded("connector");
    }

    @Override
    public String getRuntimeLabel() {
        return isHybridMode() ? "NeoForge + Fabric (Hybrid)" : "NeoForge";
    }

    @Override
    public String getHybridEngine() {
        return isHybridMode() ? "Sinytra Connector" : "";
    }

    @Override
    public Collection<String> getFabricModIds() {
        if (!isHybridMode()) {
            return List.of();
        }
        Set<String> result = new LinkedHashSet<>();
        for (IModInfo info : ModList.get().getMods()) {
            String id = info.getModId();
            if (isHybridPlumbingId(id)) {
                continue;
            }
            try {
                Path fabricJson = info.getOwningFile().getFile().findResource("fabric.mod.json");
                Path neoToml = info.getOwningFile().getFile().findResource("META-INF", "neoforge.mods.toml");
                if (fabricJson != null && Files.exists(fabricJson) && (neoToml == null || !Files.exists(neoToml))) {
                    result.add(id);
                }
            } catch (Throwable ignored) {
                // ignore unexpected mod file layouts
            }
        }
        return result.stream().sorted().toList();
    }

    @Override
    public Collection<String> getNativeModIds() {
        if (!isHybridMode()) {
            return ModList.get().getMods().stream()
                    .map(IModInfo::getModId)
                    .filter(id -> !id.equals("minecraft") && !id.equals("neoforge"))
                    .sorted()
                    .toList();
        }
        Set<String> fabricIds = Set.copyOf(getFabricModIds());
        return ModList.get().getMods().stream()
                .map(IModInfo::getModId)
                .filter(id -> !isHybridPlumbingId(id) && !fabricIds.contains(id))
                .sorted()
                .toList();
    }

    private static boolean isHybridPlumbingId(String id) {
        return id.equals("minecraft")
                || id.equals("java")
                || id.equals("neoforge")
                || id.equals("fabricloader")
                || id.equals("fabric_api")
                || id.equals("fabric-api")
                || id.equals("forgified_fabric_api")
                || id.equals("modmenu")
                || id.equals("mixinextras")
                || id.equals("connector")
                || id.equals("connectorextras")
                || id.startsWith("fabric-")
                || id.startsWith("fabric_")
                || id.startsWith("connectorextras_");
    }
}
