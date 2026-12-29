package com.voxelhaven.gameplay;

import com.voxelhaven.VoxelHavenCommon;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;

public class WaystoneBlock extends Block {
    public WaystoneBlock(Properties properties) {
        super(properties);
    }

    @Override
    public void setPlacedBy(Level level, BlockPos pos, BlockState state, LivingEntity placer, ItemStack stack) {
        super.setPlacedBy(level, pos, state, placer, stack);
        if (!level.isClientSide && placer instanceof ServerPlayer player) {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store != null) {
                String defaultName = stack.has(net.minecraft.core.component.DataComponents.CUSTOM_NAME)
                        ? stack.getHoverName().getString()
                        : "界碑-" + pos.getX() + "_" + pos.getZ();
                String dim = level.dimension().location().toString();
                store.addOrUpdateWaystone(defaultName, player.getUUID().toString(), dim, pos);
                player.displayClientMessage(
                        Component.literal("§6[体素秘境] §a已激活传送界碑: §e" + defaultName + " §7(" + pos.toShortString() + ")"),
                        false
                );
                VoxelHavenCommon.broadcastSyncToAll(player.server);
            }
        }
    }

    @Override
    protected InteractionResult useWithoutItem(BlockState state, Level level, BlockPos pos, Player player, BlockHitResult hit) {
        if (!level.isClientSide && player instanceof ServerPlayer serverPlayer) {
            VoxelHavenCommon.syncPlayerProfile(serverPlayer);
            return InteractionResult.SUCCESS;
        }
        if (level.isClientSide) {
            VoxelHavenCommon.openWaystoneScreenHook();
            return InteractionResult.SUCCESS;
        }
        return InteractionResult.CONSUME;
    }

    @Override
    public BlockState playerWillDestroy(Level level, BlockPos pos, BlockState state, Player player) {
        if (!level.isClientSide) {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store != null) {
                store.removeWaystoneAt(level.dimension().location().toString(), pos);
                if (level.getServer() != null) {
                    VoxelHavenCommon.broadcastSyncToAll(level.getServer());
                }
            }
        }
        return super.playerWillDestroy(level, pos, state, player);
    }
}
