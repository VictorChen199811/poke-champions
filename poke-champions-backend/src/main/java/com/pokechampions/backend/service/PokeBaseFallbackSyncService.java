package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonAbility;
import com.pokechampions.backend.entity.PokemonMove;
import com.pokechampions.backend.repository.AbilityRepository;
import com.pokechampions.backend.repository.MoveRepository;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.util.RosterSlugUtils;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Game8 未收錄 Champions 新增寶可夢時的招式、特性備援來源。
 * 此來源的招式關聯一律標記為未驗證，待 Game8/官方資料覆寫。
 */
@Service
public class PokeBaseFallbackSyncService {

    private static final String POKEBASE_URL = "https://pokebase.app/pokemon-champions/pokemon/";

    private final MoveRepository moveRepository;
    private final PokemonRepository pokemonRepository;
    private final PokemonMoveRepository pokemonMoveRepository;
    private final AbilityRepository abilityRepository;
    private final PokemonAbilityRepository pokemonAbilityRepository;

    public PokeBaseFallbackSyncService(MoveRepository moveRepository,
                                       PokemonRepository pokemonRepository,
                                       PokemonMoveRepository pokemonMoveRepository,
                                       AbilityRepository abilityRepository,
                                       PokemonAbilityRepository pokemonAbilityRepository) {
        this.moveRepository = moveRepository;
        this.pokemonRepository = pokemonRepository;
        this.pokemonMoveRepository = pokemonMoveRepository;
        this.abilityRepository = abilityRepository;
        this.pokemonAbilityRepository = pokemonAbilityRepository;
    }

    @Transactional
    public SyncReport syncMissingData(List<Pokemon> pokemon) {
        return syncMissingData(pokemon, true);
    }

    @Transactional
    public SyncReport syncMissingData(List<Pokemon> pokemon, boolean includeAbilities) {
        int processed = 0, moveLinks = 0, abilityLinks = 0, failed = 0;
        List<String> unavailable = new ArrayList<>();

        for (Pokemon entry : pokemon) {
            try {
                Document document = Jsoup.connect(POKEBASE_URL + entry.getApiName())
                        .timeout(15_000)
                        .userAgent("Mozilla/5.0 (PokéChampions-Backend)")
                        .get();
                moveLinks += syncMoves(entry, document);
                if (includeAbilities) abilityLinks += syncAbilities(entry, document);
                processed++;
            } catch (IOException e) {
                unavailable.add(entry.getApiName());
                failed++;
            }
        }
        return new SyncReport(processed, moveLinks, abilityLinks, failed, unavailable);
    }

    private int syncMoves(Pokemon pokemon, Document document) {
        int linked = 0;
        Set<String> moveSlugs = new LinkedHashSet<>();
        for (Element moveLink : document.select("a[href^=/pokemon-champions/moves/]")) {
            String href = moveLink.attr("href");
            moveSlugs.add(href.substring(href.lastIndexOf('/') + 1));
        }
        for (String slug : moveSlugs) {
            var move = moveRepository.findByName(slug);
            if (move.isPresent() && pokemonMoveRepository.findByPokemonAndMove(pokemon, move.get()).isEmpty()) {
                pokemonMoveRepository.save(new PokemonMove(pokemon, move.get(), Move.MoveSource.COMMUNITY, false));
                linked++;
            }
        }
        return linked;
    }

    /** 將已知基礎形態的招式補給相同學習池的形態，保留未驗證標記。 */
    @Transactional
    public int inheritMoves(String sourceApiName, String targetApiName) {
        Pokemon source = pokemonRepository.findByApiName(sourceApiName)
                .orElseThrow(() -> new IllegalArgumentException("Source Pokémon not found: " + sourceApiName));
        Pokemon target = pokemonRepository.findByApiName(targetApiName)
                .orElseThrow(() -> new IllegalArgumentException("Target Pokémon not found: " + targetApiName));
        List<PokemonMove> sourceLinks = pokemonMoveRepository.findByPokemon(source);
        if (sourceLinks.isEmpty()) {
            throw new IllegalArgumentException("Source Pokémon has no moves: " + sourceApiName);
        }
        int linked = 0;
        for (PokemonMove sourceLink : sourceLinks) {
            Move move = sourceLink.getMove();
            if (pokemonMoveRepository.findByPokemonAndMove(target, move).isEmpty()) {
                pokemonMoveRepository.save(new PokemonMove(target, move, Move.MoveSource.COMMUNITY, false));
                linked++;
            }
        }
        return linked;
    }

    private int syncAbilities(Pokemon pokemon, Document document) {
        Element heading = document.selectFirst("h2:matchesOwn((?i)Abilities)");
        if (heading == null) return 0;
        Set<String> existingSlugs = new LinkedHashSet<>();
        for (PokemonAbility existing : pokemonAbilityRepository.findByPokemon(pokemon)) {
            existingSlugs.add(existing.getAbility().getName());
        }
        int slot = existingSlugs.size() + 1;
        for (Element abilityElement : heading.parent().select("div[aria-label]")) {
            String displayName = abilityElement.attr("aria-label").trim();
            if (displayName.isEmpty()) continue;
            String slug = RosterSlugUtils.toSlug(displayName);
            if (existingSlugs.contains(slug)) continue;
            Ability ability = abilityRepository.findByName(slug)
                    .orElseGet(() -> abilityRepository.save(new Ability(slug, displayName)));
            pokemonAbilityRepository.save(new PokemonAbility(pokemon, ability, slot++, false));
            existingSlugs.add(slug);
        }
        return slot - 1;
    }

    public record SyncReport(int processed, int moveLinks, int abilityLinks,
                             int failed, List<String> unavailable) {}
}
