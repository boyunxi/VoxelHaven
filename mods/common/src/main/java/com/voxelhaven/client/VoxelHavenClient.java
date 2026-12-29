package com.voxelhaven.client;

import com.mojang.blaze3d.platform.InputConstants;
import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.IClientHelper;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.network.QuickActionPayload;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.Component;
import org.lwjgl.glfw.GLFW;

public final class VoxelHavenClient {
    private static KeyMapping openWorkshopKey;
    private static KeyMapping toggleHudKey;
    private static KeyMapping sortInventoryKey;
    private static KeyMapping pocketWorkbenchKey;
    private static boolean initialized = false;

    private VoxelHavenClient() {
    }

    public static void init() {
        if (initialized) {
            return;
        }
        initialized = true;

        VoxelHavenConfig.get();
        VoxelHavenCommon.setWaystoneScreenOpener(() -> {
            Minecraft mc = Minecraft.getInstance();
            mc.execute(() -> mc.setScreen(new WaystoneScreen()));
        });

        IClientHelper client = PlatformServices.client();

        openWorkshopKey = new KeyMapping("key.voxelhaven.workshop", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_K, "category.voxelhaven");
        toggleHudKey = new KeyMapping("key.voxelhaven.toggle_hud", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_H, "category.voxelhaven");
        sortInventoryKey = new KeyMapping("key.voxelhaven.sort_inventory", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_R, "category.voxelhaven");
        pocketWorkbenchKey = new KeyMapping("key.voxelhaven.pocket_workbench", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_G, "category.voxelhaven");

        client.registerKeyMapping(openWorkshopKey);
        client.registerKeyMapping(toggleHudKey);
        client.registerKeyMapping(sortInventoryKey);
        client.registerKeyMapping(pocketWorkbenchKey);

        client.onScreenOpening(screen -> {
            if (screen instanceof TitleScreen && VoxelHavenConfig.get().customTitleScreen) {
                return new VoxelTitleScreen();
            }
            return screen;
        });

        client.onHudRender(VoxelHudOverlay::render);

        client.onClientTick(mc -> {
            if (mc.player == null) {
                return;
            }
            while (openWorkshopKey.consumeClick()) {
                mc.setScreen(new WorkshopConfigScreen(mc.screen));
            }
            while (toggleHudKey.consumeClick()) {
                VoxelHavenConfig cfg = VoxelHavenConfig.get();
                cfg.hudEnabled = !cfg.hudEnabled;
                cfg.save();
                mc.player.displayClientMessage(
                        Component.literal("§6[VoxelHaven] §7增强 HUD 已" + (cfg.hudEnabled ? "§a开启" : "§c隐藏")),
                        true
                );
            }
            while (sortInventoryKey.consumeClick()) {
                PlatformServices.NETWORK.sendToServer(new QuickActionPayload(QuickActionPayload.Action.SORT_INVENTORY));
            }
            while (pocketWorkbenchKey.consumeClick()) {
                PlatformServices.NETWORK.sendToServer(new QuickActionPayload(QuickActionPayload.Action.OPEN_WORKBENCH));
            }
        });

        VoxelHavenConstants.LOG.info(
                "VoxelHaven Client initialized on {} (theme: {})",
                PlatformServices.PLATFORM.getPlatformName(),
                VoxelHavenConfig.get().getThemePreset().displayName
        );
    }
}
