package com.voxelhaven.client;

import com.voxelhaven.network.SyncProfilePayload;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;

public final class ClientProfileState {
    private static volatile String displayName = "";
    private static volatile String title = "旅人";
    private static volatile int starCoins = 0;
    private static volatile String serverMotd = "VoxelHaven 体素秘境";
    private static volatile int waystoneCost = 5;
    private static volatile String equippedCapeId = null;
    private static volatile String equippedTrailId = null;
    private static volatile boolean synced = false;
    private static final Set<String> ALLOWED_MODULES = new CopyOnWriteArraySet<>();
    private static final Set<String> OWNED_COSMETICS = new CopyOnWriteArraySet<>();
    private static volatile List<SyncProfilePayload.WaystoneEntry> waystones = Collections.emptyList();

    private ClientProfileState() {
    }

    public static void apply(SyncProfilePayload payload) {
        displayName = payload.displayName() != null ? payload.displayName() : "";
        title = payload.title();
        starCoins = payload.starCoins();
        serverMotd = payload.serverMotd();
        waystoneCost = payload.waystoneCost();
        equippedCapeId = payload.equippedCapeId();
        equippedTrailId = payload.equippedTrailId();
        ALLOWED_MODULES.clear();
        ALLOWED_MODULES.addAll(payload.allowedModules());
        OWNED_COSMETICS.clear();
        if (payload.ownedCosmetics() != null) {
            OWNED_COSMETICS.addAll(payload.ownedCosmetics());
        }
        waystones = new ArrayList<>(payload.waystones());
        synced = true;
    }

    public static void reset() {
        synced = false;
        displayName = "";
        equippedCapeId = null;
        equippedTrailId = null;
        ALLOWED_MODULES.clear();
        OWNED_COSMETICS.clear();
        waystones = Collections.emptyList();
    }

    public static String getDisplayName() {
        return displayName;
    }

    public static String getTitle() {
        return title;
    }

    public static int getStarCoins() {
        return starCoins;
    }

    public static String getServerMotd() {
        return serverMotd;
    }

    public static int getWaystoneCost() {
        return waystoneCost;
    }

    public static String getEquippedCapeId() {
        return equippedCapeId;
    }

    public static String getEquippedTrailId() {
        return equippedTrailId;
    }

    public static boolean ownsCosmetic(String id) {
        return OWNED_COSMETICS.contains(id);
    }

    public static boolean isSynced() {
        return synced;
    }

    public static boolean isModuleAllowedByServer(String moduleId) {
        return !synced || ALLOWED_MODULES.contains(moduleId);
    }

    public static List<SyncProfilePayload.WaystoneEntry> getWaystones() {
        return waystones;
    }
}
