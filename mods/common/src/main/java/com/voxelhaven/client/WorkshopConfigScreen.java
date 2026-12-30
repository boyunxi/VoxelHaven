package com.voxelhaven.client;

import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.config.ThemePreset;
import com.voxelhaven.config.VoxelHavenConfig;
import com.voxelhaven.modules.IVoxelModule;
import com.voxelhaven.modules.ModuleManager;
import com.voxelhaven.network.CosmeticActionPayload;
import com.voxelhaven.server.ServerCosmeticsCatalog;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

import java.util.List;

public class WorkshopConfigScreen extends Screen {
    private enum Tab { VISUAL, MODULES, SHOP, SERVER }

    private final Screen parent;
    private Tab activeTab = Tab.VISUAL;
    private EditBox serverNameBox;
    private EditBox serverAddrBox;
    private EditBox nickBox;

    public WorkshopConfigScreen(Screen parent) {
        super(Component.literal("VoxelHaven 个性工坊"));
        this.parent = parent;
    }

    @Override
    protected void init() {
        super.init();
        this.clearWidgets();
        int panelW = 360;
        int panelH = 228;
        int panelX = (this.width - panelW) / 2;
        int panelY = Math.max(8, (this.height - panelH) / 2);

        // 4 Tabs
        int tw = 80;
        int gap = 5;
        int tx = panelX + 12;
        this.addRenderableWidget(Button.builder(
                Component.literal((activeTab == Tab.VISUAL ? "§6" : "§7") + "视觉主题"),
                btn -> { activeTab = Tab.VISUAL; this.init(); }
        ).bounds(tx, panelY + 24, tw, 18).build());
        this.addRenderableWidget(Button.builder(
                Component.literal((activeTab == Tab.MODULES ? "§6" : "§7") + "模组工坊"),
                btn -> { activeTab = Tab.MODULES; this.init(); }
        ).bounds(tx + (tw + gap), panelY + 24, tw, 18).build());
        this.addRenderableWidget(Button.builder(
                Component.literal((activeTab == Tab.SHOP ? "§6" : "§7") + "装扮商城"),
                btn -> { activeTab = Tab.SHOP; this.init(); }
        ).bounds(tx + (tw + gap) * 2, panelY + 24, tw, 18).build());
        this.addRenderableWidget(Button.builder(
                Component.literal((activeTab == Tab.SERVER ? "§6" : "§7") + "联机设置"),
                btn -> { activeTab = Tab.SERVER; this.init(); }
        ).bounds(tx + (tw + gap) * 3, panelY + 24, tw, 18).build());

        VoxelHavenConfig cfg = VoxelHavenConfig.get();
        int contentY = panelY + 48;

        if (activeTab == Tab.VISUAL) {
            this.addRenderableWidget(Button.builder(
                    Component.literal("切换主题: §e" + cfg.getThemePreset().displayName),
                    btn -> {
                        ThemePreset next = cfg.getThemePreset().next();
                        cfg.theme = next.id;
                        cfg.save();
                        btn.setMessage(Component.literal("切换主题: §e" + next.displayName));
                    }
            ).bounds(panelX + 20, contentY, 320, 20).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("自定义像素主菜单: " + (cfg.customTitleScreen ? "§a开启" : "§c关闭")),
                    btn -> {
                        cfg.customTitleScreen = !cfg.customTitleScreen;
                        cfg.save();
                        btn.setMessage(Component.literal("自定义像素主菜单: " + (cfg.customTitleScreen ? "§a开启" : "§c关闭")));
                    }
            ).bounds(panelX + 20, contentY + 24, 156, 20).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("HUD 位置: §b" + ("TOP_LEFT".equals(cfg.hudPosition) ? "左上角" : "右上角")),
                    btn -> {
                        cfg.hudPosition = "TOP_LEFT".equals(cfg.hudPosition) ? "TOP_RIGHT" : "TOP_LEFT";
                        cfg.save();
                        btn.setMessage(Component.literal("HUD 位置: §b" + ("TOP_LEFT".equals(cfg.hudPosition) ? "左上角" : "右上角")));
                    }
            ).bounds(panelX + 184, contentY + 24, 156, 20).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("HUD 显示: " + (cfg.hudEnabled ? "§a开" : "§c关")),
                    btn -> {
                        cfg.hudEnabled = !cfg.hudEnabled;
                        cfg.save();
                        btn.setMessage(Component.literal("HUD 显示: " + (cfg.hudEnabled ? "§a开" : "§c关")));
                    }
            ).bounds(panelX + 20, contentY + 48, 102, 20).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("坐标: " + (cfg.showCoords ? "§a开" : "§c关")),
                    btn -> {
                        cfg.showCoords = !cfg.showCoords;
                        cfg.save();
                        btn.setMessage(Component.literal("坐标: " + (cfg.showCoords ? "§a开" : "§c关")));
                    }
            ).bounds(panelX + 129, contentY + 48, 102, 20).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("群系/昼夜: " + (cfg.showBiome ? "§a开" : "§c关")),
                    btn -> {
                        cfg.showBiome = !cfg.showBiome;
                        cfg.save();
                        btn.setMessage(Component.literal("群系/昼夜: " + (cfg.showBiome ? "§a开" : "§c关")));
                    }
            ).bounds(panelX + 238, contentY + 48, 102, 20).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("目标血条: " + (cfg.showTargetHealth ? "§a开" : "§c关")),
                    btn -> {
                        cfg.showTargetHealth = !cfg.showTargetHealth;
                        cfg.save();
                        btn.setMessage(Component.literal("目标血条: " + (cfg.showTargetHealth ? "§a开" : "§c关")));
                    }
            ).bounds(panelX + 20, contentY + 72, 156, 20).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("耐久警告: " + (cfg.showDurabilityWarning ? "§a开" : "§c关")),
                    btn -> {
                        cfg.showDurabilityWarning = !cfg.showDurabilityWarning;
                        cfg.save();
                        btn.setMessage(Component.literal("耐久警告: " + (cfg.showDurabilityWarning ? "§a开" : "§c关")));
                    }
            ).bounds(panelX + 184, contentY + 72, 156, 20).build());
        } else if (activeTab == Tab.MODULES) {
            List<IVoxelModule> modules = ModuleManager.getAllModules();
            int rowY = contentY;
            for (IVoxelModule mod : modules) {
                boolean localOn = cfg.isModuleEnabled(mod.id(), mod.defaultEnabled());
                boolean serverOk = ClientProfileState.isModuleAllowedByServer(mod.id());
                String label = mod.displayName() + " [" + (localOn ? "§a已启用" : "§c已禁用") + "§r]"
                        + (serverOk ? "" : " §8(服务端禁)");
                this.addRenderableWidget(Button.builder(
                        Component.literal(label),
                        btn -> {
                            boolean next = !cfg.isModuleEnabled(mod.id(), mod.defaultEnabled());
                            cfg.setModuleEnabled(mod.id(), next);
                            cfg.save();
                            this.init();
                        }
                ).bounds(panelX + 20, rowY, 320, 19).build());
                rowY += 23;
            }
        } else if (activeTab == Tab.SHOP) {
            // Chinese nickname + daily check-in row
            nickBox = new EditBox(this.font, panelX + 20, contentY, 160, 18, Component.literal("中文昵称"));
            nickBox.setMaxLength(16);
            String curNick = ClientProfileState.getDisplayName();
            nickBox.setValue(curNick != null ? curNick : "");
            this.addRenderableWidget(nickBox);

            this.addRenderableWidget(Button.builder(
                    Component.literal("§e改中文名"),
                    btn -> {
                        if (this.minecraft != null && this.minecraft.player != null) {
                            PlatformServices.NETWORK.sendToServer(
                                    new CosmeticActionPayload("nick", nickBox.getValue().trim())
                            );
                        }
                    }
            ).bounds(panelX + 186, contentY, 74, 18).build());

            this.addRenderableWidget(Button.builder(
                    Component.literal("§a每日签到"),
                    btn -> {
                        if (this.minecraft != null && this.minecraft.player != null) {
                            PlatformServices.NETWORK.sendToServer(new CosmeticActionPayload("checkin", ""));
                        }
                    }
            ).bounds(panelX + 266, contentY, 74, 18).build());

            // Quick showcase of 3 featured capes & 3 particle trails (full catalog in Launcher & /vh shop)
            String[] featured = {
                    "starlight_cape", "amber_forge_cape", "emerald_vale_cape",
                    "trail_starlight", "trail_amber", "trail_void"
            };
            int rowY = contentY + 28;
            for (int i = 0; i < featured.length; i++) {
                String id = featured[i];
                var opt = ServerCosmeticsCatalog.find(id);
                if (opt.isEmpty()) continue;
                ServerCosmeticsCatalog.Item item = opt.get();
                boolean owned = ClientProfileState.ownsCosmetic(id);
                boolean equipped = id.equals(ClientProfileState.getEquippedCapeId())
                        || id.equals(ClientProfileState.getEquippedTrailId());
                String action = !owned
                        ? "buy"
                        : item.type() == ServerCosmeticsCatalog.Type.CAPE ? "equip_cape" : "equip_trail";
                String target = equipped ? "none" : id;
                String status = equipped ? "§a[已穿]" : owned ? "§b[装备]" : "§6" + item.price() + "币";
                String prefix = item.type() == ServerCosmeticsCatalog.Type.CAPE ? "披风·" : "光环·";
                int col = i % 2;
                int row = i / 2;
                this.addRenderableWidget(Button.builder(
                        Component.literal(prefix + item.name() + " " + status),
                        btn -> {
                            if (this.minecraft != null && this.minecraft.player != null) {
                                PlatformServices.NETWORK.sendToServer(new CosmeticActionPayload(action, target));
                            }
                        }
                ).bounds(panelX + 20 + col * 164, rowY + row * 24, 156, 20).build());
            }
        } else {
            serverNameBox = new EditBox(this.font, panelX + 20, contentY + 12, 320, 18, Component.literal("服务器名称"));
            serverNameBox.setMaxLength(64);
            serverNameBox.setValue(cfg.defaultServerName);
            this.addRenderableWidget(serverNameBox);

            serverAddrBox = new EditBox(this.font, panelX + 20, contentY + 46, 320, 18, Component.literal("服务器地址"));
            serverAddrBox.setMaxLength(128);
            serverAddrBox.setValue(cfg.defaultServerAddress);
            this.addRenderableWidget(serverAddrBox);

            this.addRenderableWidget(Button.builder(
                    Component.literal("§a保存服务器设置"),
                    btn -> {
                        cfg.defaultServerName = serverNameBox.getValue().trim();
                        cfg.defaultServerAddress = serverAddrBox.getValue().trim();
                        cfg.save();
                        btn.setMessage(Component.literal("§a✓ 已保存到 config/voxelhaven.json"));
                    }
            ).bounds(panelX + 20, contentY + 74, 320, 20).build());
        }

        // Done button
        this.addRenderableWidget(Button.builder(
                Component.literal("返回"),
                btn -> this.minecraft.setScreen(parent)
        ).bounds(panelX + 120, panelY + panelH - 28, 120, 20).build());
    }

    @Override
    public void renderBackground(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        super.renderBackground(g, mouseX, mouseY, partialTick);
        ThemePreset theme = VoxelHavenConfig.get().getThemePreset();
        int panelW = 360;
        int panelH = 228;
        int panelX = (this.width - panelW) / 2;
        int panelY = Math.max(8, (this.height - panelH) / 2);

        PixelDrawHelper.drawPixelPanel(g, panelX, panelY, panelW, panelH, theme);
        g.drawCenteredString(this.font, "§6✦ VoxelHaven 个性工坊", this.width / 2, panelY + 9, theme.coinGold);

        if (activeTab == Tab.SHOP) {
            int contentY = panelY + 48;
            g.drawString(
                    this.font,
                    "§7星币余额: §6" + ClientProfileState.getStarCoins() + " §7| 更多披风/称号请用启动器商城或 /vh shop",
                    panelX + 20,
                    contentY + 106,
                    theme.textMuted,
                    true
            );
        } else if (activeTab == Tab.SERVER) {
            int contentY = panelY + 48;
            g.drawString(this.font, "默认服务器名称", panelX + 20, contentY + 1, theme.textMuted, true);
            g.drawString(this.font, "默认服务器地址 (host:port)", panelX + 20, contentY + 35, theme.textMuted, true);
            g.drawString(this.font,
                    "当前运行加载器: " + PlatformServices.PLATFORM.getRuntimeLabel()
                            + " | 兼容层: v" + VoxelHavenConstants.COMPAT_VERSION,
                    panelX + 20, contentY + 100, theme.accent, true);
        }
    }

    @Override
    public void render(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        super.render(g, mouseX, mouseY, partialTick);
    }
}
