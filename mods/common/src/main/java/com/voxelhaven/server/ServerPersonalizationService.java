package com.voxelhaven.server;

import com.voxelhaven.VoxelHavenCommon;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.gameplay.RealmDataStore;
import net.minecraft.ChatFormatting;
import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.game.ClientboundSetSubtitleTextPacket;
import net.minecraft.network.protocol.game.ClientboundSetTitleTextPacket;
import net.minecraft.network.protocol.game.ClientboundSetTitlesAnimationPacket;
import net.minecraft.network.protocol.game.ClientboundTabListPacket;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.sounds.SoundEvents;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.scores.PlayerTeam;
import net.minecraft.world.scores.Scoreboard;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

public final class ServerPersonalizationService {
    private static final Pattern VALID_DISPLAY_NAME =
            Pattern.compile("^[\\u4e00-\\u9fa5\\u3400-\\u4dbfa-zA-Z0-9_\\-·]+$");
    private static int tickCounter = 0;

    private ServerPersonalizationService() {
    }

    public static String validateDisplayName(String raw) {
        if (raw == null) {
            return "中文昵称不能为空。";
        }
        String clean = raw.trim();
        if (clean.isEmpty() || clean.length() > 16) {
            return "昵称长度需在 1–16 个字符之间。";
        }
        if (clean.contains("§") || !VALID_DISPLAY_NAME.matcher(clean).matches()) {
            return "昵称仅支持中文、字母、数字、下划线、短横线或间隔号 ·。";
        }
        return null;
    }

    public static Component formatDisplayName(Player player, Component original) {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null || player == null) {
            return original;
        }
        Optional<RealmDataStore.PlayerRecord> opt = store.findPlayerByUuid(player.getUUID());
        if (opt.isEmpty()) {
            return original;
        }
        RealmDataStore.PlayerRecord rec = opt.get();
        String nick = (rec.displayName != null && !rec.displayName.isBlank())
                ? rec.displayName
                : player.getGameProfile().getName();
        return Component.literal(nick);
    }

    public static Component formatTabListName(Player player, Component original) {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null || player == null) {
            return original;
        }
        Optional<RealmDataStore.PlayerRecord> opt = store.findPlayerByUuid(player.getUUID());
        if (opt.isEmpty()) {
            return original;
        }
        RealmDataStore.PlayerRecord rec = opt.get();
        String color = (rec.titleColor != null && !rec.titleColor.isBlank()) ? rec.titleColor : "b";
        String title = (rec.title != null && !rec.title.isBlank()) ? rec.title : "旅人";
        String nick = (rec.displayName != null && !rec.displayName.isBlank())
                ? rec.displayName
                : player.getGameProfile().getName();
        return Component.literal("§7[§" + color + title + "§7] §f" + nick);
    }

    public static boolean handleChatMessage(ServerPlayer sender, String rawMessage) {
        if (!VoxelHavenConfig.get().chatFormatEnabled) {
            return true;
        }
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null) {
            return true;
        }
        RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(sender);
        String color = (rec.titleColor != null && !rec.titleColor.isBlank()) ? rec.titleColor : "b";
        String title = (rec.title != null && !rec.title.isBlank()) ? rec.title : "旅人";
        String nick = (rec.displayName != null && !rec.displayName.isBlank())
                ? rec.displayName
                : sender.getGameProfile().getName();
        Component formatted = Component.literal(
                "§7[§" + color + title + "§7] §f" + nick + " §8» §r" + rawMessage
        );
        sender.server.getPlayerList().broadcastSystemMessage(formatted, false);
        var bridge = VoxelHavenCommon.getBridgeHttp();
        if (bridge != null) {
            bridge.appendLog("CHAT", "[" + title + "] " + nick + ": " + rawMessage);
        }
        return false;
    }

    public static void applyScoreboardTeam(ServerPlayer player, RealmDataStore.PlayerRecord rec) {
        if (player.server == null) {
            return;
        }
        Scoreboard sb = player.server.getScoreboard();
        String teamName = "vh_" + player.getUUID().toString().replace("-", "").substring(0, 12);
        PlayerTeam team = sb.getPlayerTeam(teamName);
        if (team == null) {
            team = sb.addPlayerTeam(teamName);
        }
        String color = (rec.titleColor != null && !rec.titleColor.isBlank()) ? rec.titleColor : "b";
        String title = (rec.title != null && !rec.title.isBlank()) ? rec.title : "旅人";
        String nick = (rec.displayName != null && !rec.displayName.isBlank())
                ? rec.displayName
                : player.getGameProfile().getName();
        team.setPlayerPrefix(Component.literal("§7[§" + color + title + "§7] §f"));
        if (!nick.equals(player.getGameProfile().getName())) {
            team.setPlayerSuffix(Component.literal(" §8(" + nick + ")"));
        } else {
            team.setPlayerSuffix(Component.empty());
        }
        team.setColor(ChatFormatting.WHITE);
        sb.addPlayerToTeam(player.getGameProfile().getName(), team);
    }

    public static void onPlayerJoin(ServerPlayer player) {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null) {
            return;
        }
        RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
        applyScoreboardTeam(player, rec);
        PlatformServices.EVENTS.refreshPlayerNames(player);
        sendWelcomeBanner(player, rec);
        sendTabListPacket(player.server, player, rec);

        // Fetch authoritative Chinese name, StarCoins & cosmetics from Web Panel asynchronously.
        String uuidStr = player.getUUID().toString();
        PanelSyncClient.fetchAccountAsync(uuidStr).thenAccept(opt -> opt.ifPresent(snap -> {
            MinecraftServer srv = player.server;
            if (srv == null) return;
            srv.execute(() -> {
                RealmDataStore ds = VoxelHavenCommon.getDataStore();
                if (ds == null) return;
                RealmDataStore.PlayerRecord cur = ds.getOrCreatePlayer(player);
                if (snap.displayName() != null && !snap.displayName().isBlank()) {
                    cur.displayName = snap.displayName();
                }
                if (snap.title() != null && !snap.title().isBlank()) {
                    cur.title = snap.title();
                }
                if (snap.titleColor() != null && !snap.titleColor().isBlank()) {
                    cur.titleColor = snap.titleColor();
                }
                cur.starCoins = Math.max(0, snap.starCoins());
                if (snap.ownedCosmetics() != null) {
                    cur.ownedCosmetics = new ArrayList<>(snap.ownedCosmetics());
                }
                cur.equippedCapeId = snap.equippedCapeId();
                cur.equippedTrailId = snap.equippedTrailId();
                ds.save();
                applyScoreboardTeam(player, cur);
                PlatformServices.EVENTS.refreshPlayerNames(player);
                sendWelcomeBanner(player, cur);
                VoxelHavenCommon.syncPlayerProfile(player);
            });
        }));
    }

    public static void onServerTick(MinecraftServer server) {
        tickCounter++;
        // Refresh particle trails every 4 ticks
        if (tickCounter % 4 == 0) {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store != null) {
                for (ServerPlayer player : server.getPlayerList().getPlayers()) {
                    if (player.isSpectator()) continue;
                    Optional<RealmDataStore.PlayerRecord> opt = store.findPlayerByUuid(player.getUUID());
                    if (opt.isEmpty()) continue;
                    String trailId = opt.get().equippedTrailId;
                    if (trailId == null || trailId.isBlank()) continue;
                    ParticleOptions particle = ServerCosmeticsCatalog.particleForTrail(trailId);
                    if (particle != null && player.level() instanceof ServerLevel sl) {
                        sl.sendParticles(
                                particle,
                                player.getX(),
                                player.getY() + 0.35,
                                player.getZ(),
                                2,
                                0.22,
                                0.12,
                                0.22,
                                0.01
                        );
                    }
                }
            }
        }
        // Refresh dynamic Tab header/footer every 40 ticks (~2 seconds)
        if (tickCounter % 40 == 0) {
            RealmDataStore store = VoxelHavenCommon.getDataStore();
            if (store != null) {
                for (ServerPlayer player : server.getPlayerList().getPlayers()) {
                    RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
                    sendTabListPacket(server, player, rec);
                }
            }
        }
    }

    public static void sendWelcomeBanner(ServerPlayer player, RealmDataStore.PlayerRecord rec) {
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        String nick = (rec.displayName != null && !rec.displayName.isBlank())
                ? rec.displayName
                : player.getGameProfile().getName();
        String title = applyPlaceholders(cfg.welcomeTitle, player.server, nick, rec.starCoins);
        String subtitle = applyPlaceholders(cfg.welcomeSubtitle, player.server, nick, rec.starCoins);
        player.connection.send(new ClientboundSetTitlesAnimationPacket(10, 50, 15));
        player.connection.send(new ClientboundSetTitleTextPacket(Component.literal(title)));
        player.connection.send(new ClientboundSetSubtitleTextPacket(Component.literal(subtitle)));
        player.level().playSound(null, player.blockPosition(), SoundEvents.EXPERIENCE_ORB_PICKUP, SoundSource.PLAYERS, 0.55f, 1.2f);
    }

    public static void sendTabListPacket(MinecraftServer server, ServerPlayer player, RealmDataStore.PlayerRecord rec) {
        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        String nick = (rec.displayName != null && !rec.displayName.isBlank())
                ? rec.displayName
                : player.getGameProfile().getName();
        Component header = Component.literal(applyPlaceholders(cfg.tabHeader, server, nick, rec.starCoins));
        Component footer = Component.literal(applyPlaceholders(cfg.tabFooter, server, nick, rec.starCoins));
        player.connection.send(new ClientboundTabListPacket(header, footer));
    }

    private static String applyPlaceholders(String template, MinecraftServer server, String nick, int coins) {
        if (template == null) return "";
        double tps = 20.0;
        var bridge = VoxelHavenCommon.getBridgeHttp();
        if (bridge != null) {
            tps = bridge.getLastTps();
        }
        return template
                .replace("{name}", nick)
                .replace("{coins}", String.valueOf(coins))
                .replace("{online}", String.valueOf(server.getPlayerCount()))
                .replace("{max}", String.valueOf(server.getMaxPlayers()))
                .replace("{tps}", String.format("%.1f", tps));
    }

    public static String setPlayerDisplayName(ServerPlayer player, String rawNick) {
        String err = validateDisplayName(rawNick);
        if (err != null) return err;
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null) return "数据存储未就绪。";
        String clean = rawNick.trim();
        if (store.isDisplayNameTaken(clean, player.getUUID())) {
            return "该中文昵称已被其他玩家使用，请换一个。";
        }
        RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
        int cost = Math.max(0, VoxelHavenConfig.get().nickChangeCostCoins);
        if (cost > 0 && rec.starCoins < cost) {
            return "星币不足！改名需要 " + cost + " 星币，当前: " + rec.starCoins;
        }
        rec.starCoins -= cost;
        rec.displayName = clean;
        store.save();
        applyScoreboardTeam(player, rec);
        PlatformServices.EVENTS.refreshPlayerNames(player);
        VoxelHavenCommon.syncPlayerProfile(player);
        PanelSyncClient.pushAccountSyncAsync(rec);
        return null;
    }

    public static String performDailyCheckin(ServerPlayer player) {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null) return "§c数据存储未就绪。";
        RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
        String today = LocalDate.now().toString();
        if (today.equals(rec.lastCheckinDate)) {
            return "§e你今天已经签到过了！（连续签到: §6" + rec.checkinStreak + " §e天）";
        }
        String yesterday = LocalDate.now().minusDays(1).toString();
        rec.checkinStreak = yesterday.equals(rec.lastCheckinDate) ? rec.checkinStreak + 1 : 1;
        rec.lastCheckinDate = today;
        int base = Math.max(1, VoxelHavenConfig.get().dailyCheckinBaseCoins);
        int bonus = Math.min(rec.checkinStreak - 1, 7) * 5;
        int total = base + bonus;
        rec.starCoins += total;
        store.save();
        player.level().playSound(null, player.blockPosition(), SoundEvents.PLAYER_LEVELUP, SoundSource.PLAYERS, 0.55f, 1.3f);
        VoxelHavenCommon.syncPlayerProfile(player);
        PanelSyncClient.pushAccountSyncAsync(rec);
        return "§a签到成功！获得 §6+" + total + " 星币 §7(连续 " + rec.checkinStreak + " 天，加成 +" + bonus + ")";
    }

    public static String buyCosmetic(ServerPlayer player, String itemId) {
        Optional<ServerCosmeticsCatalog.Item> opt = ServerCosmeticsCatalog.find(itemId);
        if (opt.isEmpty()) {
            return "§c未找到商城物品: " + itemId;
        }
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null) return "§c数据存储未就绪。";
        ServerCosmeticsCatalog.Item item = opt.get();
        RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
        if (rec.ownedCosmetics == null) rec.ownedCosmetics = new ArrayList<>();
        if (rec.ownedCosmetics.contains(item.id())) {
            return "§e你已拥有「" + item.name() + "」，可直接装备！";
        }
        if (rec.starCoins < item.price()) {
            return "§c星币不足！需要 §6" + item.price() + " §c星币，当前仅剩 §e" + rec.starCoins;
        }
        rec.starCoins -= item.price();
        rec.ownedCosmetics.add(item.id());
        switch (item.type()) {
            case CAPE -> rec.equippedCapeId = item.id();
            case TRAIL -> rec.equippedTrailId = item.id();
            case TITLE -> {
                rec.title = item.titleText();
                rec.titleColor = item.titleColor();
            }
        }
        store.save();
        applyScoreboardTeam(player, rec);
        PlatformServices.EVENTS.refreshPlayerNames(player);
        VoxelHavenCommon.syncPlayerProfile(player);
        PanelSyncClient.pushAccountSyncAsync(rec);
        player.level().playSound(null, player.blockPosition(), SoundEvents.UI_TOAST_CHALLENGE_COMPLETE, SoundSource.PLAYERS, 0.5f, 1.2f);
        return "§a成功购买并装备「§e" + item.name() + "§a」(-" + item.price() + " 星币)！";
    }

    public static String equipCosmetic(ServerPlayer player, String type, String itemId) {
        RealmDataStore store = VoxelHavenCommon.getDataStore();
        if (store == null) return "§c数据存储未就绪。";
        RealmDataStore.PlayerRecord rec = store.getOrCreatePlayer(player);
        if (rec.ownedCosmetics == null) rec.ownedCosmetics = new ArrayList<>();
        boolean clear = itemId == null || itemId.isBlank() || itemId.equalsIgnoreCase("none");

        switch (type.toLowerCase()) {
            case "cape" -> {
                if (clear) {
                    rec.equippedCapeId = null;
                } else {
                    if (!rec.ownedCosmetics.contains(itemId)) return "§c尚未购买该披风: " + itemId;
                    rec.equippedCapeId = itemId;
                }
            }
            case "trail" -> {
                if (clear) {
                    rec.equippedTrailId = null;
                } else {
                    if (!rec.ownedCosmetics.contains(itemId)) return "§c尚未购买该光环: " + itemId;
                    rec.equippedTrailId = itemId;
                }
            }
            case "title" -> {
                if (clear) return "§c称号不可清空，可使用 /vh title 自定义";
                Optional<ServerCosmeticsCatalog.Item> opt = ServerCosmeticsCatalog.find(itemId);
                if (opt.isEmpty() || opt.get().type() != ServerCosmeticsCatalog.Type.TITLE
                        || !rec.ownedCosmetics.contains(itemId)) {
                    return "§c尚未购买该称号: " + itemId;
                }
                rec.title = opt.get().titleText();
                rec.titleColor = opt.get().titleColor();
            }
            default -> {
                return "§c不支持的装扮类型: " + type;
            }
        }
        store.save();
        applyScoreboardTeam(player, rec);
        PlatformServices.EVENTS.refreshPlayerNames(player);
        VoxelHavenCommon.syncPlayerProfile(player);
        PanelSyncClient.pushAccountSyncAsync(rec);
        return clear ? "§a已卸下 " + type + " 装扮。" : "§a已装备: §e" + itemId + " §7（披风重进或刷新皮肤站后全服可见）";
    }

    public static void handleCosmeticAction(ServerPlayer player, String action, String targetId) {
        String reply = switch (action) {
            case "buy" -> buyCosmetic(player, targetId);
            case "equip_cape" -> equipCosmetic(player, "cape", targetId);
            case "equip_trail" -> equipCosmetic(player, "trail", targetId);
            case "equip_title" -> equipCosmetic(player, "title", targetId);
            case "checkin" -> performDailyCheckin(player);
            case "nick" -> {
                String err = setPlayerDisplayName(player, targetId);
                yield err == null ? "§a中文昵称已更新为: §e" + targetId.trim() : "§c" + err;
            }
            default -> "§c未知商城操作: " + action;
        };
        player.displayClientMessage(Component.literal(reply), false);
    }
}
