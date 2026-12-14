package com.pokechampions.backend.util;

import com.pokechampions.backend.entity.Pokemon;

/**
 * 與前端 {@code limitlessSpeciesIdFromPokemon} 對齊，產生 Limitless decklist 物種 id。
 */
public final class LimitlessSpeciesSlug {

    private LimitlessSpeciesSlug() {
    }

    /**
     * Limitless／Showdown 的性別形態用短後綴（indeedee-f、meowstic-f、basculegion-f、oinkologne-f），
     * 本站 apiName 用 -female / -male。回傳展開後的 slug；不是短後綴時回傳 null。
     */
    public static String expandGenderSuffix(String slug) {
        if (slug == null) {
            return null;
        }
        if (slug.endsWith("-f")) {
            return slug.substring(0, slug.length() - 2) + "-female";
        }
        if (slug.endsWith("-m")) {
            return slug.substring(0, slug.length() - 2) + "-male";
        }
        return null;
    }

    public static String fromPokemon(Pokemon p) {
        if (p == null || p.getApiName() == null || p.getApiName().isBlank()) {
            return "";
        }
        String slug = p.getApiName().toLowerCase().replace("_", "-");
        if (!p.isMega()) {
            return slug;
        }
        // apiName 本身已含 -mega / -mega-x / -mega-y 時直接回傳，避免重複附加 -mega
        if (slug.contains("-mega")) {
            return slug;
        }
        String formSuffix = "";
        if (p.getFormId() != null && p.getFormId().contains("-")) {
            String[] parts = p.getFormId().split("-");
            if (parts.length > 1) {
                formSuffix = parts[1];
            }
        }
        if ("charizard".equals(slug)) {
            if ("002".equals(formSuffix)) {
                return "charizard-mega-x";
            }
            if ("003".equals(formSuffix)) {
                return "charizard-mega-y";
            }
            return "charizard-mega-x";
        }
        if ("mewtwo".equals(slug)) {
            if ("001".equals(formSuffix)) {
                return "mewtwo-mega-x";
            }
            if ("002".equals(formSuffix)) {
                return "mewtwo-mega-y";
            }
            return "mewtwo-mega-x";
        }
        return slug + "-mega";
    }
}
