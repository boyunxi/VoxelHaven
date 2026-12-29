package com.voxelhaven.neoforge;

import com.voxelhaven.VoxelHavenConstants;
import com.voxelhaven.compat.IRegistryHelper;
import com.voxelhaven.compat.RegistrySupplier;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.block.Block;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.registries.DeferredHolder;
import net.neoforged.neoforge.registries.DeferredRegister;

import java.util.function.Supplier;

public class NeoForgeRegistryHelper implements IRegistryHelper {
    public static final DeferredRegister<Block> BLOCKS =
            DeferredRegister.create(Registries.BLOCK, VoxelHavenConstants.MOD_ID);
    public static final DeferredRegister<Item> ITEMS =
            DeferredRegister.create(Registries.ITEM, VoxelHavenConstants.MOD_ID);
    public static final DeferredRegister<CreativeModeTab> TABS =
            DeferredRegister.create(Registries.CREATIVE_MODE_TAB, VoxelHavenConstants.MOD_ID);

    public static void bind(IEventBus modBus) {
        BLOCKS.register(modBus);
        ITEMS.register(modBus);
        TABS.register(modBus);
    }

    @Override
    public <T extends Block> RegistrySupplier<T> registerBlock(String id, Supplier<T> factory) {
        DeferredHolder<Block, T> holder = BLOCKS.register(id, factory);
        return wrap(holder);
    }

    @Override
    public <T extends Item> RegistrySupplier<T> registerItem(String id, Supplier<T> factory) {
        DeferredHolder<Item, T> holder = ITEMS.register(id, factory);
        return wrap(holder);
    }

    @Override
    public RegistrySupplier<CreativeModeTab> registerCreativeTab(String id, Supplier<CreativeModeTab> factory) {
        DeferredHolder<CreativeModeTab, CreativeModeTab> holder = TABS.register(id, factory);
        return wrap(holder);
    }

    private static <R, T extends R> RegistrySupplier<T> wrap(DeferredHolder<R, T> holder) {
        return new RegistrySupplier<>() {
            @Override
            public ResourceLocation getId() {
                return holder.getId();
            }

            @Override
            public T get() {
                return holder.get();
            }
        };
    }
}
