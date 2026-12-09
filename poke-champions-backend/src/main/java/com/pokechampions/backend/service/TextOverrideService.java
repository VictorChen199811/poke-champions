package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.repository.AbilityRepository;
import com.pokechampions.backend.repository.MoveRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.InputStream;
import java.util.Iterator;
import java.util.Map;
import java.util.Objects;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * 套用人工校訂的特性/招式文字（{@code data/text-overrides.json}）。
 *
 * <p>PokeAPI 的中日文說明多為遊戲圖鑑原文（例如「ＨＰ減少的時候，火屬性的招式威力會提高」），
 * 沒有具體數值；部分特性與招式在 PokeAPI / Game8 也缺資料。這份檔案以 Showdown champions mod 的機制為準，
 * 提供三語的數值化說明，並補齊缺漏的名稱。
 *
 * <p>只覆寫檔案中有列出的欄位，且值相同時不寫入，可重複執行。
 */
@Service
public class TextOverrideService {

    private static final Logger log = LoggerFactory.getLogger(TextOverrideService.class);
    static final String RESOURCE = "data/text-overrides.json";

    private final AbilityRepository abilityRepository;
    private final MoveRepository moveRepository;
    private final ObjectMapper mapper;

    public TextOverrideService(AbilityRepository abilityRepository,
                               MoveRepository moveRepository,
                               ObjectMapper mapper) {
        this.abilityRepository = abilityRepository;
        this.moveRepository = moveRepository;
        this.mapper = mapper;
    }

    @Transactional
    public Report applyAll() {
        JsonNode root = load();
        int abilities = applyAbilities(root.path("abilities"));
        int moves = applyMoves(root.path("moves"));
        log.info("TextOverrideService: 更新特性 {} 筆、招式 {} 筆", abilities, moves);
        return new Report(abilities, moves);
    }

    @Transactional
    public int applyAbilityOverrides() {
        return applyAbilities(load().path("abilities"));
    }

    private int applyAbilities(JsonNode node) {
        int updated = 0;
        for (Iterator<Map.Entry<String, JsonNode>> it = node.fields(); it.hasNext(); ) {
            Map.Entry<String, JsonNode> e = it.next();
            Ability ability = abilityRepository.findByName(e.getKey()).orElse(null);
            if (ability == null) continue;
            JsonNode v = e.getValue();
            boolean changed = false;
            changed |= set(v, "chineseName", ability::getChineseName, ability::setChineseName);
            changed |= set(v, "japaneseName", ability::getJapaneseName, ability::setJapaneseName);
            changed |= set(v, "description", ability::getDescription, ability::setDescription);
            changed |= set(v, "chineseDescription", ability::getChineseDescription, ability::setChineseDescription);
            changed |= set(v, "japaneseDescription", ability::getJapaneseDescription, ability::setJapaneseDescription);
            if (changed) {
                abilityRepository.save(ability);
                updated++;
            }
        }
        return updated;
    }

    private int applyMoves(JsonNode node) {
        int updated = 0;
        for (Iterator<Map.Entry<String, JsonNode>> it = node.fields(); it.hasNext(); ) {
            Map.Entry<String, JsonNode> e = it.next();
            Move move = moveRepository.findByName(e.getKey()).orElse(null);
            if (move == null) continue;
            JsonNode v = e.getValue();
            boolean changed = false;
            changed |= set(v, "chineseName", move::getChineseName, move::setChineseName);
            changed |= set(v, "japaneseName", move::getJapaneseName, move::setJapaneseName);
            changed |= set(v, "description", move::getDescription, move::setDescription);
            changed |= set(v, "chineseDescription", move::getChineseDescription, move::setChineseDescription);
            changed |= set(v, "japaneseDescription", move::getJapaneseDescription, move::setJapaneseDescription);
            if (changed) {
                moveRepository.save(move);
                updated++;
            }
        }
        return updated;
    }

    private static boolean set(JsonNode v, String field, Supplier<String> getter, Consumer<String> setter) {
        JsonNode n = v.get(field);
        if (n == null || !n.isTextual() || n.asText().isBlank()) return false;
        String value = n.asText();
        if (Objects.equals(getter.get(), value)) return false;
        setter.accept(value);
        return true;
    }

    JsonNode load() {
        try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
            return mapper.readTree(in);
        } catch (IOException e) {
            throw new IllegalStateException("無法讀取 " + RESOURCE, e);
        }
    }

    public record Report(int abilities, int moves) {}
}
