package com.voxelhaven.config;

public enum ThemePreset {
    CLASSIC_OAK(
            "经典橡木",
            "CLASSIC_OAK",
            0xE63B2C1F,
            0xFF7D5D3B,
            0xFF21170F,
            0xF02B2118,
            0xFFE8B94C,
            0xFFF7EFE0,
            0xFFBFA888,
            0xFFFFD859,
            0xFF1F160E,
            0xFF3E5C76
    ),
    DEEPSLATE_NIGHT(
            "深板岩夜色",
            "DEEPSLATE_NIGHT",
            0xE6252B36,
            0xFF4D5B70,
            0xFF13171E,
            0xF01C212A,
            0xFF4AD7DF,
            0xFFECF4FF,
            0xFF91A3BA,
            0xFFFFDC66,
            0xFF11151E,
            0xFF22304A
    ),
    AMBER_FORGE(
            "琥珀锻炉",
            "AMBER_FORGE",
            0xE633221A,
            0xFF8C5332,
            0xFF1A100B,
            0xF0261812,
            0xFFFF963E,
            0xFFFFF0E0,
            0xFFC8A084,
            0xFFFFD452,
            0xFF1C100B,
            0xFF5A2A1A
    ),
    EMERALD_VALE(
            "翡翠秘境",
            "EMERALD_VALE",
            0xE61F3128,
            0xFF4A7E64,
            0xFF101C16,
            0xF017251E,
            0xFF53E08E,
            0xFFEAFFF2,
            0xFF92BCA3,
            0xFFFFDC66,
            0xFF0E1B16,
            0xFF244C42
    );

    public final String displayName;
    public final String id;
    public final int panelBg;
    public final int bevelLight;
    public final int bevelDark;
    public final int innerBg;
    public final int accent;
    public final int textPrimary;
    public final int textMuted;
    public final int coinGold;
    public final int skyTop;
    public final int skyBottom;

    ThemePreset(
            String displayName,
            String id,
            int panelBg,
            int bevelLight,
            int bevelDark,
            int innerBg,
            int accent,
            int textPrimary,
            int textMuted,
            int coinGold,
            int skyTop,
            int skyBottom
    ) {
        this.displayName = displayName;
        this.id = id;
        this.panelBg = panelBg;
        this.bevelLight = bevelLight;
        this.bevelDark = bevelDark;
        this.innerBg = innerBg;
        this.accent = accent;
        this.textPrimary = textPrimary;
        this.textMuted = textMuted;
        this.coinGold = coinGold;
        this.skyTop = skyTop;
        this.skyBottom = skyBottom;
    }

    public ThemePreset next() {
        ThemePreset[] all = values();
        return all[(ordinal() + 1) % all.length];
    }

    public static ThemePreset fromId(String id) {
        if (id == null) {
            return CLASSIC_OAK;
        }
        for (ThemePreset preset : values()) {
            if (preset.id.equalsIgnoreCase(id) || preset.name().equalsIgnoreCase(id)) {
                return preset;
            }
        }
        return CLASSIC_OAK;
    }
}
