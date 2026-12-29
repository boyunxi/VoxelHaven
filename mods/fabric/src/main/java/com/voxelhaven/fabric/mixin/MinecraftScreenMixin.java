package com.voxelhaven.fabric.mixin;

import com.voxelhaven.fabric.FabricClientHelper;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

@Mixin(Minecraft.class)
public class MinecraftScreenMixin {
    @ModifyVariable(method = "setScreen", at = @At("HEAD"), argsOnly = true)
    private Screen voxelhaven$interceptScreen(Screen screen) {
        return FabricClientHelper.applyScreenInterceptors(screen);
    }
}
