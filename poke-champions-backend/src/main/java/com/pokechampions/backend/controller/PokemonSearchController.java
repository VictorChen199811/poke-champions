package com.pokechampions.backend.controller;

import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.repository.AbilityRepository;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/roster")
public class PokemonSearchController {
    private final PokemonMoveRepository pokemonMoves;
    private final PokemonAbilityRepository pokemonAbilities;
    private final AbilityRepository abilities;

    public PokemonSearchController(PokemonMoveRepository pokemonMoves,
                                   PokemonAbilityRepository pokemonAbilities,
                                   AbilityRepository abilities) {
        this.pokemonMoves = pokemonMoves;
        this.pokemonAbilities = pokemonAbilities;
        this.abilities = abilities;
    }

    public record SearchOption(String name, String displayName, String chineseName, String japaneseName) {
        static SearchOption fromMove(Move move) {
            return new SearchOption(move.getName(), move.getDisplayName(), move.getChineseName(), move.getJapaneseName());
        }

        static SearchOption fromAbility(Ability ability) {
            return new SearchOption(ability.getName(), ability.getDisplayName(), ability.getChineseName(), ability.getJapaneseName());
        }
    }

    @Operation(summary = "進階搜尋選項", description = "只回傳有寶可夢關聯的招式與特性名稱，不載入描述全文。")
    @GetMapping("/pokemon/search-options")
    public Map<String, List<SearchOption>> searchOptions() {
        return Map.of(
                "moves", pokemonMoves.findLearnableMoves().stream().map(SearchOption::fromMove).toList(),
                "abilities", pokemonAbilities.findAvailableAbilities().stream().map(SearchOption::fromAbility).toList()
        );
    }

    @Operation(summary = "擁有某特性的寶可夢", description = "依特性 slug 回傳有此一般或隱藏特性的寶可夢識別碼。")
    @GetMapping("/abilities/{name}/pokemon")
    public ResponseEntity<List<String>> abilityPokemon(@PathVariable String name) {
        return abilities.findByName(name.toLowerCase(java.util.Locale.ROOT))
                .map(ability -> ResponseEntity.ok(pokemonAbilities.findPokemonApiNamesByAbilityName(ability.getName())))
                .orElse(ResponseEntity.notFound().build());
    }
}
