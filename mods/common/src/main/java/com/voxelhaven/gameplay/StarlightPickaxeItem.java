package com.voxelhaven.gameplay;

import net.minecraft.network.chat.Component;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.PickaxeItem;
import net.minecraft.world.item.Tiers;
import net.minecraft.world.item.TooltipFlag;

import java.util.List;

public class StarlightPickaxeItem extends PickaxeItem {
    public StarlightPickaxeItem(Properties properties) {
        super(Tiers.DIAMOND, properties.attributes(PickaxeItem.createAttributes(Tiers.DIAMOND, 2.0f, -2.6f)));
    }

    @Override
    public void appendHoverText(ItemStack stack, TooltipContext context, List<Component> tooltip, TooltipFlag flag) {
        tooltip.add(Component.literal("§b体素秘境 · 原版增强镐"));
        tooltip.add(Component.literal("§7配合 §e连锁采集模块 §7时额外 +16 连锁上限"));
    }
}
