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
}
