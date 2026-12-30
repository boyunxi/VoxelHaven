package com.voxelhaven.compat;

import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.block.Block;

import java.util.function.Supplier;

/** No-op registry stub for plain JVM self-tests. */
public final class TestRegistryHelper implements IRegistryHelper {
    @Override
    public <T extends Block> RegistrySupplier<T> registerBlock(String id, Supplier<T> factory) {
        throw new UnsupportedOperationException("registry not available in self-test");
    }

    @Override
    public <T extends Item> RegistrySupplier<T> registerItem(String id, Supplier<T> factory) {
        throw new UnsupportedOperationException("registry not available in self-test");
    }

    @Override
    public RegistrySupplier<CreativeModeTab> registerCreativeTab(String id, Supplier<CreativeModeTab> factory) {
        throw new UnsupportedOperationException("registry not available in self-test");
    }
}
