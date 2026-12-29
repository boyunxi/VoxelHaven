package com.voxelhaven.compat;

import com.voxelhaven.VoxelHavenConstants;

import java.util.ServiceLoader;

public final class PlatformServices {
    public static final IPlatformHelper PLATFORM = load(IPlatformHelper.class);
    public static final IRegistryHelper REGISTRY = load(IRegistryHelper.class);
    public static final INetworkHelper NETWORK = load(INetworkHelper.class);
    public static final IEventHelper EVENTS = load(IEventHelper.class);

    private static volatile IClientHelper clientHelper;

    private PlatformServices() {
    }

    public static IClientHelper client() {
        IClientHelper cached = clientHelper;
        if (cached == null) {
            synchronized (PlatformServices.class) {
                cached = clientHelper;
                if (cached == null) {
                    cached = load(IClientHelper.class);
                    clientHelper = cached;
                }
            }
        }
        return cached;
    }

    private static <T> T load(Class<T> clazz) {
        T service = ServiceLoader.load(clazz, PlatformServices.class.getClassLoader())
                .findFirst()
                .orElseThrow(() -> new IllegalStateException(
                        "Missing VoxelHaven compat service implementation for " + clazz.getName()
                ));
        VoxelHavenConstants.LOG.debug("Loaded {} -> {}", clazz.getSimpleName(), service.getClass().getName());
        return service;
    }
}
