package com.voxelhaven.fabric;

import com.voxelhaven.compat.IClientHelper;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.BiConsumer;
import java.util.function.Consumer;
import java.util.function.Function;

public class FabricClientHelper implements IClientHelper {
    private static final List<Function<Screen, Screen>> SCREEN_INTERCEPTORS = new CopyOnWriteArrayList<>();

    @Override
    public void registerKeyMapping(KeyMapping mapping) {
        KeyBindingHelper.registerKeyBinding(mapping);
    }

    @Override
    public void onClientTick(Consumer<Minecraft> listener) {
        ClientTickEvents.END_CLIENT_TICK.register(listener::accept);
    }

    @Override
    public void onHudRender(BiConsumer<GuiGraphics, DeltaTracker> listener) {
        HudRenderCallback.EVENT.register(listener::accept);
    }

    @Override
    public void onScreenOpening(Function<Screen, Screen> interceptor) {
        SCREEN_INTERCEPTORS.add(interceptor);
    }

    public static Screen applyScreenInterceptors(Screen original) {
        Screen current = original;
        for (Function<Screen, Screen> interceptor : SCREEN_INTERCEPTORS) {
            current = interceptor.apply(current);
        }
        return current;
    }
}
