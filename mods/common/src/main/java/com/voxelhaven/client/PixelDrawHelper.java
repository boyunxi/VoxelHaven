package com.voxelhaven.client;

import com.voxelhaven.config.ThemePreset;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphics;

public final class PixelDrawHelper {
    private PixelDrawHelper() {
    }

    public static void drawPixelPanel(GuiGraphics g, int x, int y, int w, int h, ThemePreset theme) {
        // Outer crisp 1px dark border
        g.fill(x - 1, y - 1, x + w + 1, y + h + 1, 0xFF0E0B08);
        // Main fill
        g.fill(x, y, x + w, y + h, theme.panelBg);
        // Top & left pixel bevel highlight
        g.fill(x, y, x + w, y + 2, theme.bevelLight);
        g.fill(x, y, x + 2, y + h, theme.bevelLight);
        // Bottom & right pixel bevel shadow
        g.fill(x, y + h - 2, x + w, y + h, theme.bevelDark);
        g.fill(x + w - 2, y, x + w, y + h, theme.bevelDark);
        // Inner recessed border
        g.fill(x + 3, y + 3, x + w - 3, y + h - 3, theme.innerBg);
    }

    public static void drawBadge(GuiGraphics g, Font font, int x, int y, String text, int bg, int fg) {
        int tw = font.width(text);
        int w = tw + 10;
        int h = 14;
        g.fill(x - 1, y - 1, x + w + 1, y + h + 1, 0xFF0E0B08);
        g.fill(x, y, x + w, y + h, bg);
        g.fill(x, y, x + w, y + 1, 0x44FFFFFF);
        g.fill(x, y + h - 1, x + w, y + h, 0x55000000);
        g.drawString(font, text, x + 5, y + 3, fg, true);
    }

    public static void drawPixelBar(GuiGraphics g, int x, int y, int w, int h, float ratio, int fillCol, ThemePreset theme) {
        float clamped = Math.max(0f, Math.min(1f, ratio));
        g.fill(x - 1, y - 1, x + w + 1, y + h + 1, 0xFF0E0B08);
        g.fill(x, y, x + w, y + h, theme.bevelDark);
        int filled = Math.round(w * clamped);
        if (filled > 0) {
            g.fill(x, y, x + filled, y + h, fillCol);
            g.fill(x, y, x + filled, y + Math.max(1, h / 3), 0x44FFFFFF);
        }
    }

    public static void drawPixelSky(GuiGraphics g, int w, int h, ThemePreset theme, long tickCount) {
        g.fillGradient(0, 0, w, h, theme.skyTop, theme.skyBottom);
        // Subtle pixelated stars
        for (int i = 0; i < 42; i++) {
            int sx = ((i * 73 + 19) % Math.max(1, w));
            int sy = ((i * 41 + 11) % Math.max(1, (int) (h * 0.65)));
            int twinkle = (int) ((Math.sin((tickCount + i * 7) * 0.08) + 1.0) * 60) + 140;
            int col = (twinkle << 24) | 0xFFF4D8;
            int size = (i % 5 == 0) ? 2 : 1;
            g.fill(sx, sy, sx + size, sy + size, col);
        }
        // Pixel terrain silhouette at bottom
        int horizonY = h - 42;
        for (int x = 0; x < w; x += 16) {
            int step = ((x / 16 * 37) % 3) * 6;
            g.fill(x, horizonY - step, x + 16, h, 0xFF1A241A);
            g.fill(x, horizonY - step, x + 16, horizonY - step + 4, 0xFF3E6B3A);
        }
        // Decorative glowing voxel sun/moon orb
        int orbX = w - 68;
        int orbY = 34;
        g.fill(orbX - 4, orbY - 4, orbX + 20, orbY + 20, (0x33 << 24) | (theme.accent & 0xFFFFFF));
        g.fill(orbX, orbY, orbX + 16, orbY + 16, theme.accent);
        g.fill(orbX + 2, orbY + 2, orbX + 10, orbY + 10, 0x88FFFFFF);
    }
}
