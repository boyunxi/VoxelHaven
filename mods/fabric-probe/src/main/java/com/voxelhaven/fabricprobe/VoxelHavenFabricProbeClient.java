package com.voxelhaven.fabricprobe;

import net.fabricmc.api.ClientModInitializer;

public class VoxelHavenFabricProbeClient implements ClientModInitializer {
    @Override
    public void onInitializeClient() {
        VoxelHavenFabricProbe.LOG.info("VoxelHaven Fabric Probe Client initialized on Fabric entrypoint");
    }
}
