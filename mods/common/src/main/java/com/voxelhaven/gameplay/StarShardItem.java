package com.voxelhaven.gameplay;

import com.voxelhaven.VoxelHavenCommon;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.sounds.SoundEvents;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResultHolder;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.TooltipFlag;
import net.minecraft.world.level.Level;

import java.util.List;

public class StarShardItem extends Item {
    public static final int COIN_VALUE = 25;

    public StarShardItem(Properties properties) {
        super(properties);
    }

    @Override
    public InteractionResultHolder<ItemStack> use(Level level, Player player, InteractionHand hand) {
        ItemStack stack = player.getItemInHand(hand);
        if (!level.isClientSide && player instanceof ServerPlayer serverPlayer) {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store != null) {
                RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(serverPlayer);
                rec.starCoins += COIN_VALUE;
                store.save();
                if (!serverPlayer.getAbilities().instabuild) {
                    stack.shrink(1);
                }
                level.playSound(null, serverPlayer.blockPosition(), SoundEvents.EXPERIENCE_ORB_PICKUP, SoundSource.PLAYERS, 0.9f, 1.3f);
                serverPlayer.displayClientMessage(
                        Component.literal("§6[星晶] §a获得 §e+" + COIN_VALUE + " 星币 §7(当前余额: " + rec.starCoins + ")"),
                        true
                );
                VoxelHavenCommon.syncPlayerProfile(serverPlayer);
            }
        }
        return InteractionResultHolder.sidedSuccess(stack, level.isClientSide);
    }

    @Override
    public void appendHoverText(ItemStack stack, TooltipContext context, List<Component> tooltip, TooltipFlag flag) {
        tooltip.add(Component.literal("§7右键汲取能量，获得 §6+" + COIN_VALUE + " 星币"));
        tooltip.add(Component.literal("§8用于激活或使用传送界碑"));
    }
}
