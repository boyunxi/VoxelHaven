package com.voxelhaven.neoforge;

import com.voxelhaven.compat.IClientHelper;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
import net.neoforged.neoforge.client.event.RenderGuiEvent;
import net.neoforged.neoforge.client.event.ScreenEvent;
import net.neoforged.neoforge.common.NeoForge;

import java.util.ArrayList;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.function.Consumer;
import java.util.function.Function;

public class NeoForgeClientHelper implements IClientHelper {
    private static final List<KeyMapping> PENDING_KEYS = new ArrayList<>();

    public static void bindModBus(IEventBus modBus) {
        modBus.addListener((RegisterKeyMappingsEvent e) -> {
            for (KeyMapping mapping : PENDING_KEYS) {
                e.register(mapping);
            }
        });
    }

    @Override
    public void registerKeyMapping(KeyMapping mapping) {
        PENDING_KEYS.add(mapping);
    }

    @Override
    public void onClientTick(Consumer<Minecraft> listener) {
        NeoForge.EVENT_BUS.addListener((ClientTickEvent.Post e) -> listener.accept(Minecraft.getInstance()));
    }

    @Override
    public void onHudRender(BiConsumer<GuiGraphics, DeltaTracker> listener) {
        NeoForge.EVENT_BUS.addListener((RenderGuiEvent.Post e) -> listener.accept(e.getGuiGraphics(), e.getPartialTick()));
    }

    @Override
    public void onScreenOpening(Function<Screen, Screen> interceptor) {
        NeoForge.EVENT_BUS.addListener((ScreenEvent.Opening e) -> {
            Screen replaced = interceptor.apply(e.getNewScreen());
            if (replaced != e.getNewScreen()) {
                e.setNewScreen(replaced);
            }
        });
    }
}
