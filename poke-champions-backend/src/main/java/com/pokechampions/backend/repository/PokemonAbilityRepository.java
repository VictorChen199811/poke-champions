package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonAbility;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface PokemonAbilityRepository extends JpaRepository<PokemonAbility, Long> {

    List<PokemonAbility> findByPokemon(Pokemon pokemon);

    List<PokemonAbility> findByPokemonOrderBySlot(Pokemon pokemon);

    @Query("select distinct pa.ability from PokemonAbility pa")
    List<Ability> findAvailableAbilities();

    @Query("select distinct pa.pokemon.apiName from PokemonAbility pa where pa.ability.name = :name")
    List<String> findPokemonApiNamesByAbilityName(@Param("name") String name);

    /** 全部特性關聯的精簡列：[寶可夢 id, 特性 slug, 欄位, 是否隱藏特性]，給批次端點用 */
    @Query("select pa.pokemon.id, pa.ability.name, pa.slot, pa.hidden from PokemonAbility pa order by pa.slot, pa.id")
    List<Object[]> findAllPokemonAbilityRows();

    void deleteByPokemon(Pokemon pokemon);
}
