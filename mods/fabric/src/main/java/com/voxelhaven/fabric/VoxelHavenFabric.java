package com.voxelhaven.fabric;

import com.voxelhaven.VoxelHavenCommon;
import net.fabricmc.api.ModInitializer;

public class VoxelHavenFabric implements ModInitializer {
    @Override
    public void onInitialize() {
        VoxelHavenCommon.init();
    }
}
