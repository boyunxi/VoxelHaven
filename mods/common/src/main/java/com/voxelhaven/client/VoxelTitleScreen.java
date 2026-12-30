package com.voxelhaven.client;

import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.ThemePreset;
import com.voxelhaven.config.VoxelHavenConfig;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.gui.screens.options.OptionsScreen;
import net.minecraft.client.gui.screens.worldselection.SelectWorldScreen;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;

public class VoxelTitleScreen extends Screen {
    private long ticks = 0;

    public VoxelTitleScreen() {
        super(Component.literal(VoxelHavenConstants.DISPLAY_NAME));
    }

    @Override
    public void tick() {
        ticks++;
    }

    private int cardY() {
        return Math.max(24, (this.height - 178) / 2 - 2);
    }

    private int buttonsBaseY() {
        return cardY() + 64;
    }

    @Override
    protected void init() {
        super.init();
        int centerX = this.width / 2;
        int baseY = buttonsBaseY();
        int fullW = 216;
        int halfW = 104;

        // Primary one-click direct connect to VoxelHaven server
        this.addRenderableWidget(Button.builder(
                Component.literal("§6▶ 一键进入体素秘境"),
                btn -> connectDefaultServer()
        ).bounds(centerX - fullW / 2, baseY, fullW, 22).build());

        // Singleplayer & Multiplayer
        this.addRenderableWidget(Button.builder(
                Component.literal("单人游戏"),
                btn -> this.minecraft.setScreen(new SelectWorldScreen(this))
        ).bounds(centerX - fullW / 2, baseY + 26, halfW, 20).build());

        this.addRenderableWidget(Button.builder(
                Component.literal("多人游戏"),
                btn -> this.minecraft.setScreen(new JoinMultiplayerScreen(this))
        ).bounds(centerX + 4, baseY + 26, halfW, 20).build());

        // Personalization Workshop & Live Theme Switch
        this.addRenderableWidget(Button.builder(
                Component.literal("§b✦ 个性工坊"),
                btn -> this.minecraft.setScreen(new WorkshopConfigScreen(this))
        ).bounds(centerX - fullW / 2, baseY + 50, halfW, 20).build());

        this.addRenderableWidget(Button.builder(
                Component.literal("主题: " + VoxelHavenConfig.get().getThemePreset().displayName),
                btn -> {
                    VoxelHavenConfig cfg = VoxelHavenConfig.get();
                    ThemePreset next = cfg.getThemePreset().next();
                    cfg.theme = next.id;
                    cfg.save();
                    btn.setMessage(Component.literal("主题: " + next.displayName));
                }
        ).bounds(centerX + 4, baseY + 50, halfW, 20).build());

        // Options & Quit
        this.addRenderableWidget(Button.builder(
                Component.literal("游戏选项"),
                btn -> this.minecraft.setScreen(new OptionsScreen(this, this.minecraft.options))
        ).bounds(centerX - fullW / 2, baseY + 74, halfW, 20).build());

        this.addRenderableWidget(Button.builder(
                Component.literal("退出游戏"),
                btn -> this.minecraft.stop()
        ).bounds(centerX + 4, baseY + 74, halfW, 20).build());
    }

    private void connectDefaultServer() {
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        String addr = cfg.defaultServerAddress;
        if (!ServerAddress.isValidAddress(addr)) {
            addr = "127.0.0.1:25565";
        }
        ServerData data = new ServerData(cfg.defaultServerName, addr, ServerData.Type.OTHER);
        ConnectScreen.startConnecting(this, this.minecraft, ServerAddress.parseString(addr), data, false, null);
    }

    @Override
    public void renderBackground(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        ThemePreset theme = VoxelHavenConfig.get().getThemePreset();
        PixelDrawHelper.drawPixelSky(g, this.width, this.height, theme, ticks);

        // Top-left loader & theme badges
        String loaderBadge = PlatformServices.PLATFORM.getRuntimeLabel() + " 1.21.1 · Compat v" + VoxelHavenConstants.COMPAT_VERSION;
        PixelDrawHelper.drawBadge(g, this.font, 10, 8, loaderBadge, theme.panelBg, theme.accent);

        // Title banner card
        int cardW = 280;
        int cardH = 54;
        int cardX = (this.width - cardW) / 2;
        int cardY = cardY();
        PixelDrawHelper.drawPixelPanel(g, cardX, cardY, cardW, cardH, theme);

        // Bold pixel headline
        String title = "VOXELHAVEN";
        g.pose().pushPose();
        g.pose().translate(this.width / 2f, cardY + 10, 0);
        g.pose().scale(1.8f, 1.8f, 1.0f);
        g.drawCenteredString(this.font, title, 0, 0, theme.coinGold);
        g.pose().popPose();

        String subtitle = "体素秘境 · 复古像素原版增强版 v" + VoxelHavenConstants.MOD_VERSION;
        g.drawCenteredString(this.font, subtitle, this.width / 2, cardY + 34, theme.textPrimary);

        // Server info pill below buttons
        int infoY = buttonsBaseY() + 100;
        String serverText = "默认直连: " + VoxelHavenConfig.get().defaultServerName + " (" + VoxelHavenConfig.get().defaultServerAddress + ")";
        int pillW = this.font.width(serverText) + 16;
        PixelDrawHelper.drawBadge(g, this.font, (this.width - pillW) / 2, infoY, serverText, theme.panelBg, theme.textMuted);
    }

    @Override
    public void render(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        super.render(g, mouseX, mouseY, partialTick);

        ThemePreset theme = VoxelHavenConfig.get().getThemePreset();
        // Bottom footer
        g.drawString(this.font, "按 K 打开工坊 · 按 H 切换 HUD", 10, this.height - 12, theme.textMuted, true);
        String rightText = "VoxelHaven Multi-Loader";
        g.drawString(this.font, rightText, this.width - this.font.width(rightText) - 10, this.height - 12, theme.textMuted, true);
    }

    @Override
    public boolean shouldCloseOnEsc() {
        return false;
    }
}
