package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonType;
import com.pokechampions.backend.entity.PokemonTypeSlot;
import com.pokechampions.backend.entity.TypeEffectiveness;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.PokemonTypeRepository;
import com.pokechampions.backend.repository.TypeEffectivenessRepository;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.function.ToDoubleBiFunction;

@Service
public class TypeMatchupService {

    private final PokemonTypeRepository typeRepository;
    private final TypeEffectivenessRepository effectivenessRepository;
    private final PokemonRepository pokemonRepository;

    public TypeMatchupService(PokemonTypeRepository typeRepository,
                              TypeEffectivenessRepository effectivenessRepository,
                              PokemonRepository pokemonRepository) {
        this.typeRepository = typeRepository;
        this.effectivenessRepository = effectivenessRepository;
        this.pokemonRepository = pokemonRepository;
    }

    /**
     * 計算某攻擊屬性對某防禦寶可夢的實際倍率（考慮雙屬性）。
     * 例：Rock → Charizard(Fire/Flying) = 2.0 × 2.0 = 4.0
     */
    public double calculateMultiplier(PokemonType attackingType, List<PokemonType> defendingTypes) {
        double multiplier = 1.0;
        for (PokemonType defType : defendingTypes) {
            multiplier *= getSingleTypeMultiplier(attackingType, defType);
        }
        return multiplier;
    }

    private double getSingleTypeMultiplier(PokemonType attacking, PokemonType defending) {
        return effectivenessRepository
                .findByAttackingTypeAndDefendingType(attacking, defending)
                .map(TypeEffectiveness::getMultiplier)
                .orElse(1.0);
    }

    /**
     * 取得某寶可夢的完整防禦相性表：
     * 回傳每種攻擊屬性對此寶可夢的實際倍率（含 4x, 0.25x, 0x 等複合結果）。
     */
    public DefensiveProfile getDefensiveProfile(Pokemon pokemon) {
        return buildProfile(pokemon.getApiName(), pokemon.getDisplayName(), pokemon.getChineseName(),
                defendingTypesOf(pokemon), typeRepository.findAll(), this::getSingleTypeMultiplier);
    }

    /**
     * 一次算出多隻寶可夢的防禦相性。屬性與相剋表各只查一次，
     * 給批次端點用（逐隻呼叫 {@link #getDefensiveProfile(Pokemon)} 會對每隻各查數十次資料庫）。
     * 回傳順序與傳入順序相同。
     */
    public List<DefensiveProfile> getDefensiveProfiles(Collection<Pokemon> pokemonList) {
        List<PokemonType> allTypes = typeRepository.findAll();
        Map<String, Double> table = new HashMap<>();
        for (TypeEffectiveness te : effectivenessRepository.findAll()) {
            table.put(pairKey(te.getAttackingType(), te.getDefendingType()), te.getMultiplier());
        }
        ToDoubleBiFunction<PokemonType, PokemonType> lookup =
                (attacking, defending) -> table.getOrDefault(pairKey(attacking, defending), 1.0);

        List<DefensiveProfile> profiles = new ArrayList<>(pokemonList.size());
        for (Pokemon pokemon : pokemonList) {
            profiles.add(buildProfile(pokemon.getApiName(), pokemon.getDisplayName(), pokemon.getChineseName(),
                    defendingTypesOf(pokemon), allTypes, lookup));
        }
        return profiles;
    }

    private static String pairKey(PokemonType attacking, PokemonType defending) {
        return attacking.getId() + ":" + defending.getId();
    }

    private static List<PokemonType> defendingTypesOf(Pokemon pokemon) {
        return pokemon.getTypeSlots().stream()
                .sorted(Comparator.comparingInt(PokemonTypeSlot::getSlot))
                .map(PokemonTypeSlot::getType)
                .toList();
    }

    /** 依倍率把每個攻擊屬性分到無效／4 倍弱點／弱點／一般／抵抗／4 倍抵抗 */
    private static DefensiveProfile buildProfile(String apiName, String displayName, String chineseName,
                                                 List<PokemonType> defTypes, List<PokemonType> allTypes,
                                                 ToDoubleBiFunction<PokemonType, PokemonType> singleMultiplier) {
        List<TypeMultiplier> immunities = new ArrayList<>();
        List<TypeMultiplier> quadWeaknesses = new ArrayList<>();
        List<TypeMultiplier> weaknesses = new ArrayList<>();
        List<TypeMultiplier> resistances = new ArrayList<>();
        List<TypeMultiplier> quadResistances = new ArrayList<>();
        List<TypeMultiplier> neutral = new ArrayList<>();

        for (PokemonType atkType : allTypes) {
            double mult = 1.0;
            for (PokemonType defType : defTypes) {
                mult *= singleMultiplier.applyAsDouble(atkType, defType);
            }
            TypeMultiplier tm = new TypeMultiplier(atkType.getName(), atkType.getChineseName(), mult);

            if (mult == 0.0) {
                immunities.add(tm);
            } else if (mult >= 4.0) {
                quadWeaknesses.add(tm);
            } else if (mult >= 2.0) {
                weaknesses.add(tm);
            } else if (mult <= 0.25) {
                quadResistances.add(tm);
            } else if (mult < 1.0) {
                resistances.add(tm);
            } else {
                neutral.add(tm);
            }
        }

        return new DefensiveProfile(
                apiName,
                displayName,
                chineseName,
                defTypes.stream().map(PokemonType::getName).toList(),
                defTypes.stream().map(PokemonType::getChineseName).toList(),
                immunities,
                quadWeaknesses,
                weaknesses,
                neutral,
                resistances,
                quadResistances
        );
    }

    public Optional<DefensiveProfile> getDefensiveProfile(String apiName) {
        return pokemonRepository.findByApiName(apiName)
                .map(this::getDefensiveProfile);
    }

    /**
     * 計算純屬性組合的防禦相性（不需要具體寶可夢）。
     * 例：查 Fire/Flying 的所有弱點。
     */
    public Optional<DefensiveProfile> getDefensiveProfileByTypes(String type1Name, String type2Name) {
        Optional<PokemonType> t1 = typeRepository.findByName(type1Name.toLowerCase());
        if (t1.isEmpty()) return Optional.empty();

        List<PokemonType> defTypes = new ArrayList<>();
        defTypes.add(t1.get());

        if (type2Name != null && !type2Name.isBlank()) {
            Optional<PokemonType> t2 = typeRepository.findByName(type2Name.toLowerCase());
            if (t2.isEmpty()) return Optional.empty();
            defTypes.add(t2.get());
        }

        return Optional.of(buildProfile(
                null,
                type1Name + (type2Name != null ? "/" + type2Name : ""),
                null,
                defTypes, typeRepository.findAll(), this::getSingleTypeMultiplier));
    }

    // ─── DTO ────────────────────────────────────────────────────

    public record TypeMultiplier(String type, String chineseName, double multiplier) {}

    public record DefensiveProfile(
            String apiName,
            String displayName,
            String chineseName,
            List<String> types,
            List<String> typesChinese,
            List<TypeMultiplier> immunities,
            List<TypeMultiplier> quadWeaknesses,
            List<TypeMultiplier> weaknesses,
            List<TypeMultiplier> neutral,
            List<TypeMultiplier> resistances,
            List<TypeMultiplier> quadResistances
    ) {}
}
