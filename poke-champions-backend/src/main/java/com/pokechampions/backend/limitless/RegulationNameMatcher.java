package com.pokechampions.backend.limitless;

import java.text.Normalizer;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 判斷「Limitless 標成舊格式或 CUSTOM 的賽事」實際上是不是某個新規則（例如 Reg M-D）的賽事。
 *
 * <p>Limitless 新增格式往往晚於遊戲官方換規則，期間主辦方只能選舊格式（如 M-C）或 CUSTOM，
 * 再把真正的規則寫在賽事名稱裡（"Reg M-D"、"Champions-MD"、"REG MD TOUR"…）。
 */
public final class RegulationNameMatcher {

    /** Limitless 自訂規則賽事的格式代碼。 */
    public static final String CUSTOM = "CUSTOM";

    /**
     * 名稱裡的規則代碼：M-D、M D、MD、Reg M-D、Regulation MD…
     * 前後不可緊接英數字，避免誤判 "TM43"、"Mega" 等字；M 與字母須大寫，避免 "I'm a" 之類的句子。
     */
    private static final Pattern REGULATION_CODE = Pattern.compile(
            "(?<![A-Za-z0-9])(?:(?i:reg(?:ulation)?)\\.?\\s*)?M\\s?[-_.]?\\s?([A-Z])(?![A-Za-z0-9])");

    private RegulationNameMatcher() {
    }

    /** 名稱中出現的所有規則代碼，正規化為 "M-X"。 */
    public static Set<String> regulationCodesIn(String name) {
        Set<String> out = new LinkedHashSet<>();
        if (name == null || name.isBlank()) {
            return out;
        }
        // NFKC：把 𝗠-𝐃 這類數學粗體字轉回一般 ASCII
        Matcher m = REGULATION_CODE.matcher(Normalizer.normalize(name, Normalizer.Form.NFKC));
        while (m.find()) {
            out.add("M-" + m.group(1));
        }
        return out;
    }

    /**
     * 一場從 {@code sourceFormat} 列表抓到的賽事，是否應視為 {@code targetFormat} 賽事。
     *
     * <ol>
     *   <li>早於新規則開始日（或無日期）→ 否</li>
     *   <li>名稱寫了目標規則 → 是</li>
     *   <li>名稱寫了其他規則 → 否</li>
     *   <li>名稱沒寫規則：來源是舊的正式格式（標籤只是沒更新）→ 是；來源是 CUSTOM（自訂規則）→ 否</li>
     * </ol>
     */
    public static boolean belongsToTarget(String targetFormat, String sourceFormat,
                                          String name, Instant date, Instant since) {
        if (date == null || (since != null && date.isBefore(since))) {
            return false;
        }
        Set<String> codes = regulationCodesIn(name);
        String target = targetFormat == null ? "" : targetFormat.toUpperCase(Locale.ROOT);
        if (codes.contains(target)) {
            return true;
        }
        if (!codes.isEmpty()) {
            return false;
        }
        return !CUSTOM.equalsIgnoreCase(sourceFormat);
    }
}
