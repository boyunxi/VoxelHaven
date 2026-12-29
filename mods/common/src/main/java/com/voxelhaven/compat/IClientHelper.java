package com.voxelhaven.compat;

import net.minecraft.client.DeltaTracker;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;

import java.util.function.BiConsumer;
import java.util.function.Consumer;
import java.util.function.Function;

public interface IClientHelper {
    void registerKeyMapping(KeyMapping mapping);

    void onClientTick(Consumer<Minecraft> listener);

    void onHudRender(BiConsumer<GuiGraphics, DeltaTracker> listener);

    void onScreenOpening(Function<Screen, Screen> interceptor);
}
