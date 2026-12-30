package com.voxelhaven.gameplay;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.BoolArgumentType;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.modules.IVoxelModule;
import com.voxelhaven.modules.ModuleManager;
import com.voxelhaven.server.PanelSyncClient;
import com.voxelhaven.server.ServerCosmeticsCatalog;
import com.voxelhaven.server.ServerPersonalizationService;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.arguments.EntityArgument;
import net.minecraft.core.BlockPos;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.sounds.SoundEvents;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.item.ItemStack;

import java.util.List;
import java.util.Optional;

public final class RealmCommands {
    private RealmCommands() {
    }

    public static void register(CommandDispatcher<CommandSourceStack> dispatcher) {
        dispatcher.register(Commands.literal("vh")
                .then(Commands.literal("info").executes(ctx -> {
                    CommandSourceStack src = ctx.getSource();
                    VoxelHavenConfig cfg = VoxelHavenConfig.get();
                    StringBuilder msg = new StringBuilder(
                            "§6=== VoxelHaven 体素秘境 v" + VoxelHavenConstants.MOD_VERSION + " ===\n"
                                    + "§7加载器: §b" + PlatformServices.PLATFORM.getRuntimeLabel()
                                    + " §7| 兼容层: §ev" + VoxelHavenConstants.COMPAT_VERSION + "\n"
                                    + "§7启用模块: §a" + String.join(", ", ModuleManager.getActiveModuleIds()) + "\n"
                                    + "§7传送界碑费用: §e" + cfg.waystoneTeleportCostCoins + " 星币"
                    );
                    if (PlatformServices.PLATFORM.isHybridMode()) {
                        var nfMods = PlatformServices.PLATFORM.getNativeModIds();
                        var fbMods = PlatformServices.PLATFORM.getFabricModIds();
                        msg.append("\n§7双核引擎: §d").append(PlatformServices.PLATFORM.getHybridEngine())
                                .append(" §7| NeoForge 模组: §e").append(nfMods.size())
                                .append(" §7| Fabric 模组: §b").append(fbMods.size())
                                .append(" §7(§f").append(fbMods.isEmpty() ? "无" : String.join(", ", fbMods)).append("§7)");
                    }
                    String finalMsg = msg.toString();
                    src.sendSuccess(() -> Component.literal(finalMsg), false);
                    return 1;
                }))
                .then(Commands.literal("spawn").executes(ctx -> {
                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                    ServerLevel overworld = player.server.overworld();
                    BlockPos pos = overworld.getSharedSpawnPos();
                    teleport(player, overworld, pos);
                    ctx.getSource().sendSuccess(() -> Component.literal("§a已传送回世界出生点！"), false);
                    return 1;
                }))
                .then(Commands.literal("sethome").executes(ctx -> {
                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                    RealmDataStore store = VoxelHavenCommon.getDataStore();
                    if (store == null) return 0;
                    RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
                    BlockPos pos = player.blockPosition();
                    rec.homeDim = player.level().dimension().location().toString();
                    rec.homeX = pos.getX();
                    rec.homeY = pos.getY();
                    rec.homeZ = pos.getZ();
                    rec.hasHome = true;
                    store.save();
                    ctx.getSource().sendSuccess(() -> Component.literal("§a家园已设置: §e" + pos.toShortString()), false);
                    return 1;
                }))
                .then(Commands.literal("home").executes(ctx -> {
                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                    RealmDataStore store = VoxelHavenCommon.getDataStore();
                    if (store == null) return 0;
                    RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
                    if (!rec.hasHome) {
                        ctx.getSource().sendFailure(Component.literal("你还没有设置家园，请先执行 /vh sethome"));
                        return 0;
                    }
                    ServerLevel level = findLevel(player, rec.homeDim);
                    teleport(player, level, new BlockPos(rec.homeX, rec.homeY, rec.homeZ));
                    ctx.getSource().sendSuccess(() -> Component.literal("§a欢迎回到你的家园！"), false);
                    return 1;
                }))
                .then(Commands.literal("balance").executes(ctx -> {
                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                    RealmDataStore store = VoxelHavenCommon.getDataStore();
                    if (store == null) return 0;
                    RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
                    ctx.getSource().sendSuccess(() -> Component.literal("§6[星币] §e" + rec.starCoins + " §7| 称号: §b" + rec.title), false);
                    return 1;
                }))
                .then(Commands.literal("pay")
                        .then(Commands.argument("target", EntityArgument.player())
                                .then(Commands.argument("amount", IntegerArgumentType.integer(1))
                                        .executes(ctx -> {
                                            ServerPlayer from = ctx.getSource().getPlayerOrException();
                                            ServerPlayer to = EntityArgument.getPlayer(ctx, "target");
                                            int amount = IntegerArgumentType.getInteger(ctx, "amount");
                                            if (from.getUUID().equals(to.getUUID())) {
                                                ctx.getSource().sendFailure(Component.literal("不能给自己转账。"));
                                                return 0;
                                            }
                                            RealmDataStore store = VoxelHavenCommon.getDataStore();
                                            if (store == null) return 0;
                                            RealmDataStore.PlayerRecord fromRec = store.getOrCreatePlayer(from);
                                            RealmDataStore.PlayerRecord toRec = store.getOrCreatePlayer(to);
                                            if (fromRec.starCoins < amount) {
                                                ctx.getSource().sendFailure(Component.literal("星币余额不足！当前: " + fromRec.starCoins));
                                                return 0;
                                            }
                                            fromRec.starCoins -= amount;
                                            toRec.starCoins += amount;
                                            store.save();
                                            RealmDataStore.PendingSyncOp opFrom = PanelSyncClient.newOp(fromRec.uuid, "delta_coins");
                                            opFrom.deltaCoins = -amount;
                                            PanelSyncClient.enqueueAndFlush(from.server, opFrom);
                                            RealmDataStore.PendingSyncOp opTo = PanelSyncClient.newOp(toRec.uuid, "delta_coins");
                                            opTo.deltaCoins = amount;
                                            PanelSyncClient.enqueueAndFlush(to.server, opTo);
                                            VoxelHavenCommon.syncPlayerProfile(from);
                                            VoxelHavenCommon.syncPlayerProfile(to);
                                            ctx.getSource().sendSuccess(() -> Component.literal("§a已向 §e" + to.getGameProfile().getName() + " §a转账 §6" + amount + " 星币"), false);
                                            to.displayClientMessage(Component.literal("§6[星币] §a收到来自 §e" + from.getGameProfile().getName() + " §a的 §6" + amount + " 星币"), false);
                                            return 1;
                                        }))))
                .then(Commands.literal("title")
                        .then(Commands.argument("text", StringArgumentType.greedyString())
                                .executes(ctx -> {
                                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                                    String raw = StringArgumentType.getString(ctx, "text").trim();
                                    if (raw.isEmpty() || raw.length() > 16) {
                                        ctx.getSource().sendFailure(Component.literal("称号长度需在 1–16 个字符之间。"));
                                        return 0;
                                    }
                                    RealmDataStore store = VoxelHavenCommon.getDataStore();
                                    if (store == null) return 0;
                                    RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
                                    rec.title = raw;
                                    rec.equippedTitleId = null;
                                    store.save();
                                    RealmDataStore.PendingSyncOp op = PanelSyncClient.newOp(rec.uuid, "title");
                                    op.textValue = raw;
                                    op.colorValue = rec.titleColor;
                                    PanelSyncClient.enqueueAndFlush(player.server, op);
                                    ServerPersonalizationService.applyScoreboardTeam(player, rec);
                                    PlatformServices.EVENTS.refreshPlayerNames(player);
                                    VoxelHavenCommon.syncPlayerProfile(player);
                                    ctx.getSource().sendSuccess(() -> Component.literal("§a已更新个性化称号为: §b[" + raw + "]"), false);
                                    return 1;
                                })))
                .then(Commands.literal("nick")
                        .then(Commands.argument("chineseName", StringArgumentType.greedyString())
                                .executes(ctx -> {
                                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                                    String raw = StringArgumentType.getString(ctx, "chineseName").trim();
                                    CommandSourceStack src = ctx.getSource();
                                    ServerPersonalizationService.requestSetPlayerDisplayName(
                                            player,
                                            raw,
                                            msg -> src.sendSystemMessage(Component.literal(msg))
                                    );
                                    return 1;
                                })))
                .then(Commands.literal("checkin").executes(ctx -> {
                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                    String msg = ServerPersonalizationService.performDailyCheckin(player);
                    ctx.getSource().sendSuccess(() -> Component.literal(msg), false);
                    return 1;
                }))
                .then(Commands.literal("shop").executes(ctx -> {
                    StringBuilder sb = new StringBuilder("§6=== 体素秘境 · 星币装扮商城 ===");
                    for (ServerCosmeticsCatalog.Item item : ServerCosmeticsCatalog.getAll()) {
                        String tag = switch (item.type()) {
                            case CAPE -> "§b[披风]";
                            case TRAIL -> "§d[光环]";
                            case TITLE -> "§e[称号]";
                        };
                        sb.append("\n").append(tag).append(" §f").append(item.name())
                                .append(" §7(").append(item.id()).append(") - §6").append(item.price()).append(" 星币");
                    }
                    sb.append("\n§7购买: §e/vh buy <id> §7| 装备: §e/vh equip <cape|trail|title> <id|none>");
                    ctx.getSource().sendSuccess(() -> Component.literal(sb.toString()), false);
                    return 1;
                }))
                .then(Commands.literal("buy")
                        .then(Commands.argument("itemId", StringArgumentType.word())
                                .executes(ctx -> {
                                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                                    String id = StringArgumentType.getString(ctx, "itemId");
                                    String msg = ServerPersonalizationService.buyCosmetic(player, id);
                                    ctx.getSource().sendSuccess(() -> Component.literal(msg), false);
                                    return 1;
                                })))
                .then(Commands.literal("equip")
                        .then(Commands.argument("type", StringArgumentType.word())
                                .then(Commands.argument("itemId", StringArgumentType.word())
                                        .executes(ctx -> {
                                            ServerPlayer player = ctx.getSource().getPlayerOrException();
                                            String type = StringArgumentType.getString(ctx, "type");
                                            String id = StringArgumentType.getString(ctx, "itemId");
                                            String msg = ServerPersonalizationService.equipCosmetic(player, type, id);
                                            ctx.getSource().sendSuccess(() -> Component.literal(msg), false);
                                            return 1;
                                        }))))
                .then(Commands.literal("waystones").executes(ctx -> {
                    RealmDataStore store = VoxelHavenCommon.getDataStore();
                    if (store == null) return 0;
                    List<RealmDataStore.WaystoneRecord> list = store.getAllWaystones();
                    if (list.isEmpty()) {
                        ctx.getSource().sendSuccess(() -> Component.literal("§7当前世界尚未激活任何传送界碑。"), false);
                        return 1;
                    }
                    StringBuilder sb = new StringBuilder("§6=== 已激活传送界碑 (" + list.size() + ") ===");
                    for (RealmDataStore.WaystoneRecord w : list) {
                        sb.append("\n§e").append(w.name).append(" §7- ").append(w.dimension)
                                .append(" (").append(w.x).append(", ").append(w.y).append(", ").append(w.z).append(")");
                    }
                    ctx.getSource().sendSuccess(() -> Component.literal(sb.toString()), false);
                    return 1;
                }))
                .then(Commands.literal("grave").executes(ctx -> {
                    ServerPlayer player = ctx.getSource().getPlayerOrException();
                    RealmDataStore store = VoxelHavenCommon.getDataStore();
                    if (store == null) return 0;
                    Optional<RealmDataStore.GraveRecord> opt = store.takeGrave(player.getUUID());
                    if (opt.isEmpty()) {
                        ctx.getSource().sendFailure(Component.literal("当前没有可取回的死亡墓碑。"));
                        return 0;
                    }
                    RealmDataStore.GraveRecord grave = opt.get();
                    List<ItemStack> items = RealmDataStore.deserializeItems(grave, player.registryAccess());
                    for (ItemStack stack : items) {
                        if (!player.getInventory().add(stack)) {
                            player.drop(stack, false);
                        }
                    }
                    player.level().playSound(null, player.blockPosition(), SoundEvents.TOTEM_USE, SoundSource.PLAYERS, 0.7f, 1.3f);
                    ctx.getSource().sendSuccess(() -> Component.literal("§a已成功找回墓碑 §e#" + grave.id + " §a中的 §6" + items.size() + " §a组物品！"), false);
                    return 1;
                }))
                .then(Commands.literal("modules")
                        .executes(ctx -> {
                            StringBuilder sb = new StringBuilder("§6=== VoxelHaven 可插拔模块 ===");
                            for (IVoxelModule mod : ModuleManager.getAllModules()) {
                                boolean on = ModuleManager.isEnabled(mod.id());
                                sb.append("\n").append(on ? "§a[开] " : "§c[关] ")
                                        .append("§e").append(mod.id()).append(" §7- ").append(mod.displayName());
                            }
                            ctx.getSource().sendSuccess(() -> Component.literal(sb.toString()), false);
                            return 1;
                        })
                        .then(Commands.literal("toggle")
                                .requires(s -> s.hasPermission(2))
                                .then(Commands.argument("moduleId", StringArgumentType.word())
                                        .then(Commands.argument("enabled", BoolArgumentType.bool())
                                                .executes(ctx -> {
                                                    String id = StringArgumentType.getString(ctx, "moduleId");
                                                    boolean enabled = BoolArgumentType.getBool(ctx, "enabled");
                                                    if (!ModuleManager.setModuleEnabled(id, enabled)) {
                                                        ctx.getSource().sendFailure(Component.literal("未找到模块: " + id));
                                                        return 0;
                                                    }
                                                    VoxelHavenCommon.broadcastSyncToAll(ctx.getSource().getServer());
                                                    ctx.getSource().sendSuccess(() -> Component.literal(
                                                            "§6[模块] §e" + id + " §7已切换为 " + (enabled ? "§a开启" : "§c关闭")), true);
                                                    return 1;
                                                })))))
                .then(Commands.literal("admin")
                        .requires(s -> s.hasPermission(2))
                        .then(Commands.literal("grant")
                                .then(Commands.argument("target", EntityArgument.player())
                                        .then(Commands.argument("coins", IntegerArgumentType.integer(1))
                                                .executes(ctx -> {
                                                    ServerPlayer target = EntityArgument.getPlayer(ctx, "target");
                                                    int coins = IntegerArgumentType.getInteger(ctx, "coins");
                                                    RealmDataStore store = VoxelHavenCommon.getDataStore();
                                                    if (store == null) return 0;
                                                    RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(target);
                                                    rec.starCoins += coins;
                                                    store.save();
                                                    RealmDataStore.PendingSyncOp op = PanelSyncClient.newOp(rec.uuid, "delta_coins");
                                                    op.deltaCoins = coins;
                                                    PanelSyncClient.enqueueAndFlush(target.server, op);
                                                    VoxelHavenCommon.syncPlayerProfile(target);
                                                    ctx.getSource().sendSuccess(() -> Component.literal(
                                                            "§a已发放 §6" + coins + " 星币 §a给 §e" + target.getGameProfile().getName()), true);
                                                    return 1;
                                                })))))
        );
    }

    public static void teleport(ServerPlayer player, ServerLevel targetLevel, BlockPos pos) {
        player.teleportTo(targetLevel, pos.getX() + 0.5, pos.getY() + 0.1, pos.getZ() + 0.5, player.getYRot(), player.getXRot());
        targetLevel.playSound(null, pos, SoundEvents.ENDERMAN_TELEPORT, SoundSource.PLAYERS, 0.9f, 1.1f);
        targetLevel.sendParticles(ParticleTypes.PORTAL, pos.getX() + 0.5, pos.getY() + 1.0, pos.getZ() + 0.5, 24, 0.4, 0.7, 0.4, 0.1);
    }

    public static ServerLevel findLevel(ServerPlayer player, String dimId) {
        for (ServerLevel lvl : player.server.getAllLevels()) {
            if (lvl.dimension().location().toString().equals(dimId)) {
                return lvl;
            }
        }
        return player.server.overworld();
    }
}
