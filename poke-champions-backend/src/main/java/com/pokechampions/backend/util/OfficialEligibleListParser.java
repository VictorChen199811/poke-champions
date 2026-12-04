package com.pokechampions.backend.util;

import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.util.ArrayList;
import java.util.List;

/**
 * 解析 Pokémon Champions 官方 web-view 的「可使用招式／持有物」名單頁（{lang}/waza.html、{lang}/item.html）。
 * 頁面結構為 {@code <div class="grid"><p>・名稱</p>...</div>}，en / tc / ja 三語版本順序一致。
 */
public final class OfficialEligibleListParser {

    private OfficialEligibleListParser() {
    }

    public static List<String> parseNames(Document doc) {
        List<String> names = new ArrayList<>();
        for (Element p : doc.select("div.grid > p")) {
            // 官方英文名使用彎引號（King’s Shield），統一為直引號以對上既有 slug 與顯示名稱
            String name = p.text().replaceFirst("^[・•]\\s*", "")
                    .replace('\u2019', '\'').replace('\u2018', '\'')
                    .trim();
            if (!name.isEmpty()) {
                names.add(name);
            }
        }
        return names;
    }

    /** 三語名單依位置配對；筆數不一致時拋出例外，避免錯位寫入。 */
    public static List<LocalizedName> zip(List<String> en, List<String> tc, List<String> ja) {
        if (en.isEmpty() || en.size() != tc.size() || en.size() != ja.size()) {
            throw new IllegalStateException("官方名單三語筆數不一致: en=" + en.size()
                    + ", tc=" + tc.size() + ", ja=" + ja.size());
        }
        List<LocalizedName> result = new ArrayList<>(en.size());
        for (int i = 0; i < en.size(); i++) {
            result.add(new LocalizedName(en.get(i), tc.get(i), ja.get(i)));
        }
        return result;
    }

    public record LocalizedName(String en, String tc, String ja) {
        public String slug() {
            return RosterSlugUtils.toSlug(en);
        }
    }
}
