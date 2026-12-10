package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.util.SpeciesJapaneseNames;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class JapaneseNameFillServiceTest {

    @Test
    void bundledTableCoversEveryNationalDexSpecies() {
        assertEquals(1025, SpeciesJapaneseNames.all().size());
        assertEquals("ヒードラン", SpeciesJapaneseNames.forDex(485));
        assertEquals("レジエレキ", SpeciesJapaneseNames.forDex(894));
        assertEquals("レジドラゴ", SpeciesJapaneseNames.forDex(895));
        assertEquals("シャリタツ", SpeciesJapaneseNames.forDex(978));
        assertNull(SpeciesJapaneseNames.forDex(0));
    }

    @Test
    void fillsOnlyMissingNames() {
        Pokemon heatran = new Pokemon(485, "0485-000", "Heatran", "heatran", false);
        Pokemon heatranMega = new Pokemon(485, "heatran-mega", "Mega Heatran", "heatran-mega", true);
        Pokemon floette = new Pokemon(670, "0670-005", "Floette (Eternal Flower)", "floette-eternal", false);
        floette.setJapaneseName("えいえんのはなフラエッテ");
        PokemonRepository repo = mock(PokemonRepository.class);
        when(repo.findAll()).thenReturn(List.of(heatran, heatranMega, floette));
        when(repo.save(any())).thenAnswer(i -> i.getArgument(0));

        List<String> filled = new JapaneseNameFillService(repo).fillMissing();

        assertEquals(2, filled.size());
        assertEquals("ヒードラン", heatran.getJapaneseName());
        assertEquals("ヒードラン", heatranMega.getJapaneseName());
        assertEquals("えいえんのはなフラエッテ", floette.getJapaneseName());
        verify(repo, never()).save(floette);
    }
}
