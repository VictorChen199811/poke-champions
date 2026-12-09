package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonAbility;
import com.pokechampions.backend.repository.AbilityRepository;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * 補上資料庫漏掉的寶可夢特性連結（{@code data/ability-links.json}）。
 *
 * <p>先前的同步只會連結資料庫裡已存在的特性，因此像轟擂金剛猩的青草製造者這類
 * 從未建立過的特性整筆被略過。這裡依檔案內容建立缺少的特性並新增連結；
 * 已有相同特性的連結就跳過，只新增不刪除，可重複執行。
 */
@Service
public class AbilityLinkService {

    private static final Logger log = LoggerFactory.getLogger(AbilityLinkService.class);
    static final String RESOURCE = "data/ability-links.json";

    private final PokemonRepository pokemonRepository;
    private final AbilityRepository abilityRepository;
    private final PokemonAbilityRepository pokemonAbilityRepository;
    private final ObjectMapper mapper;

    public AbilityLinkService(PokemonRepository pokemonRepository,
                              AbilityRepository abilityRepository,
                              PokemonAbilityRepository pokemonAbilityRepository,
                              ObjectMapper mapper) {
        this.pokemonRepository = pokemonRepository;
        this.abilityRepository = abilityRepository;
        this.pokemonAbilityRepository = pokemonAbilityRepository;
        this.mapper = mapper;
    }

    @Transactional
    public int applyAll() {
        int added = 0;
        JsonNode pokemonNode = load().path("pokemon");
        for (Iterator<Map.Entry<String, JsonNode>> it = pokemonNode.fields(); it.hasNext(); ) {
            Map.Entry<String, JsonNode> e = it.next();
            Pokemon pokemon = pokemonRepository.findByApiName(e.getKey()).orElse(null);
            if (pokemon == null) continue;
            List<PokemonAbility> existing = new ArrayList<>(pokemonAbilityRepository.findByPokemon(pokemon));
            for (JsonNode link : e.getValue()) {
                String name = link.path("ability").asText();
                if (name.isBlank()) continue;
                boolean linked = existing.stream().anyMatch(pa -> name.equals(pa.getAbility().getName()));
                if (linked) continue;
                String displayName = link.path("displayName").asText(name);
                Ability ability = abilityRepository.findByName(name)
                        .orElseGet(() -> abilityRepository.save(new Ability(name, displayName)));
                PokemonAbility pa = pokemonAbilityRepository.save(new PokemonAbility(
                        pokemon, ability, link.path("slot").asInt(3), link.path("hidden").asBoolean(false)));
                existing.add(pa);
                added++;
            }
        }
        log.info("AbilityLinkService: 新增特性連結 {} 筆", added);
        return added;
    }

    JsonNode load() {
        try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
            return mapper.readTree(in);
        } catch (IOException e) {
            throw new IllegalStateException("無法讀取 " + RESOURCE, e);
        }
    }
}
