package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonMove;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface PokemonMoveRepository extends JpaRepository<PokemonMove, Long> {

    List<PokemonMove> findByPokemon(Pokemon pokemon);

    List<PokemonMove> findByPokemonId(Long pokemonId);

    List<PokemonMove> findByMove(Move move);

    @Query("select distinct pm.move from PokemonMove pm")
    List<Move> findLearnableMoves();

    @Query("select pm.pokemon.id, pm.move.id from PokemonMove pm")
    List<Object[]> findAllPokemonAndMoveIds();

    /** 全部可學招式關聯的精簡列：[寶可夢 id, 招式 slug, 來源, 是否驗證]，給批次端點用 */
    @Query("select pm.pokemon.id, pm.move.name, pm.source, pm.verified from PokemonMove pm order by pm.id")
    List<Object[]> findAllLearnableMoveRows();

    boolean existsByPokemon(Pokemon pokemon);

    Optional<PokemonMove> findByPokemonAndMove(Pokemon pokemon, Move move);

    List<PokemonMove> findByPokemonAndVerifiedTrue(Pokemon pokemon);

    void deleteByPokemon(Pokemon pokemon);
}
