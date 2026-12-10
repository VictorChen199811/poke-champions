package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.util.SpeciesJapaneseNames;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;

/**
 * 補上資料庫裡沒有日文名的寶可夢（含超級進化與各型態，沿用物種日文名，與既有資料一致）。
 * 只填空值，不覆寫已有的日文名，可重複執行。
 */
@Service
public class JapaneseNameFillService {

    private static final Logger log = LoggerFactory.getLogger(JapaneseNameFillService.class);

    private final PokemonRepository pokemonRepository;

    public JapaneseNameFillService(PokemonRepository pokemonRepository) {
        this.pokemonRepository = pokemonRepository;
    }

    @Transactional
    public List<String> fillMissing() {
        List<String> filled = new ArrayList<>();
        for (Pokemon p : pokemonRepository.findAll()) {
            if (p.getJapaneseName() != null && !p.getJapaneseName().isBlank()) continue;
            String ja = SpeciesJapaneseNames.forDex(p.getNationalDexNumber());
            if (ja == null) {
                log.warn("  ✗ {} (#{}) 查無日文名", p.getApiName(), p.getNationalDexNumber());
                continue;
            }
            p.setJapaneseName(ja);
            pokemonRepository.save(p);
            filled.add(p.getApiName() + " → " + ja);
        }
        log.info("JapaneseNameFillService: 補上日文名 {} 筆 {}", filled.size(), filled);
        return filled;
    }
}
