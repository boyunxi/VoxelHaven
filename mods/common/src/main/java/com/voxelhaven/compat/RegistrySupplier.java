package com.voxelhaven.compat;

import net.minecraft.resources.ResourceLocation;

import java.util.function.Supplier;

public interface RegistrySupplier<T> extends Supplier<T> {
    ResourceLocation getId();
}
