package com.voxelhaven.fabric.mixin;

import com.voxelhaven.fabric.FabricEventHelper;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(ServerPlayer.class)
public abstract class ServerPlayerTabMixin {
    @Inject(method = "getTabListDisplayName", at = @At("RETURN"), cancellable = true)
    private void voxelhaven$formatTabName(CallbackInfoReturnable<Component> cir) {
        ServerPlayer self = (ServerPlayer) (Object) this;
        Component base = cir.getReturnValue() != null ? cir.getReturnValue() : self.getDisplayName();
        cir.setReturnValue(FabricEventHelper.applyTabListNameFormat(self, base));
    }
}
