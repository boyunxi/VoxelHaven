package com.voxelhaven.server;

import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.core.particles.ParticleTypes;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

public final class ServerCosmeticsCatalog {
    public enum Type {
        CAPE,
        TRAIL,
        TITLE
    }

    public record Item(
            String id,
            Type type,
            String name,
            int price,
            String particleKey,
            String titleText,
            String titleColor
    ) {
    }

    private static final Map<String, Item> ITEMS = new LinkedHashMap<>();

    static {
        // Capes (textures served via Yggdrasil RSA-4096 CAPE property)
        register(new Item("starlight_cape", Type.CAPE, "星辉旅人披风", 50, null, null, null));
        register(new Item("amber_forge_cape", Type.CAPE, "琥珀锻炉披风", 120, null, null, null));
        register(new Item("emerald_vale_cape", Type.CAPE, "翡翠秘境披风", 150, null, null, null));
        register(new Item("deepslate_void_cape", Type.CAPE, "深岩虚空披风", 200, null, null, null));
        register(new Item("crimson_phoenix_cape", Type.CAPE, "赤焰凤凰披风", 300, null, null, null));
        register(new Item("royal_voxel_cape", Type.CAPE, "皇家体素披风", 500, null, null, null));

        // Server-side particle trails
        register(new Item("trail_starlight", Type.TRAIL, "星屑拖尾", 80, "starlight", null, null));
        register(new Item("trail_amber", Type.TRAIL, "余烬火星", 120, "amber_spark", null, null));
        register(new Item("trail_emerald", Type.TRAIL, "森灵萤光", 120, "emerald_glow", null, null));
        register(new Item("trail_frost", Type.TRAIL, "霜雪轻舞", 150, "frost_snow", null, null));
        register(new Item("trail_void", Type.TRAIL, "虚空星旋", 180, "void_portal", null, null));

        // Styled titles
        register(new Item("title_star_walker", Type.TITLE, "星辉行者", 60, null, "星辉行者", "b"));
        register(new Item("title_forge_master", Type.TITLE, "熔炉宗师", 100, null, "熔炉宗师", "6"));
        register(new Item("title_emerald_warden", Type.TITLE, "翡翠守望", 120, null, "翡翠守望", "a"));
        register(new Item("title_void_scholar", Type.TITLE, "虚空学者", 180, null, "虚空学者", "d"));
        register(new Item("title_realm_legend", Type.TITLE, "秘境传奇", 300, null, "秘境传奇", "e"));
    }

    private ServerCosmeticsCatalog() {
    }

    private static void register(Item item) {
        ITEMS.put(item.id(), item);
    }

    public static Collection<Item> getAll() {
        return ITEMS.values();
    }

    public static Optional<Item> find(String id) {
        return id == null ? Optional.empty() : Optional.ofNullable(ITEMS.get(id));
    }

    public static ParticleOptions particleForTrail(String trailId) {
        Item item = ITEMS.get(trailId);
        if (item == null || item.type() != Type.TRAIL || item.particleKey() == null) {
            return null;
        }
        return switch (item.particleKey()) {
            case "starlight" -> ParticleTypes.END_ROD;
            case "amber_spark" -> ParticleTypes.FLAME;
            case "emerald_glow" -> ParticleTypes.HAPPY_VILLAGER;
            case "frost_snow" -> ParticleTypes.SNOWFLAKE;
            case "void_portal" -> ParticleTypes.PORTAL;
            default -> null;
        };
    }
}
