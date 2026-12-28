package com.pokechampions.backend.util;

import java.util.Set;

/**
 * 性格名稱 → 前端 {@code NATURE_DEFS} 使用的 id。
 */
public final class NatureSlug {

    /** 無補正性格；前端只用 serious 代表 */
    public static final String NEUTRAL = "serious";

    /** 與前端 pokemonNatures.js 的 NATURE_DEFS 一致 */
    private static final Set<String> SUPPORTED = Set.of(
            NEUTRAL,
            "lonely", "adamant", "naughty", "brave",
            "bold", "impish", "lax", "relaxed",
            "modest", "mild", "rash", "quiet",
            "calm", "gentle", "careful", "sassy",
            "timid", "hasty", "jolly", "naive");

    private NatureSlug() {
    }

    /** 沒有提供、無補正（hardy、docile、bashful、quirky）或無法辨識時回傳 {@link #NEUTRAL} */
    public static String fromName(String name) {
        String slug = RosterSlugUtils.toSlug(name);
        return slug != null && SUPPORTED.contains(slug) ? slug : NEUTRAL;
    }
}
