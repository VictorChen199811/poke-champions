package com.pokechampions.backend.opgg;

/**
 * OP.GG 對戰模式。Tier 頁以 {@code _opbt} cookie 區分。
 */
public enum OpggBattleMode {
    SINGLE("single", "sb"),
    DOUBLE("double", "db");

    private final String apiValue;
    private final String cookieValue;

    OpggBattleMode(String apiValue, String cookieValue) {
        this.apiValue = apiValue;
        this.cookieValue = cookieValue;
    }

    public String apiValue() {
        return apiValue;
    }

    public String cookieValue() {
        return cookieValue;
    }

    public static OpggBattleMode from(String raw) {
        if (raw == null || raw.isBlank()) {
            return DOUBLE;
        }
        String v = raw.trim().toLowerCase();
        if (v.startsWith("single") || "sb".equals(v) || "s".equals(v)) {
            return SINGLE;
        }
        return DOUBLE;
    }
}
