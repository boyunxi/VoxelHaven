package com.voxelhaven.fabric;

import com.voxelhaven.client.VoxelHavenClient;
import net.fabricmc.api.ClientModInitializer;

public class VoxelHavenFabricClient implements ClientModInitializer {
    @Override
    public void onInitializeClient() {
        VoxelHavenClient.init();
    }
}
