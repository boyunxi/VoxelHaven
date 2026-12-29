package com.voxelhaven.modules;

import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.gameplay.RealmDataStore;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.damagesource.DamageSource;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.GameRules;

import java.util.ArrayList;
import java.util.List;

public class DeathGraveModule implements IVoxelModule {
    @Override
    public String id() {
        return "death_grave";
    }

    @Override
    public String displayName() {
        return "死亡墓碑守护";
    }

    @Override
    public String description() {
        return "死亡时自动封存背包物品并记录坐标，输入 /vh grave 一键安全找回";
    }

    @Override
    public boolean onPlayerDeath(ServerPlayer player, DamageSource source) {
        if (!VoxelHavenConfig.get().deathGraveEnabled) {
            return true;
        }
        if (player.level().getGameRules().getBoolean(GameRules.RULE_KEEPINVENTORY)) {
            return true;
        }
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null) {
            return true;
        }
        Inventory inv = player.getInventory();
        List<ItemStack> saved = new ArrayList<>();
        for (int i = 0; i < inv.getContainerSize(); i++) {
            ItemStack stack = inv.getItem(i);
            if (!stack.isEmpty()) {
                saved.add(stack.copy());
            }
        }
        if (saved.isEmpty()) {
            return true;
        }
        RealmDataStore.GraveRecord grave = store.saveGrave(player, saved, player.registryAccess());
        inv.clearContent();
        player.displayClientMessage(
                Component.literal("§6[死亡墓碑] §e已封存 " + saved.size() + " 组物品於 §b("
                        + grave.x + ", " + grave.y + ", " + grave.z + ") §7| 复活后输入 §a/vh grave §7找回"),
                false
        );
        return true;
    }
}
