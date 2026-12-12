package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.util.RosterDtoMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * 一次回傳全部寶可夢的防禦相性、可學招式與特性（{@code GET /api/roster/pokemon/details}）。
 *
 * <p>前端建置時要為每隻寶可夢預渲染詳情頁；逐隻呼叫 matchup／moves／abilities 會是上千個請求，
 * 這裡改成固定幾次查詢。招式與特性的完整欄位各只在字典出現一次，每隻寶可夢只列 slug 與關聯欄位，
 * 回應才不會因為同一招重複數百次而過大。</p>
 */
@Service
public class PokemonDetailsBatchService {

    private final PokemonRepository pokemonRepository;
    private final PokemonMoveRepository pokemonMoveRepository;
    private final PokemonAbilityRepository pokemonAbilityRepository;
    private final TypeMatchupService typeMatchupService;

    public PokemonDetailsBatchService(PokemonRepository pokemonRepository,
                                      PokemonMoveRepository pokemonMoveRepository,
                                      PokemonAbilityRepository pokemonAbilityRepository,
                                      TypeMatchupService typeMatchupService) {
        this.pokemonRepository = pokemonRepository;
        this.pokemonMoveRepository = pokemonMoveRepository;
        this.pokemonAbilityRepository = pokemonAbilityRepository;
        this.typeMatchupService = typeMatchupService;
    }

    @Transactional(readOnly = true)
    public Batch loadAll() {
        List<Pokemon> roster = pokemonRepository.findAllByOrderByFormId();
        List<TypeMatchupService.DefensiveProfile> profiles = typeMatchupService.getDefensiveProfiles(roster);

        Map<Long, List<MoveLink>> movesByPokemon = new HashMap<>();
        for (Object[] row : pokemonMoveRepository.findAllLearnableMoveRows()) {
            movesByPokemon.computeIfAbsent((Long) row[0], id -> new ArrayList<>())
                    .add(new MoveLink((String) row[1], String.valueOf(row[2]), (Boolean) row[3]));
        }

        Map<Long, List<AbilityLink>> abilitiesByPokemon = new HashMap<>();
        for (Object[] row : pokemonAbilityRepository.findAllPokemonAbilityRows()) {
            abilitiesByPokemon.computeIfAbsent((Long) row[0], id -> new ArrayList<>())
                    .add(new AbilityLink((String) row[1], ((Number) row[2]).intValue(), (Boolean) row[3]));
        }

        // 與 /pokemon/{apiName}/... 相同，以 apiName 為鍵；同名時保留排序在前的那一筆
        Map<String, Entry> pokemon = new LinkedHashMap<>();
        for (int i = 0; i < roster.size(); i++) {
            Pokemon p = roster.get(i);
            pokemon.putIfAbsent(p.getApiName(), new Entry(
                    profiles.get(i),
                    movesByPokemon.getOrDefault(p.getId(), List.of()),
                    abilitiesByPokemon.getOrDefault(p.getId(), List.of())));
        }

        Map<String, Map<String, Object>> moves = new TreeMap<>();
        for (Move move : pokemonMoveRepository.findLearnableMoves()) {
            moves.put(move.getName(), RosterDtoMapper.move(move));
        }
        Map<String, Map<String, Object>> abilities = new TreeMap<>();
        for (Ability ability : pokemonAbilityRepository.findAvailableAbilities()) {
            abilities.put(ability.getName(), RosterDtoMapper.ability(ability));
        }

        return new Batch(moves, abilities, pokemon);
    }

    /**
     * @param moves     招式字典（slug → 招式欄位）
     * @param abilities 特性字典（slug → 特性欄位）
     * @param pokemon   apiName → 該寶可夢的相性與關聯
     */
    public record Batch(Map<String, Map<String, Object>> moves,
                        Map<String, Map<String, Object>> abilities,
                        Map<String, Entry> pokemon) {}

    public record Entry(TypeMatchupService.DefensiveProfile matchup,
                        List<MoveLink> moves,
                        List<AbilityLink> abilities) {}

    /** 對應 moves 字典的 slug，加上這隻寶可夢學這招的來源與驗證狀態 */
    public record MoveLink(String name, String source, boolean verified) {}

    /** 對應 abilities 字典的 slug，加上特性欄位與是否為隱藏特性 */
    public record AbilityLink(String name, int slot, boolean hidden) {}
}
