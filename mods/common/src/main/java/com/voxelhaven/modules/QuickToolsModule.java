package com.voxelhaven.modules;

import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.network.QuickActionPayload;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.sounds.SoundEvents;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.SimpleMenuProvider;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.inventory.ChestMenu;
import net.minecraft.world.inventory.ContainerLevelAccess;
import net.minecraft.world.inventory.CraftingMenu;
import net.minecraft.world.item.ItemStack;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

public class QuickToolsModule implements IVoxelModule {
    @Override
    public String id() {
        return "quick_tools";
    }

    @Override
    public String displayName() {
        return "一键整理与随身工具";
    }

    @Override
    public String description() {
        return "按 R 一键整理并合并背包，按 G 随时打开随身工作台或末影箱";
    }

    @Override
    public boolean handleQuickAction(ServerPlayer player, QuickActionPayload.Action action) {
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        switch (action) {
            case SORT_INVENTORY -> {
                sortMainInventory(player.getInventory());
                player.inventoryMenu.broadcastChanges();
                player.level().playSound(null, player.blockPosition(), SoundEvents.UI_BUTTON_CLICK.value(), SoundSource.PLAYERS, 0.5f, 1.4f);
                player.displayClientMessage(Component.literal("§a[快捷工具] §7已整理主背包物品"), true);
                return true;
            }
            case OPEN_WORKBENCH -> {
                if (!cfg.quickToolsAllowPocketWorkbench) {
                    player.displayClientMessage(Component.literal("§c服务端已关闭随身工作台"), true);
                    return true;
                }
                player.openMenu(new SimpleMenuProvider(
                        (id, inv, p) -> new CraftingMenu(id, inv, ContainerLevelAccess.NULL) {
                            @Override
                            public boolean stillValid(net.minecraft.world.entity.player.Player user) {
                                return true;
                            }
                        },
                        Component.literal("随身工作台")
                ));
                return true;
            }
            case OPEN_ENDERCHEST -> {
                if (!cfg.quickToolsAllowEnderChest) {
                    player.displayClientMessage(Component.literal("§c服务端已关闭随身末影箱"), true);
                    return true;
                }
                player.openMenu(new SimpleMenuProvider(
                        (id, inv, p) -> ChestMenu.threeRows(id, inv, p.getEnderChestInventory()),
                        Component.literal("随身末影箱")
                ));
                return true;
            }
        }
        return false;
    }

    private static void sortMainInventory(Inventory inv) {
        // Merge and sort slots 9..35 (main inventory, leaving hotbar untouched)
        List<ItemStack> merged = new ArrayList<>();
        for (int i = 9; i < 36; i++) {
            ItemStack cur = inv.getItem(i);
            if (cur.isEmpty()) continue;
            ItemStack remaining = cur.copy();
            for (ItemStack existing : merged) {
                if (ItemStack.isSameItemSameComponents(existing, remaining) && existing.getCount() < existing.getMaxStackSize()) {
                    int canAdd = Math.min(remaining.getCount(), existing.getMaxStackSize() - existing.getCount());
                    existing.grow(canAdd);
                    remaining.shrink(canAdd);
                    if (remaining.isEmpty()) break;
                }
            }
            if (!remaining.isEmpty()) {
                merged.add(remaining);
            }
        }
        merged.sort(Comparator.comparing((ItemStack s) -> BuiltInRegistries.ITEM.getKey(s.getItem()).toString())
                .thenComparingInt(s -> -s.getCount()));

        for (int i = 9; i < 36; i++) {
            int idx = i - 9;
            inv.setItem(i, idx < merged.size() ? merged.get(idx) : ItemStack.EMPTY);
        }
    }
}
