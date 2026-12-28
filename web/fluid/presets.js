// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// FLUID v4: soft-body motion for a painted area of the picture.
export const PRESETS = [
    {
        id: 'soft',
        name: 'SOFT',
        note: '大きな一波で、ゆっくり戻る',
        settings: {
            intensity: 50,
            speed: 44,
            elasticity: 90,
            settling: 8,
            cohesion: 8,
            variation: 5,
            gravityDirection: 'down',
            gravityStrength: 1,
            inputStrength: 82,
            bounce: 28,
            maxStretch: 100,
            autoPeriodMs: 1375,
            autoMotion: 'sway',
            dragMode: 'whole'
        }
    },
    {
        id: 'spring',
        name: 'SPRING',
        note: '弾んで、輪郭を保つ',
        settings: {
            intensity: 50,
            speed: 58,
            elasticity: 55,
            settling: 20,
            cohesion: 50,
            variation: 0,
            gravityDirection: 'down',
            gravityStrength: 0.8,
            inputStrength: 72,
            bounce: 95,
            maxStretch: 85,
            autoPeriodMs: 1000,
            autoMotion: 'bounce',
            dragMode: 'local'
        }
    },
    {
        id: 'flutter',
        name: 'FLUTTER',
        note: '小さく、素早く揺れる',
        settings: {
            intensity: 38,
            speed: 82,
            elasticity: 70,
            settling: 30,
            cohesion: 50,
            variation: 30,
            gravityDirection: 'down',
            gravityStrength: 0.9,
            inputStrength: 55,
            bounce: 88,
            maxStretch: 40,
            autoPeriodMs: 625,
            autoMotion: 'sway',
            dragMode: 'whole'
        }
    },
    {
        id: 'float',
        name: 'FLOAT',
        note: '柔らかさを残して漂う',
        settings: {
            intensity: 46,
            speed: 18,
            elasticity: 100,
            settling: 0,
            cohesion: 0,
            variation: 50,
            gravityDirection: 'none',
            gravityStrength: 0,
            inputStrength: 46,
            bounce: 15,
            maxStretch: 100,
            autoPeriodMs: 1800,
            autoMotion: 'orbit',
            dragMode: 'whole'
        }
    }
];
export const DEFAULT_SETTINGS = {
    ...PRESETS[0].settings
};
export function presetById(id) {
    return PRESETS.find((preset)=>preset.id === id) ?? PRESETS[0];
}
