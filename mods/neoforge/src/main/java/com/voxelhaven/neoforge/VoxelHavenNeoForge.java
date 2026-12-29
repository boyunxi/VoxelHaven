package com.voxelhaven.neoforge;

import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.VoxelHavenConstants;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.loading.FMLEnvironment;

@Mod(VoxelHavenConstants.MOD_ID)
public class VoxelHavenNeoForge {
    public VoxelHavenNeoForge(IEventBus modEventBus) {
        NeoForgeRegistryHelper.bind(modEventBus);
        modEventBus.addListener(NeoForgeNetworkHelper::onRegisterPayloadHandlers);
        VoxelHavenCommon.init();
        if (FMLEnvironment.dist.isClient()) {
            NeoForgeClientHelper.bindModBus(modEventBus);
            VoxelHavenNeoForgeClient.init();
        }
    }
}
