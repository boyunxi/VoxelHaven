package com.voxelhaven.gameplay;

import com.voxelhaven.compat.PlatformServices;
import com.voxelhaven.compat.RegistrySupplier;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Rarity;
import net.minecraft.world.level.block.SoundType;
import net.minecraft.world.level.block.state.BlockBehaviour;
import net.minecraft.world.level.material.MapColor;

public final class VoxelHavenRegistry {
    public static final RegistrySupplier<WaystoneBlock> WAYSTONE_BLOCK = PlatformServices.REGISTRY.registerBlock(
            "waystone",
            () -> new WaystoneBlock(BlockBehaviour.Properties.of()
                    .mapColor(MapColor.STONE)
                    .strength(3.5f, 12.0f)
                    .sound(SoundType.DEEPSLATE_TILES)
                    .lightLevel(state -> 7)
                    .requiresCorrectToolForDrops())
    );

    public static final RegistrySupplier<StarCrystalOreBlock> STAR_CRYSTAL_ORE = PlatformServices.REGISTRY.registerBlock(
            "star_crystal_ore",
            () -> new StarCrystalOreBlock(BlockBehaviour.Properties.of()
                    .mapColor(MapColor.COLOR_CYAN)
                    .strength(4.0f, 6.0f)
                    .sound(SoundType.AMETHYST_CLUSTER)
                    .lightLevel(state -> 9)
                    .requiresCorrectToolForDrops())
    );

    public static final RegistrySupplier<Item> WAYSTONE_ITEM = PlatformServices.REGISTRY.registerItem(
            "waystone",
            () -> new BlockItem(WAYSTONE_BLOCK.get(), new Item.Properties().rarity(Rarity.RARE))
    );

    public static final RegistrySupplier<Item> STAR_CRYSTAL_ORE_ITEM = PlatformServices.REGISTRY.registerItem(
            "star_crystal_ore",
            () -> new BlockItem(STAR_CRYSTAL_ORE.get(), new Item.Properties().rarity(Rarity.UNCOMMON))
    );

    public static final RegistrySupplier<ReturnCompassItem> RETURN_COMPASS = PlatformServices.REGISTRY.registerItem(
            "return_compass",
            () -> new ReturnCompassItem(new Item.Properties().stacksTo(1).rarity(Rarity.RARE))
    );

    public static final RegistrySupplier<StarShardItem> STAR_SHARD = PlatformServices.REGISTRY.registerItem(
            "star_shard",
            () -> new StarShardItem(new Item.Properties().stacksTo(64).rarity(Rarity.UNCOMMON))
    );

    public static final RegistrySupplier<StarlightPickaxeItem> STARLIGHT_PICKAXE = PlatformServices.REGISTRY.registerItem(
            "starlight_pickaxe",
            () -> new StarlightPickaxeItem(new Item.Properties().rarity(Rarity.EPIC).fireResistant())
    );

    public static final RegistrySupplier<CreativeModeTab> CREATIVE_TAB = PlatformServices.REGISTRY.registerCreativeTab(
            "voxelhaven_tab",
            () -> CreativeModeTab.builder(CreativeModeTab.Row.TOP, 0)
                    .title(Component.translatable("itemGroup.voxelhaven.main"))
                    .icon(() -> new ItemStack(RETURN_COMPASS.get()))
                    .displayItems((params, output) -> {
                        output.accept(WAYSTONE_ITEM.get());
                        output.accept(STAR_CRYSTAL_ORE_ITEM.get());
                        output.accept(RETURN_COMPASS.get());
                        output.accept(STAR_SHARD.get());
                        output.accept(STARLIGHT_PICKAXE.get());
                    })
                    .build()
    );

    private VoxelHavenRegistry() {
    }

    public static void init() {
        // Trigger static field initialization
    }
}
