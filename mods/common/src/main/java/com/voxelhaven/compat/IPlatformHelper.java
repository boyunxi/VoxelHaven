package com.voxelhaven.compat;

import java.nio.file.Path;
import java.util.Collection;

public interface IPlatformHelper {
    String getPlatformName();

    boolean isModLoaded(String modId);

    boolean isDevelopmentEnvironment();

    boolean isClientSide();

    Path getConfigDir();

    Collection<String> getLoadedModIds();

    default boolean isHybridMode() {
        return false;
    }

    default String getRuntimeLabel() {
        return getPlatformName();
    }

    default String getHybridEngine() {
        return isHybridMode() ? "Sinytra Connector" : "";
    }

    default Collection<String> getNativeModIds() {
        return getLoadedModIds();
    }

    default Collection<String> getFabricModIds() {
        return java.util.List.of();
    }
}
