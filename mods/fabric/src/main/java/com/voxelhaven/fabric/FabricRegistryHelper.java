package com.voxelhaven.fabric;

import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.IRegistryHelper;
import com.voxelhaven.compat.RegistrySupplier;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.block.Block;

import java.util.function.Supplier;

public class FabricRegistryHelper implements IRegistryHelper {
    @Override
    public <T extends Block> RegistrySupplier<T> registerBlock(String id, Supplier<T> factory) {
        ResourceLocation rl = ResourceLocation.fromNamespaceAndPath(VoxelHavenConstants.MOD_ID, id);
        T registered = Registry.register(BuiltInRegistries.BLOCK, rl, factory.get());
        return wrap(rl, registered);
    }

    @Override
    public <T extends Item> RegistrySupplier<T> registerItem(String id, Supplier<T> factory) {
        ResourceLocation rl = ResourceLocation.fromNamespaceAndPath(VoxelHavenConstants.MOD_ID, id);
        T registered = Registry.register(BuiltInRegistries.ITEM, rl, factory.get());
        return wrap(rl, registered);
    }

    @Override
    public RegistrySupplier<CreativeModeTab> registerCreativeTab(String id, Supplier<CreativeModeTab> factory) {
        ResourceLocation rl = ResourceLocation.fromNamespaceAndPath(VoxelHavenConstants.MOD_ID, id);
        CreativeModeTab registered = Registry.register(BuiltInRegistries.CREATIVE_MODE_TAB, rl, factory.get());
        return wrap(rl, registered);
    }

    private static <T> RegistrySupplier<T> wrap(ResourceLocation id, T value) {
        return new RegistrySupplier<>() {
            @Override
            public ResourceLocation getId() {
                return id;
            }

            @Override
            public T get() {
                return value;
            }
        };
    }
}
