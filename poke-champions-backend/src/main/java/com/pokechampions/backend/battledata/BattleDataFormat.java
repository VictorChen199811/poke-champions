package com.pokechampions.backend.battledata;

import com.pokechampions.backend.opgg.OpggBattleMode;

/** Battle Data API 的對戰格式，對應本站排位快照的 battleMode。 */
public enum BattleDataFormat {
    SINGLES("Singles", OpggBattleMode.SINGLE),
    DOUBLES("Doubles", OpggBattleMode.DOUBLE);

    private final String apiValue;
    private final OpggBattleMode battleMode;

    BattleDataFormat(String apiValue, OpggBattleMode battleMode) {
        this.apiValue = apiValue;
        this.battleMode = battleMode;
    }

    public String apiValue() {
        return apiValue;
    }

    public OpggBattleMode battleMode() {
        return battleMode;
    }
}
