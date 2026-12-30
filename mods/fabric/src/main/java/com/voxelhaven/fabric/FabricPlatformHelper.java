package com.voxelhaven.fabric;

import com.voxelhaven.compat.IPlatformHelper;
import net.fabricmc.api.EnvType;
import net.fabricmc.loader.api.FabricLoader;

import java.nio.file.Path;
import java.util.Collection;

public class FabricPlatformHelper implements IPlatformHelper {
    @Override
    public String getPlatformName() {
        return "Fabric";
    }

    @Override
    public boolean isModLoaded(String modId) {
        return FabricLoader.getInstance().isModLoaded(modId);
    }

    @Override
    public boolean isDevelopmentEnvironment() {
        return FabricLoader.getInstance().isDevelopmentEnvironment();
    }

    @Override
    public boolean isClientSide() {
        return FabricLoader.getInstance().getEnvironmentType() == EnvType.CLIENT;
    }

    @Override
    public Path getConfigDir() {
        return FabricLoader.getInstance().getConfigDir();
    }

    @Override
    public Path getGameDir() {
        return FabricLoader.getInstance().getGameDir();
    }

    @Override
    public Collection<String> getLoadedModIds() {
        return FabricLoader.getInstance().getAllMods().stream()
                .map(mod -> mod.getMetadata().getId())
                .sorted()
                .toList();
    }

    @Override
    public Collection<String> getNativeModIds() {
        return java.util.List.of();
    }

    @Override
    public Collection<String> getFabricModIds() {
        return FabricLoader.getInstance().getAllMods().stream()
                .map(mod -> mod.getMetadata().getId())
                .filter(id -> !isFabricBuiltinOrApi(id))
                .sorted()
                .toList();
    }

    private static boolean isFabricBuiltinOrApi(String id) {
        return id.equals("minecraft")
                || id.equals("java")
                || id.equals("fabricloader")
                || id.equals("mixinextras")
                || id.equals("fabric-api")
                || id.startsWith("fabric-");
    }
}
