package com.voxelhaven.client;

import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.ThemePreset;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.network.SyncProfilePayload;
import com.voxelhaven.network.WaystoneTeleportPayload;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

import java.util.List;

public class WaystoneScreen extends Screen {
    public WaystoneScreen() {
        super(Component.literal("传送界碑"));
    }

    @Override
    protected void init() {
        super.init();
        int panelW = 290;
        int panelH = 220;
        int panelX = (this.width - panelW) / 2;
        int panelY = (this.height - panelH) / 2;
        List<SyncProfilePayload.WaystoneEntry> waystones = ClientProfileState.getWaystones();

        int y = panelY + 40;
        int shown = 0;
        for (SyncProfilePayload.WaystoneEntry ws : waystones) {
            if (shown >= 6) break;
            String label = ws.name() + " §7(" + ws.x() + "," + ws.y() + "," + ws.z() + ")";
            this.addRenderableWidget(Button.builder(
                    Component.literal(label),
                    btn -> {
                        PlatformServices.NETWORK.sendToServer(new WaystoneTeleportPayload(ws.name()));
                        this.onClose();
                    }
            ).bounds(panelX + 18, y, panelW - 36, 20).build());
            y += 24;
            shown++;
        }

        this.addRenderableWidget(Button.builder(
                Component.literal("关闭"),
                btn -> this.onClose()
        ).bounds(panelX + 95, panelY + panelH - 28, 100, 20).build());
    }

    @Override
    public void renderBackground(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        super.renderBackground(g, mouseX, mouseY, partialTick);
        ThemePreset theme = VoxelHavenConfig.get().getThemePreset();
        int panelW = 290;
        int panelH = 220;
        int panelX = (this.width - panelW) / 2;
        int panelY = (this.height - panelH) / 2;

        PixelDrawHelper.drawPixelPanel(g, panelX, panelY, panelW, panelH, theme);
        g.drawCenteredString(this.font, "§b◈ 传送界碑网络", this.width / 2, panelY + 10, theme.accent);
        g.drawCenteredString(this.font,
                "费用: §6" + ClientProfileState.getWaystoneCost() + " 星币 §7| 余额: §e" + ClientProfileState.getStarCoins(),
                this.width / 2, panelY + 24, theme.textMuted);

        if (ClientProfileState.getWaystones().isEmpty()) {
            g.drawCenteredString(this.font, "§7尚未激活其他传送界碑", this.width / 2, panelY + 98, theme.textMuted);
        }
    }

    @Override
    public void render(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        super.render(g, mouseX, mouseY, partialTick);
    }
}
