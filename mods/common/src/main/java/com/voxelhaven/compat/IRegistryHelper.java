package com.voxelhaven.compat;

import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.block.Block;

import java.util.function.Supplier;

public interface IRegistryHelper {
    <T extends Block> RegistrySupplier<T> registerBlock(String id, Supplier<T> factory);

    <T extends Item> RegistrySupplier<T> registerItem(String id, Supplier<T> factory);

    RegistrySupplier<CreativeModeTab> registerCreativeTab(String id, Supplier<CreativeModeTab> factory);
}
