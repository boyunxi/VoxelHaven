package com.voxelhaven.compat;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collection;
import java.util.List;

/** Minimal ServiceLoader stub so config/module logic can run in plain JVM self-tests. */
public final class TestPlatformHelper implements IPlatformHelper {
    private final Path configDir;

    public TestPlatformHelper() {
        try {
            this.configDir = Files.createTempDirectory("voxelhaven-test-config-");
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public String getPlatformName() {
        return "Test";
    }

    @Override
    public boolean isModLoaded(String modId) {
        return "voxelhaven".equals(modId);
    }

    @Override
    public boolean isDevelopmentEnvironment() {
        return true;
    }

    @Override
    public boolean isClientSide() {
        return false;
    }

    @Override
    public Path getConfigDir() {
        return configDir;
    }

    @Override
    public Collection<String> getLoadedModIds() {
        return List.of("voxelhaven");
    }
}
