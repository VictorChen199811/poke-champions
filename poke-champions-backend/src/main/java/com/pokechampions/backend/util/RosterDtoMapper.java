package com.pokechampions.backend.util;

import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.PokemonAbility;
import com.pokechampions.backend.entity.PokemonMove;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 寶可夢可學招式／特性的 API 輸出格式。
 * 前端組隊建構器把這些物件原樣存進隊伍快照，所以 roster API 與賽事隊伍匯入必須共用同一份格式。
 */
public final class RosterDtoMapper {

    private RosterDtoMapper() {
    }

    /** {@code GET /api/roster/pokemon/{apiName}/moves} 的單筆格式 */
    public static Map<String, Object> learnableMove(PokemonMove pm) {
        Map<String, Object> m = new LinkedHashMap<>();
        Move move = pm.getMove();
        m.put("name", move.getName());
        m.put("displayName", move.getDisplayName());
        m.put("chineseName", move.getChineseName());
        m.put("japaneseName", move.getJapaneseName());
        m.put("type", move.getType().getName());
        m.put("typeChinese", move.getType().getChineseName());
        m.put("typeJapanese", move.getType().getJapaneseName());
        m.put("category", move.getCategory().name());
        m.put("power", move.getPower());
        m.put("accuracy", move.getAccuracy());
        m.put("pp", move.getPp());
        m.put("description", move.getDescription());
        m.put("chineseDescription", move.getChineseDescription());
        m.put("japaneseDescription", move.getJapaneseDescription());
        m.put("source", pm.getSource().name());
        m.put("verified", pm.isVerified());
        return m;
    }

    /** {@code GET /api/roster/pokemon/{apiName}/abilities} 的單筆格式 */
    public static Map<String, Object> pokemonAbility(PokemonAbility pa) {
        Map<String, Object> m = new LinkedHashMap<>();
        Ability a = pa.getAbility();
        m.put("name", a.getName());
        m.put("displayName", a.getDisplayName());
        m.put("chineseName", a.getChineseName());
        m.put("japaneseName", a.getJapaneseName());
        m.put("description", a.getDescription());
        m.put("chineseDescription", a.getChineseDescription());
        m.put("japaneseDescription", a.getJapaneseDescription());
        m.put("slot", pa.getSlot());
        m.put("hidden", pa.isHidden());
        return m;
    }
}
