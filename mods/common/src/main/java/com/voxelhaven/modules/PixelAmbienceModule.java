package com.voxelhaven.modules;

public class PixelAmbienceModule implements IVoxelModule {
    @Override
    public String id() {
        return "pixel_ambience";
    }

    @Override
    public String displayName() {
        return "像素血条与沉浸提示";
    }

    @Override
    public String description() {
        return "准星生物复古像素血条、工具低耐久警示与昼夜 HUD 指示器";
    }
}
