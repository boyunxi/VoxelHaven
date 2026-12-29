package com.voxelhaven.fabricprobe;

import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class VoxelHavenFabricProbe implements ModInitializer {
    public static final String MOD_ID = "voxelhaven_fabric_probe";
    public static final Logger LOG = LoggerFactory.getLogger("VoxelHavenFabricProbe");

    @Override
    public void onInitialize() {
        LOG.info("VoxelHaven Fabric Probe 1.0.0 initialized via Fabric Loader (env={})",
                FabricLoader.getInstance().getEnvironmentType());
        CommandRegistrationCallback.EVENT.register((dispatcher, registryAccess, environment) ->
                dispatcher.register(Commands.literal("vhfabric").executes(ctx -> {
                    ctx.getSource().sendSuccess(
                            () -> Component.literal("§b[VoxelHaven Fabric Probe] §aPure Fabric 1.21.1 mod is running live alongside NeoForge!"),
                            false
                    );
                    return 1;
                }))
        );
    }
}
