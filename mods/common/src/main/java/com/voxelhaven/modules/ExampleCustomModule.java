package com.voxelhaven.modules;

import com.voxelhaven.VoxelHavenConstants;
import net.minecraft.server.MinecraftServer;

/**
 * Starter template showing how to build your own cross-loader (Fabric + NeoForge) module
 * using VoxelHaven's unified IVoxelModule API. Register it inside ModuleManager.initDefaults().
 */
public class ExampleCustomModule implements IVoxelModule {
    @Override
    public String id() {
        return "example_template";
    }

    @Override
    public String displayName() {
        return "自定义扩展示例模板";
    }

    @Override
    public String description() {
        return "用于演示如何在 30 行内新增同时支持 Fabric 与 NeoForge 的定制功能模块";
    }

    @Override
    public boolean defaultEnabled() {
        return false;
    }

    @Override
    public void onServerStarting(MinecraftServer server) {
        VoxelHavenConstants.LOG.info("ExampleCustomModule hook fired on server start!");
    }
}
