package com.pokechampions.backend.util;

/**
 * 與 {@code MoveSyncService} / {@code ItemSyncService} 一致：將顯示名稱轉為資料庫 slug（moves.name、held_items.name）。
 */
public final class RosterSlugUtils {

    private RosterSlugUtils() {
    }

    public static String toSlug(String displayName) {
        if (displayName == null) {
            return null;
        }
        return displayName
                .toLowerCase()
                .replaceAll("[''']", "")
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-|-$", "");
    }
}
