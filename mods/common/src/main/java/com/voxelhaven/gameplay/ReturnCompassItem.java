package com.voxelhaven.gameplay;

import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.config.VoxelHavenConfig;
import net.minecraft.core.BlockPos;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerLevel;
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

public class ReturnCompassItem extends Item {
    public ReturnCompassItem(Properties properties) {
        super(properties);
    }

    @Override
    public InteractionResultHolder<ItemStack> use(Level level, Player player, InteractionHand hand) {
        ItemStack stack = player.getItemInHand(hand);
        if (!level.isClientSide && player instanceof ServerPlayer serverPlayer) {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store == null) {
                return InteractionResultHolder.fail(stack);
            }
            RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(serverPlayer);
            ServerLevel targetLevel = serverPlayer.server.overworld();
            BlockPos targetPos = targetLevel.getSharedSpawnPos();
            if (rec.hasHome && rec.homeDim != null) {
                for (ServerLevel candidate : serverPlayer.server.getAllLevels()) {
                    if (candidate.dimension().location().toString().equals(rec.homeDim)) {
                        targetLevel = candidate;
                        targetPos = new BlockPos(rec.homeX, rec.homeY, rec.homeZ);
                        break;
                    }
                }
            }
            serverPlayer.teleportTo(
                    targetLevel,
                    targetPos.getX() + 0.5,
                    targetPos.getY() + 0.1,
                    targetPos.getZ() + 0.5,
                    serverPlayer.getYRot(),
                    serverPlayer.getXRot()
            );
            targetLevel.playSound(null, targetPos, SoundEvents.ENDERMAN_TELEPORT, SoundSource.PLAYERS, 0.9f, 1.15f);
            targetLevel.sendParticles(
                    ParticleTypes.PORTAL,
                    targetPos.getX() + 0.5, targetPos.getY() + 1.0, targetPos.getZ() + 0.5,
                    28, 0.4, 0.7, 0.4, 0.12
            );
            int cooldownTicks = Math.max(20, VoxelHavenConfig.get().returnCompassCooldownSec * 20);
            serverPlayer.getCooldowns().addCooldown(this, cooldownTicks);
            serverPlayer.displayClientMessage(
                    Component.literal("§b[回城罗盘] §a已返回" + (rec.hasHome ? "家园坐标" : "世界出生点") + " §7(" + targetPos.toShortString() + ")"),
                    true
            );
        }
        return InteractionResultHolder.sidedSuccess(stack, level.isClientSide);
    }

    @Override
    public void appendHoverText(ItemStack stack, TooltipContext context, List<Component> tooltip, TooltipFlag flag) {
        tooltip.add(Component.literal("§7右键快速返回 §e/vh sethome §7家园或出生点"));
        tooltip.add(Component.literal("§8冷却: " + VoxelHavenConfig.get().returnCompassCooldownSec + " 秒"));
    }
}
