package com.voxelhaven.modules;

import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.gameplay.StarlightPickaxeItem;
import com.voxelhaven.gameplay.VoxelHavenRegistry;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.tags.BlockTags;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;

import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Queue;
import java.util.Set;

public class VeinMinerModule implements IVoxelModule {
    /** Re-entrancy guard; block break events are dispatched on the server main thread only. */
    private boolean mining = false;

    @Override
    public String id() {
        return "vein_miner";
    }

    @Override
    public String displayName() {
        return "连锁采集 / 快速砍树";
    }

    @Override
    public String description() {
        return "潜行挖掘矿石或原木时自动连锁采集相连同种方块（星辉镐额外 +16 上限）";
    }

    @Override
    public boolean onBlockBreak(ServerLevel level, ServerPlayer player, BlockPos origin, BlockState originState) {
        if (mining) {
            return true;
        }
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        if (cfg.veinMinerRequireSneak && !player.isShiftKeyDown()) {
            return true;
        }
        if (player.isCreative()) {
            return true;
        }
        Block targetBlock = originState.getBlock();
        if (!isHarvestableVein(originState)) {
            return true;
        }

        ItemStack tool = player.getMainHandItem();
        int maxBlocks = Math.max(2, cfg.veinMinerMaxBlocks);
        if (tool.getItem() instanceof StarlightPickaxeItem) {
            maxBlocks += 16;
        }

        mining = true;
        try {
            Queue<BlockPos> queue = new ArrayDeque<>();
            Set<BlockPos> visited = new HashSet<>();
            visited.add(origin);
            enqueueNeighbors(queue, visited, origin);

            int broken = 0;
            while (!queue.isEmpty() && broken < maxBlocks - 1) {
                BlockPos current = queue.poll();
                BlockState state = level.getBlockState(current);
                if (!state.is(targetBlock)) {
                    continue;
                }
                if (tool.isDamageableItem() && tool.getMaxDamage() - tool.getDamageValue() <= 1) {
                    break;
                }
                if (player.gameMode.destroyBlock(current)) {
                    broken++;
                    enqueueNeighbors(queue, visited, current);
                }
            }
            if (broken > 0) {
                player.displayClientMessage(
                        Component.literal("§b[连锁采集] §a共开采 §e" + (broken + 1) + " §a个方块"),
                        true
                );
            }
        } finally {
            mining = false;
        }
        return true;
    }

    private static boolean isHarvestableVein(BlockState state) {
        if (state.is(BlockTags.LOGS) || state.is(VoxelHavenRegistry.STAR_CRYSTAL_ORE.get())) {
            return true;
        }
        String path = BuiltInRegistries.BLOCK.getKey(state.getBlock()).getPath();
        return path.endsWith("_ore") || path.equals("ancient_debris");
    }

    private static void enqueueNeighbors(Queue<BlockPos> queue, Set<BlockPos> visited, BlockPos center) {
        for (int dx = -1; dx <= 1; dx++) {
            for (int dy = -1; dy <= 1; dy++) {
                for (int dz = -1; dz <= 1; dz++) {
                    if (dx == 0 && dy == 0 && dz == 0) continue;
                    BlockPos next = center.offset(dx, dy, dz);
                    if (visited.add(next)) {
                        queue.add(next);
                    }
                }
            }
        }
    }
}
