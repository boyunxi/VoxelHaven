package com.voxelhaven.client;

import com.voxelhaven.config.ThemePreset;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.modules.ModuleManager;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Holder;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.biome.Biome;

import java.util.ArrayList;
import java.util.List;

public final class VoxelHudOverlay {
    private VoxelHudOverlay() {
    }

    public static void render(GuiGraphics g, DeltaTracker deltaTracker) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.player == null || mc.level == null || mc.options.hideGui) {
            return;
        }
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        if (!cfg.hudEnabled) {
            return;
        }
        ThemePreset theme = cfg.getThemePreset();
        Font font = mc.font;

        // Corner info panel
        List<String> lines = new ArrayList<>();
        String nick = ClientProfileState.getDisplayName();
        String nameLabel = (nick != null && !nick.isBlank()) ? nick : mc.player.getGameProfile().getName();
        lines.add("§6✦ " + nameLabel + " §7[" + ClientProfileState.getTitle() + "] §e" + ClientProfileState.getStarCoins() + " 星币");
        if (cfg.showCoords) {
            BlockPos pos = mc.player.blockPosition();
            lines.add("§fXYZ: §b" + pos.getX() + " " + pos.getY() + " " + pos.getZ());
        }
        if (cfg.showBiome) {
            Holder<Biome> biomeHolder = mc.level.getBiome(mc.player.blockPosition());
            String biomeName = biomeHolder.unwrapKey()
                    .map(k -> k.location().getPath().replace('_', ' '))
                    .orElse("unknown");
            long day = mc.level.getDayTime() / 24000L + 1;
            long ticksOfDay = mc.level.getDayTime() % 24000L;
            String phase = (ticksOfDay < 12500L || ticksOfDay > 23500L) ? "☀" : "☾";
            lines.add("§a" + phase + " D" + day + " §7" + biomeName);
        }
        if (cfg.showFps) {
            lines.add("§7FPS: §f" + mc.getFps() + " §7| 主题: §e" + theme.displayName);
        }

        int maxW = 110;
        for (String line : lines) {
            maxW = Math.max(maxW, font.width(line) + 16);
        }
        int panelH = lines.size() * 11 + 12;
        int panelX = "TOP_RIGHT".equals(cfg.hudPosition) ? mc.getWindow().getGuiScaledWidth() - maxW - 8 : 8;
        int panelY = 8;

        PixelDrawHelper.drawPixelPanel(g, panelX, panelY, maxW, panelH, theme);
        int ty = panelY + 6;
        for (String line : lines) {
            g.drawString(font, line, panelX + 8, ty, theme.textPrimary, true);
            ty += 11;
        }

        // PixelAmbience: Target entity health bar
        boolean ambienceOn = cfg.isModuleEnabled("pixel_ambience", true)
                && ModuleManager.isEnabled("pixel_ambience")
                && ClientProfileState.isModuleAllowedByServer("pixel_ambience");
        if (ambienceOn && cfg.showTargetHealth && mc.crosshairPickEntity instanceof LivingEntity target) {
            int barW = 152;
            int barX = (mc.getWindow().getGuiScaledWidth() - barW) / 2;
            int barY = 12;
            PixelDrawHelper.drawPixelPanel(g, barX - 6, barY - 4, barW + 12, 30, theme);
            String label = target.getName().getString();
            String hpText = String.format("%.1f / %.1f", target.getHealth(), target.getMaxHealth());
            g.drawString(font, label, barX, barY, theme.textPrimary, true);
            g.drawString(font, hpText, barX + barW - font.width(hpText), barY, theme.coinGold, true);
            float ratio = target.getMaxHealth() > 0 ? target.getHealth() / target.getMaxHealth() : 0f;
            int fill = ratio > 0.5f ? 0xFF53D66F : (ratio > 0.25f ? 0xFFF2B63D : 0xFFE05246);
            PixelDrawHelper.drawPixelBar(g, barX, barY + 12, barW, 8, ratio, fill, theme);
        }

        // PixelAmbience: Low tool durability warning
        if (ambienceOn && cfg.showDurabilityWarning) {
            ItemStack main = mc.player.getMainHandItem();
            if (main.isDamageableItem() && main.getMaxDamage() > 0) {
                int remaining = main.getMaxDamage() - main.getDamageValue();
                float ratio = (float) remaining / main.getMaxDamage();
                if (ratio <= 0.15f) {
                    String warn = "⚠ 工具耐久过低: " + remaining + "/" + main.getMaxDamage();
                    int ww = font.width(warn) + 12;
                    int wx = (mc.getWindow().getGuiScaledWidth() - ww) / 2;
                    int wy = mc.getWindow().getGuiScaledHeight() - 56;
                    PixelDrawHelper.drawBadge(g, font, wx, wy, warn, 0xCC5E1E1A, 0xFFFFD8A8);
                }
            }
        }
    }
}
