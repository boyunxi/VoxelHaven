package com.voxelhaven.gameplay;

import net.minecraft.util.valueproviders.UniformInt;
import net.minecraft.world.level.block.DropExperienceBlock;

public class StarCrystalOreBlock extends DropExperienceBlock {
    public StarCrystalOreBlock(Properties properties) {
        super(UniformInt.of(3, 7), properties);
    }
}
