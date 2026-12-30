package com.voxelhaven.modules;

import com.voxelhaven.config.VoxelHavenConfig;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.block.state.BlockState;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * Regression tests for ModuleManager's active-module snapshot: direct config writes (as done by
 * workshop/UI code) must refresh the cached snapshot immediately so hot paths never use stale state.
 */
public final class ModuleManagerSelfTest {
    private ModuleManagerSelfTest() {
    }

    public static void main(String[] args) {
        testDirectConfigToggleRefreshesHotPath();
        testModuleManagerToggleRefreshesHotPath();
        System.out.println("ModuleManagerSelfTest: all tests passed");
    }

    private static final class CountingModule implements IVoxelModule {
        private final String id;
        private final AtomicInteger blockBreaks = new AtomicInteger();

        private CountingModule(String id) {
            this.id = id;
        }

        @Override
        public String id() {
            return id;
        }

        @Override
        public String displayName() {
            return "SelfTest " + id;
        }

        @Override
        public String description() {
            return "self-test module";
        }

        @Override
        public boolean defaultEnabled() {
            return false;
        }

        @Override
        public boolean onBlockBreak(ServerLevel level, ServerPlayer player, BlockPos pos, BlockState state) {
            blockBreaks.incrementAndGet();
            return true;
        }
    }

    private static void testDirectConfigToggleRefreshesHotPath() {
        ModuleManager.initDefaults();
        CountingModule fake = new CountingModule("selftest_direct");
        ModuleManager.register(fake);
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        // Mirrors direct cfg.setModuleEnabled() writes from client/config code: no ModuleManager call.
        for (IVoxelModule mod : ModuleManager.getAllModules()) {
            cfg.setModuleEnabled(mod.id(), mod.id().equals(fake.id()));
        }
        assertTrue(ModuleManager.getActiveModuleIds().contains(fake.id()),
                "direct config enable must refresh active snapshot");
        assertTrue(ModuleManager.onBlockBreak(null, null, null, null), "onBlockBreak should allow");
        assertEquals(1, fake.blockBreaks.get(), "enabled module must receive block break");

        cfg.setModuleEnabled(fake.id(), false);
        assertFalse(ModuleManager.getActiveModuleIds().contains(fake.id()),
                "direct config disable must refresh active snapshot immediately");
        ModuleManager.onBlockBreak(null, null, null, null);
        assertEquals(1, fake.blockBreaks.get(), "disabled module must not receive block break");
    }

    private static void testModuleManagerToggleRefreshesHotPath() {
        ModuleManager.initDefaults();
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        for (IVoxelModule mod : ModuleManager.getAllModules()) {
            cfg.setModuleEnabled(mod.id(), false);
        }
        CountingModule fake = new CountingModule("selftest_manager");
        ModuleManager.register(fake);
        assertFalse(ModuleManager.getActiveModuleIds().contains(fake.id()), "registered module defaults off");
        assertTrue(ModuleManager.setModuleEnabled(fake.id(), true), "known module should toggle");
        assertTrue(ModuleManager.getActiveModuleIds().contains(fake.id()), "manager toggle must refresh snapshot");
        ModuleManager.onBlockBreak(null, null, null, null);
        assertEquals(1, fake.blockBreaks.get(), "toggled-on module must receive block break");
        assertTrue(ModuleManager.setModuleEnabled(fake.id(), false), "known module should toggle off");
        assertFalse(ModuleManager.getActiveModuleIds().contains(fake.id()),
                "manager toggle off must refresh snapshot");
    }

    private static void assertTrue(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }

    private static void assertFalse(boolean condition, String message) {
        if (condition) {
            throw new AssertionError(message);
        }
    }

    private static void assertEquals(Object expected, Object actual, String message) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(message + " (expected=" + expected + ", actual=" + actual + ")");
        }
    }
}
