package com.pokechampions.backend.controller;

import com.pokechampions.backend.entity.*;
import com.pokechampions.backend.repository.*;
import com.pokechampions.backend.service.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/roster")
@Tag(name = "名冊與資料", description = "爬蟲同步、寶可夢／屬性／招式／持有物品等查詢與維運端點。")
public class RosterSyncController {

    private final OfficialRosterScraperService scraperService;
    private final PokemonSyncService pokemonSyncService;
    private final TypeSyncService typeSyncService;
    private final TypeMatchupService typeMatchupService;
    private final MoveSyncService moveSyncService;
    private final ChampionsDataSyncService championsDataSyncService;
    private final ChampionsDataSyncJobService championsDataSyncJobService;
    private final PokeBaseFallbackSyncService pokeBaseFallbackSyncService;
    private final RosterMoveSyncJobService rosterMoveSyncJobService;
    private final ItemSyncService itemSyncService;
    private final AbilitySyncService abilitySyncService;
    private final PokemonRepository pokemonRepository;
    private final PokemonTypeRepository typeRepository;
    private final TypeEffectivenessRepository effectivenessRepository;
    private final PokemonTypeSlotRepository typeSlotRepository;
    private final SeasonPokemonRepository seasonPokemonRepository;
    private final MoveRepository moveRepository;
    private final PokemonMoveRepository pokemonMoveRepository;
    private final HeldItemRepository heldItemRepository;
    private final AbilityRepository abilityRepository;
    private final PokemonAbilityRepository pokemonAbilityRepository;

    public RosterSyncController(OfficialRosterScraperService scraperService,
                                PokemonSyncService pokemonSyncService,
                                TypeSyncService typeSyncService,
                                TypeMatchupService typeMatchupService,
                                MoveSyncService moveSyncService,
                                ChampionsDataSyncService championsDataSyncService,
                                ChampionsDataSyncJobService championsDataSyncJobService,
                                PokeBaseFallbackSyncService pokeBaseFallbackSyncService,
                                RosterMoveSyncJobService rosterMoveSyncJobService,
                                ItemSyncService itemSyncService,
                                AbilitySyncService abilitySyncService,
                                PokemonRepository pokemonRepository,
                                PokemonTypeRepository typeRepository,
                                TypeEffectivenessRepository effectivenessRepository,
                                PokemonTypeSlotRepository typeSlotRepository,
                                SeasonPokemonRepository seasonPokemonRepository,
                                MoveRepository moveRepository,
                                PokemonMoveRepository pokemonMoveRepository,
                                HeldItemRepository heldItemRepository,
                                AbilityRepository abilityRepository,
                                PokemonAbilityRepository pokemonAbilityRepository) {
        this.scraperService = scraperService;
        this.pokemonSyncService = pokemonSyncService;
        this.typeSyncService = typeSyncService;
        this.typeMatchupService = typeMatchupService;
        this.moveSyncService = moveSyncService;
        this.championsDataSyncService = championsDataSyncService;
        this.championsDataSyncJobService = championsDataSyncJobService;
        this.pokeBaseFallbackSyncService = pokeBaseFallbackSyncService;
        this.rosterMoveSyncJobService = rosterMoveSyncJobService;
        this.itemSyncService = itemSyncService;
        this.abilitySyncService = abilitySyncService;
        this.pokemonRepository = pokemonRepository;
        this.typeRepository = typeRepository;
        this.effectivenessRepository = effectivenessRepository;
        this.typeSlotRepository = typeSlotRepository;
        this.seasonPokemonRepository = seasonPokemonRepository;
        this.moveRepository = moveRepository;
        this.pokemonMoveRepository = pokemonMoveRepository;
        this.heldItemRepository = heldItemRepository;
        this.abilityRepository = abilityRepository;
        this.pokemonAbilityRepository = pokemonAbilityRepository;
    }

    @Operation(summary = "健康檢查", description = "確認後端服務是否正常回應。")
    @GetMapping("/health")
    public ResponseEntity<Map<String, String>> health() {
        return ResponseEntity.ok(Map.of("status", "ok"));
    }

    // ═══════════════════════════════════════════════════
    //  資料修正
    // ═══════════════════════════════════════════════════

    private static final List<PokemonDataFix> POKEMON_DATA_FIXES = List.of(
            new PokemonDataFix("0670-000", 670, "floette", "Floette", "花葉蒂", "フラエッテ", false),
            new PokemonDataFix("0670-005", 670, "floette-eternal", "Floette (Eternal Flower)", "永恆之花花葉蒂", "えいえんのはなフラエッテ", false),
            new PokemonDataFix("0964-001", 964, "palafin-hero", "Palafin (Hero Form)", "海豚俠（全能型態）", "イルカマン（マイティフォルム）", false),
            new PokemonDataFix("0668-000", 668, "pyroar-male", "Pyroar", "火炎獅", "カエンジシ", false)
    );

    @Operation(summary = "套用已知資料修正", description = "修正已知的寶可夢名稱等資料問題。")
    @PostMapping("/apply-data-fixes")
    public ResponseEntity<Map<String, Object>> applyDataFixes() {
        List<String> applied = applyKnownPokemonDataFixes();
        return ResponseEntity.ok(Map.of("applied", applied, "total", applied.size()));
    }

    // ═══════════════════════════════════════════════════
    //  爬蟲 & 同步
    // ═══════════════════════════════════════════════════

    @Operation(summary = "爬取並同步名冊頁", description = "爬取官方賽季／名冊 HTML 並同步賽季與可用寶可夢資料。")
    @PostMapping("/scrape")
    public ResponseEntity<OfficialRosterScraperService.ScrapedResult> scrape(
            @Parameter(description = "官方賽制公告頁 ID；省略時使用目前賽制設定", example = "878")
            @RequestParam(required = false) String pageId
    ) {
        return ResponseEntity.ok(pageId == null || pageId.isBlank()
                ? scraperService.scrape() : scraperService.scrape(pageId));
    }

    @Operation(summary = "同步寶可夢能力值", description = "僅針對尚未同步過的寶可夢，從 Game8 等來源補齊種族值等統計資料。")
    @PostMapping("/sync-stats")
    public ResponseEntity<PokemonSyncService.SyncReport> syncStats() {
        return ResponseEntity.ok(pokemonSyncService.syncUnsyncedOnly());
    }

    @Operation(summary = "完整同步名冊與能力值", description = "先執行名冊爬取（scrape），再執行能力值同步（sync-stats），一次完成兩步。")
    @PostMapping("/full-sync")
    public ResponseEntity<Map<String, Object>> fullSync(
            @Parameter(description = "官方賽制公告頁 ID；省略時使用目前賽制設定", example = "878")
            @RequestParam(required = false) String pageId
    ) {
        OfficialRosterScraperService.ScrapedResult scrapeResult = pageId == null || pageId.isBlank()
                ? scraperService.scrape() : scraperService.scrape(pageId);
        List<String> appliedFixes = applyKnownPokemonDataFixes();
        PokemonSyncService.SyncReport syncReport = pokemonSyncService.syncUnsyncedOnly();
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("scrape", scrapeResult);
        response.put("dataFixes", Map.of("applied", appliedFixes, "total", appliedFixes.size()));
        response.put("sync", syncReport);
        String regulationName = scrapeResult.season() == null ? null : scrapeResult.season().getRegulationName();
        if (regulationName != null && regulationName.contains("M-D")) {
            response.put("newMegaStones", itemSyncService.syncMdMegaStonesFromOfficial());
        }
        return ResponseEntity.ok(response);
    }

    private List<String> applyKnownPokemonDataFixes() {
        List<String> applied = new ArrayList<>();
        for (PokemonDataFix fix : POKEMON_DATA_FIXES) {
            Pokemon pokemon = pokemonRepository.findByFormId(fix.formId())
                    .or(() -> pokemonRepository.findByApiName(fix.apiName()))
                    .orElseGet(() -> new Pokemon(
                            fix.nationalDexNumber(),
                            fix.formId(),
                            fix.displayName(),
                            fix.apiName(),
                            fix.isMega()
                    ));

            boolean apiChanged = !Objects.equals(pokemon.getApiName(), fix.apiName());
            pokemon.setFormId(fix.formId());
            pokemon.setNationalDexNumber(fix.nationalDexNumber());
            pokemon.setApiName(fix.apiName());
            pokemon.setDisplayName(fix.displayName());
            pokemon.setChineseName(fix.chineseName());
            pokemon.setJapaneseName(fix.japaneseName());
            pokemon.setMega(fix.isMega());
            if (apiChanged) {
                pokemon.setStatsSynced(false);
            }

            pokemonRepository.save(pokemon);
            applied.add(fix.formId() + " → " + fix.displayName());
        }
        return applied;
    }

    private record PokemonDataFix(
            String formId,
            int nationalDexNumber,
            String apiName,
            String displayName,
            String chineseName,
            String japaneseName,
            boolean isMega
    ) {}

    @Operation(summary = "同步屬性相剋表", description = "從來源同步各屬性對戰時的傷害倍率（進攻／防守）到資料庫。")
    @PostMapping("/sync-types")
    public ResponseEntity<TypeSyncService.SyncReport> syncTypeEffectiveness() {
        return ResponseEntity.ok(typeSyncService.syncTypeEffectiveness());
    }

    // ═══════════════════════════════════════════════════
    //  寶可夢查詢
    // ═══════════════════════════════════════════════════

    @Operation(summary = "列出全部寶可夢", description = "回傳資料庫中所有寶可夢實體（含 Mega 等）。")
    @GetMapping("/pokemon")
    public ResponseEntity<List<Pokemon>> listAll() {
        return ResponseEntity.ok(pokemonRepository.findAllByOrderByFormId());
    }

    @Operation(summary = "列出 Mega 寶可夢", description = "僅回傳標記為 Mega 形態的寶可夢。")
    @GetMapping("/pokemon/mega")
    public ResponseEntity<List<Pokemon>> listMega() {
        return ResponseEntity.ok(pokemonRepository.findByIsMegaTrue());
    }

    @Operation(summary = "查詢寶可夢屬性", description = "依 PokeAPI 風格的 apiName（如 charizard）回傳該寶可夢的屬性槽位與中英文屬性名。")
    @GetMapping("/pokemon/{apiName}/types")
    public ResponseEntity<List<Map<String, Object>>> pokemonTypes(
            @Parameter(description = "寶可夢 apiName（小寫英文識別碼）", example = "charizard")
            @PathVariable String apiName) {
        return pokemonRepository.findByApiName(apiName)
                .map(pokemon -> {
                    List<Map<String, Object>> types = typeSlotRepository.findByPokemon(pokemon).stream()
                            .map(slot -> {
                                Map<String, Object> m = new LinkedHashMap<>();
                                m.put("slot", slot.getSlot());
                                m.put("type", slot.getType().getName());
                                m.put("typeChinese", slot.getType().getChineseName());
                                return m;
                            })
                            .collect(Collectors.toList());
                    return ResponseEntity.ok(types);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    // ═══════════════════════════════════════════════════
    //  屬性 & 相剋
    // ═══════════════════════════════════════════════════

    @Operation(summary = "列出全部屬性", description = "回傳所有屬性類型（英文名、中文名等）。")
    @GetMapping("/types")
    public ResponseEntity<List<PokemonType>> listTypes() {
        return ResponseEntity.ok(typeRepository.findAll());
    }

    @Operation(summary = "查詢單一屬性相剋", description = "回傳該屬性作為攻擊方時對各防守屬性的倍率，以及作為防守方時受各攻擊屬性的倍率。")
    @GetMapping("/types/{typeName}/effectiveness")
    public ResponseEntity<Map<String, Object>> typeEffectiveness(
            @Parameter(description = "屬性英文名", example = "fire")
            @PathVariable String typeName) {
        return typeRepository.findByName(typeName.toLowerCase())
                .map(type -> {
                    List<TypeEffectiveness> attacking = effectivenessRepository.findByAttackingType(type);
                    List<TypeEffectiveness> defending = effectivenessRepository.findByDefendingType(type);

                    Map<String, Object> result = new LinkedHashMap<>();
                    result.put("type", type.getName());
                    result.put("chineseName", type.getChineseName());

                    result.put("attackingEffects", attacking.stream().map(te -> {
                        Map<String, Object> m = new LinkedHashMap<>();
                        m.put("defendingType", te.getDefendingType().getName());
                        m.put("multiplier", te.getMultiplier());
                        return m;
                    }).collect(Collectors.toList()));

                    result.put("defensiveEffects", defending.stream().map(te -> {
                        Map<String, Object> m = new LinkedHashMap<>();
                        m.put("attackingType", te.getAttackingType().getName());
                        m.put("multiplier", te.getMultiplier());
                        return m;
                    }).collect(Collectors.toList()));

                    return ResponseEntity.ok(result);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    // ═══════════════════════════════════════════════════
    //  防禦相性（含 4x 弱點、0x 無效等複合計算）
    // ═══════════════════════════════════════════════════

    /** 查某寶可夢的完整防禦相性表 */
    @Operation(summary = "寶可夢防禦相性", description = "依該寶可夢的實際屬性組合，計算完整防禦相性（含 4 倍弱點、無效等）。")
    @GetMapping("/pokemon/{apiName}/matchup")
    public ResponseEntity<TypeMatchupService.DefensiveProfile> pokemonMatchup(
            @Parameter(description = "寶可夢 apiName", example = "charizard")
            @PathVariable String apiName) {
        return typeMatchupService.getDefensiveProfile(apiName)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    /** 查純屬性組合的防禦相性（不需指定寶可夢） */
    @Operation(summary = "純屬性防禦相性", description = "不指定寶可夢，僅依一或兩個屬性名稱計算該組合的防禦相性輪廓。")
    @GetMapping("/types/matchup")
    public ResponseEntity<TypeMatchupService.DefensiveProfile> typeMatchup(
            @Parameter(description = "第一屬性（必填）", example = "fire")
            @RequestParam String type1,
            @Parameter(description = "第二屬性（單屬性時可省略）", example = "flying")
            @RequestParam(required = false) String type2
    ) {
        return typeMatchupService.getDefensiveProfileByTypes(type1, type2)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    // ═══════════════════════════════════════════════════
    //  賽季寶可夢
    // ═══════════════════════════════════════════════════

    @Operation(summary = "賽季寶可夢清單", description = "回傳指定賽季 ID 下可使用的寶可夢摘要（含是否可 Mega 等）。")
    @GetMapping("/seasons/{seasonId}/pokemon")
    public ResponseEntity<List<Map<String, Object>>> seasonPokemon(
            @Parameter(description = "賽季主鍵 ID", example = "1")
            @PathVariable Long seasonId) {
        List<SeasonPokemon> list = seasonPokemonRepository.findBySeasonId(seasonId);
        if (list.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        List<Map<String, Object>> result = list.stream().map(sp -> {
            Map<String, Object> m = new LinkedHashMap<>();
            Pokemon p = sp.getPokemon();
            m.put("apiName", p.getApiName());
            m.put("displayName", p.getDisplayName());
            m.put("chineseName", p.getChineseName());
            m.put("nationalDexNumber", p.getNationalDexNumber());
            m.put("canMegaEvolve", sp.isCanMegaEvolve());
            m.put("isMega", p.isMega());
            if (p.isStatsSynced()) {
                m.put("baseStatTotal", p.getBaseStatTotal());
            }
            return m;
        }).collect(Collectors.toList());
        return ResponseEntity.ok(result);
    }

    @Operation(summary = "賽季可 Mega 寶可夢", description = "回傳該賽季中標記為可 Mega 進化的寶可夢清單。")
    @GetMapping("/seasons/{seasonId}/pokemon/mega")
    public ResponseEntity<List<Map<String, Object>>> seasonMegaPokemon(
            @Parameter(description = "賽季主鍵 ID", example = "1")
            @PathVariable Long seasonId) {
        List<SeasonPokemon> list = seasonPokemonRepository.findBySeasonIdAndCanMegaEvolveTrue(seasonId);
        List<Map<String, Object>> result = list.stream().map(sp -> {
            Map<String, Object> m = new LinkedHashMap<>();
            Pokemon p = sp.getPokemon();
            m.put("apiName", p.getApiName());
            m.put("displayName", p.getDisplayName());
            m.put("chineseName", p.getChineseName());
            return m;
        }).collect(Collectors.toList());
        return ResponseEntity.ok(result);
    }

    // ═══════════════════════════════════════════════════
    //  招式
    // ═══════════════════════════════════════════════════

    @Operation(summary = "同步招式主表", description = "從 Game8 招式列表頁爬取並 upsert 招式基本資料。")
    @PostMapping("/sync-moves")
    public ResponseEntity<MoveSyncService.MoveSyncReport> syncMoves() {
        return ResponseEntity.ok(moveSyncService.syncFromGame8());
    }

    // ─── 官方名單 + PokeAPI + Showdown（取代 Game8 / PokéBase）───

    @Operation(summary = "官方來源：同步招式",
            description = "官方可使用招式名單（en/tc/ja 名稱）+ PokeAPI 數值與說明，套用 Showdown champions 覆寫與 Champions PP 規則。預設 dryRun 只回報差異。")
    @PostMapping("/official/sync-moves")
    public ResponseEntity<ChampionsDataSyncService.MoveSyncReport> syncOfficialMoves(
            @Parameter(description = "true 時只回報差異、不寫入")
            @RequestParam(defaultValue = "true") boolean dryRun
    ) {
        return ResponseEntity.ok(championsDataSyncService.syncMoves(dryRun));
    }

    @Operation(summary = "官方來源：同步持有物",
            description = "官方可使用持有物名單（en/tc/ja 名稱）+ PokeAPI 說明。預設 dryRun 只回報差異。")
    @PostMapping("/official/sync-items")
    public ResponseEntity<ChampionsDataSyncService.ItemSyncReport> syncOfficialItems(
            @Parameter(description = "true 時只回報差異、不寫入")
            @RequestParam(defaultValue = "true") boolean dryRun
    ) {
        return ResponseEntity.ok(championsDataSyncService.syncItems(dryRun));
    }

    @Operation(summary = "Showdown：同步可學招式",
            description = "以 Showdown champions learnsets 比對 pokemon_moves。新增關聯標記為 COMMUNITY／未驗證；prune=true 才刪除 Showdown 沒有的非手動關聯。預設 dryRun。")
    @PostMapping("/official/sync-learnsets")
    public ResponseEntity<ChampionsDataSyncService.LearnsetSyncReport> syncShowdownLearnsets(
            @Parameter(description = "true 時只回報差異、不寫入")
            @RequestParam(defaultValue = "true") boolean dryRun,
            @Parameter(description = "true 時刪除 Showdown 沒有的關聯（MANUAL 除外）")
            @RequestParam(defaultValue = "false") boolean prune
    ) {
        return ResponseEntity.ok(championsDataSyncService.syncLearnsets(dryRun, prune));
    }

    @Operation(summary = "官方來源：背景同步工作",
            description = "以背景工作執行 MOVES／ITEMS／LEARNSETS 同步，避免請求逾時；以 GET /official/jobs/{jobId} 查詢結果。")
    @PostMapping("/official/jobs")
    public ResponseEntity<ChampionsDataSyncJobService.JobStatus> startOfficialSyncJob(
            @RequestParam ChampionsDataSyncJobService.Kind kind,
            @RequestParam(defaultValue = "true") boolean dryRun,
            @RequestParam(defaultValue = "false") boolean prune
    ) {
        return ResponseEntity.accepted().body(championsDataSyncJobService.start(kind, dryRun, prune));
    }

    @Operation(summary = "官方來源：查詢背景同步工作")
    @GetMapping("/official/jobs/{jobId}")
    public ResponseEntity<?> getOfficialSyncJob(@PathVariable String jobId) {
        try {
            return ResponseEntity.ok(championsDataSyncJobService.get(jobId));
        } catch (ChampionsDataSyncJobService.JobNotFoundException e) {
            return ResponseEntity.notFound().build();
        }
    }

    /** 爬取每招的 Game8 詳情頁，同步 accuracy + 可學習寶可夢 */
    @Operation(summary = "同步招式詳情與可學習者", description = "逐招爬取 Game8 詳情頁，更新命中率，並建立／更新寶可夢與招式的關聯。")
    @PostMapping("/sync-pokemon-moves")
    public ResponseEntity<MoveSyncService.PokemonMoveSyncReport> syncPokemonMoves(
            @Parameter(description = "為 true 時強制重新爬取已處理過的招式")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(moveSyncService.syncPokemonMovesFromGame8(forceRefresh));
    }

    @Operation(summary = "以 PokéBase 補齊名冊缺漏資料",
            description = "可指定賽季內的寶可夢；招式關聯標記為未經 Champions 官方驗證。")
    @PostMapping("/sync-pokebase-fallback")
    public ResponseEntity<PokeBaseFallbackSyncService.SyncReport> syncPokeBaseFallback(
            @Parameter(description = "賽季 ID", example = "5")
            @RequestParam Long seasonId,
            @Parameter(description = "限定同步的寶可夢 apiName，可重複傳入")
            @RequestParam(required = false) List<String> apiNames,
            @Parameter(description = "是否同時補齊特性")
            @RequestParam(defaultValue = "true") boolean includeAbilities
    ) {
        Set<String> selectedNames = apiNames == null ? Set.of() : Set.copyOf(apiNames);
        List<Pokemon> pokemon = new ArrayList<>();
        for (SeasonPokemon seasonPokemon : seasonPokemonRepository.findBySeasonId(seasonId)) {
            Pokemon entry = seasonPokemon.getPokemon();
            if (selectedNames.isEmpty() || selectedNames.contains(entry.getApiName())) {
                pokemon.add(entry);
            }
        }
        return ResponseEntity.ok(pokeBaseFallbackSyncService.syncMissingData(pokemon, includeAbilities));
    }

    @Operation(summary = "背景同步招式可學習者",
            description = "建立可追蹤的背景工作。MISSING 僅同步未成功處理的招式，REFRESH 完整重新驗證，ROSTER_DELTA 使用傳入的寶可夢詳情頁 URL 補齊新名冊寶可夢。")
    @PostMapping("/sync-pokemon-moves/jobs")
    public ResponseEntity<RosterMoveSyncJobService.JobStatus> startPokemonMoveSyncJob(
            @RequestBody(required = false) PokemonMoveSyncJobRequest request) {
        PokemonMoveSyncJobRequest body = request == null
                ? new PokemonMoveSyncJobRequest(MoveSyncService.MoveLearnerSyncMode.MISSING, Map.of())
                : request;
        return ResponseEntity.accepted().body(
                rosterMoveSyncJobService.start(body.mode(), body.pokemonPageUrls()));
    }

    @Operation(summary = "查詢招式同步工作狀態")
    @GetMapping("/sync-pokemon-moves/jobs/{jobId}")
    public ResponseEntity<?> getPokemonMoveSyncJob(@PathVariable String jobId) {
        try {
            return ResponseEntity.ok(rosterMoveSyncJobService.get(jobId));
        } catch (RosterMoveSyncJobService.JobNotFoundException e) {
            return ResponseEntity.notFound().build();
        }
    }

    private record PokemonMoveSyncJobRequest(
            MoveSyncService.MoveLearnerSyncMode mode,
            Map<String, String> pokemonPageUrls
    ) {}

    /** 用 OpenAI 批次翻譯招式描述為繁體中文 */
    @Operation(summary = "翻譯招式描述（繁中）", description = "使用設定的 Gemini 等服務，將招式英文描述批次翻成繁體中文。")
    @PostMapping("/translate-move-descriptions")
    public ResponseEntity<MoveSyncService.TranslationReport> translateMoveDescriptions(
            @Parameter(description = "為 true 時連已有中文描述的招式也重新翻譯")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(moveSyncService.translateDescriptions(forceRefresh));
    }

    /** 從 PokeAPI 同步招式多語名稱（中文 + 日文） */
    @Operation(summary = "同步招式多語名稱", description = "從 PokeAPI 取得招式繁體中文名與日文名並寫入資料庫。")
    @PostMapping("/sync-move-names")
    public ResponseEntity<MoveSyncService.LocalizedNameSyncReport> syncMoveLocalizedNames(
            @Parameter(description = "為 true 時連已有名稱的招式也重新抓取")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(moveSyncService.syncLocalizedNames(forceRefresh));
    }

    @Operation(summary = "列出全部招式", description = "回傳資料庫中所有招式實體。")
    @GetMapping("/moves")
    public ResponseEntity<List<Move>> listMoves() {
        return ResponseEntity.ok(moveRepository.findAll());
    }

    @Operation(summary = "單一招式詳情", description = "依招式 slug（小寫英文名）查詢單一招式。")
    @GetMapping("/moves/{name}")
    public ResponseEntity<Move> getMove(
            @Parameter(description = "招式 slug，如 flamethrower", example = "flamethrower")
            @PathVariable String name) {
        return moveRepository.findByName(name.toLowerCase())
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @Operation(summary = "依屬性篩選招式", description = "回傳該屬性下的所有招式。")
    @GetMapping("/moves/type/{typeName}")
    public ResponseEntity<List<Move>> movesByType(
            @Parameter(description = "屬性英文名", example = "fire")
            @PathVariable String typeName) {
        return typeRepository.findByName(typeName.toLowerCase())
                .map(type -> ResponseEntity.ok(moveRepository.findByType(type)))
                .orElse(ResponseEntity.notFound().build());
    }

    @Operation(summary = "依招式分類篩選", description = "category 須為 PHYSICAL、SPECIAL 或 STATUS（不分大小寫）。")
    @GetMapping("/moves/category/{category}")
    public ResponseEntity<List<Move>> movesByCategory(
            @Parameter(description = "招式分類 enum 名稱", example = "SPECIAL")
            @PathVariable String category) {
        try {
            Move.MoveCategory cat = Move.MoveCategory.valueOf(category.toUpperCase());
            return ResponseEntity.ok(moveRepository.findByCategory(cat));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().build();
        }
    }

    /** 查詢某寶可夢可學習的全部招式 */
    @Operation(summary = "寶可夢可學招式", description = "回傳該寶可夢在資料庫中已關聯的全部可學招式與來源、驗證狀態等。")
    @GetMapping("/pokemon/{apiName}/moves")
    public ResponseEntity<List<Map<String, Object>>> pokemonMoves(
            @Parameter(description = "寶可夢 apiName", example = "charizard")
            @PathVariable String apiName) {
        return pokemonRepository.findByApiName(apiName)
                .map(pokemon -> {
                    List<Map<String, Object>> moves = pokemonMoveRepository.findByPokemon(pokemon).stream()
                            .map(pm -> {
                                Map<String, Object> m = new LinkedHashMap<>();
                                Move move = pm.getMove();
                                m.put("name", move.getName());
                                m.put("displayName", move.getDisplayName());
                                m.put("chineseName", move.getChineseName());
                                m.put("japaneseName", move.getJapaneseName());
                                m.put("type", move.getType().getName());
                                m.put("typeChinese", move.getType().getChineseName());
                                m.put("typeJapanese", move.getType().getJapaneseName());
                                m.put("category", move.getCategory().name());
                                m.put("power", move.getPower());
                                m.put("accuracy", move.getAccuracy());
                                m.put("pp", move.getPp());
                                m.put("description", move.getDescription());
                                m.put("chineseDescription", move.getChineseDescription());
                                m.put("japaneseDescription", move.getJapaneseDescription());
                                m.put("source", pm.getSource().name());
                                m.put("verified", pm.isVerified());
                                return m;
                            })
                            .collect(Collectors.toList());
                    return ResponseEntity.ok(moves);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @Operation(summary = "從已知形態補齊招式", description = "僅用於已確認共用學習池的形態；新關聯標記為社群來源、未驗證。")
    @PostMapping("/pokemon/{apiName}/inherit-moves")
    public ResponseEntity<Map<String, Object>> inheritPokemonMoves(
            @PathVariable String apiName,
            @RequestParam String sourceApiName) {
        int linked = pokeBaseFallbackSyncService.inheritMoves(sourceApiName, apiName);
        return ResponseEntity.ok(Map.of("source", sourceApiName, "target", apiName, "linked", linked));
    }

    /** 手動補充寶可夢招式關聯（Game8 未收錄時使用） */
    @Operation(summary = "手動新增寶可夢招式關聯",
               description = "為指定寶可夢補充一筆可學招式關聯（若已存在則不重複新增）。適用於 Game8 漏收的地區形態等情況。")
    @PostMapping("/pokemon/{apiName}/moves/{moveName}")
    public ResponseEntity<Map<String, Object>> addPokemonMoveLink(
            @Parameter(description = "寶可夢 apiName", example = "slowking-galar")
            @PathVariable String apiName,
            @Parameter(description = "招式 slug", example = "trick-room")
            @PathVariable String moveName) {

        var pokemonOpt = pokemonRepository.findByApiName(apiName);
        if (pokemonOpt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        var moveOpt = moveRepository.findByName(moveName.toLowerCase());
        if (moveOpt.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Move not found: " + moveName));
        }

        Pokemon pokemon = pokemonOpt.get();
        Move move = moveOpt.get();

        var existing = pokemonMoveRepository.findByPokemonAndMove(pokemon, move);
        if (existing.isPresent()) {
            return ResponseEntity.ok(Map.of(
                    "status", "already_exists",
                    "pokemon", apiName,
                    "move", moveName
            ));
        }

        PokemonMove link = new PokemonMove(pokemon, move, Move.MoveSource.CHAMPIONS_GAME8, true);
        pokemonMoveRepository.save(link);

        return ResponseEntity.ok(Map.of(
                "status", "created",
                "pokemon", apiName,
                "move", moveName
        ));
    }

    /** 從 Game8 寶可夢詳情頁同步招式（反向同步：pokemon→moves） */
    @Operation(summary = "從寶可夢詳情頁同步招式",
               description = "爬取 Game8 寶可夢詳情頁的招式表格，為指定寶可夢建立招式關聯。適用於招式頁未列出的特殊形態。")
    @PostMapping("/pokemon/{apiName}/sync-moves-from-page")
    public ResponseEntity<MoveSyncService.PokemonDetailMoveSyncReport> syncMovesFromPokemonPage(
            @Parameter(description = "寶可夢 apiName", example = "floette-eternal")
            @PathVariable String apiName,
            @Parameter(description = "Game8 寶可夢詳情頁 URL", example = "https://game8.co/games/Pokemon-Champions/archives/592419")
            @RequestParam String url) {
        return ResponseEntity.ok(moveSyncService.syncMovesFromPokemonDetailPage(apiName, url));
    }

    /** 查詢哪些寶可夢可以學習某招式 */
    @Operation(summary = "可學習某招式的寶可夢", description = "依招式 slug 回傳可學習該招式的寶可夢清單。")
    @GetMapping("/moves/{name}/pokemon")
    public ResponseEntity<List<Map<String, Object>>> moveLearners(
            @Parameter(description = "招式 slug", example = "earthquake")
            @PathVariable String name) {
        return moveRepository.findByName(name.toLowerCase())
                .map(move -> {
                    List<Map<String, Object>> pokemon = pokemonMoveRepository.findByMove(move).stream()
                            .map(pm -> {
                                Map<String, Object> m = new LinkedHashMap<>();
                                Pokemon p = pm.getPokemon();
                                m.put("apiName", p.getApiName());
                                m.put("displayName", p.getDisplayName());
                                m.put("chineseName", p.getChineseName());
                                m.put("japaneseName", p.getJapaneseName());
                                m.put("isMega", p.isMega());
                                return m;
                            })
                            .collect(Collectors.toList());
                    return ResponseEntity.ok(pokemon);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    // ═══════════════════════════════════════════════════
    //  名稱映射
    // ═══════════════════════════════════════════════════

    @Operation(summary = "寶可夢中英文對照", description = "回傳已有中文名的寶可夢之 apiName、英文名、中文名與是否 Mega。")
    @GetMapping("/name-mapping")
    public ResponseEntity<List<Map<String, String>>> nameMapping() {
        return ResponseEntity.ok(
                pokemonRepository.findByChineseNameIsNotNull().stream()
                        .map(p -> {
                            Map<String, String> m = new LinkedHashMap<>();
                            m.put("apiName", p.getApiName());
                            m.put("englishName", p.getDisplayName());
                            m.put("chineseName", p.getChineseName());
                            m.put("japaneseName", p.getJapaneseName());
                            m.put("mega", String.valueOf(p.isMega()));
                            return m;
                        })
                        .collect(Collectors.toList())
        );
    }

    // ═══════════════════════════════════════════════════
    //  持有物品
    // ═══════════════════════════════════════════════════

    @Operation(summary = "同步持有物品", description = "從 Game8 Pokémon Champions 物品列表頁爬取並 upsert 持有物品資料。")
    @PostMapping("/sync-items")
    public ResponseEntity<Map<String, Object>> syncItems() {
        return ResponseEntity.ok(itemSyncService.syncFromGame8());
    }

    @Operation(summary = "同步道具繁中名稱（PokeAPI）", description = "從 PokeAPI /item 讀取 zh-hant（無則 zh-hans）官方本地化名稱，寫入 chineseName。與主系列官方譯名一致。")
    @PostMapping("/sync-item-chinese-names")
    public ResponseEntity<ItemSyncService.ItemChineseNameSyncReport> syncItemChineseNames(
            @Parameter(description = "為 true 時連已有中文名的道具也重新從 PokeAPI 抓取")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(itemSyncService.syncChineseNamesFromPokeApi(forceRefresh));
    }

    @Operation(summary = "翻譯物品名稱（繁中，已改為 PokeAPI）", description = "與 POST /sync-item-chinese-names 相同；保留路徑供舊文件／腳本相容。")
    @PostMapping("/translate-item-names")
    public ResponseEntity<ItemSyncService.ItemChineseNameSyncReport> translateItemNames(
            @Parameter(description = "為 true 時連已有中文名的道具也重新從 PokeAPI 抓取")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(itemSyncService.syncChineseNamesFromPokeApi(forceRefresh));
    }

    @Operation(summary = "翻譯物品效果（繁中）", description = "使用 Gemini 將物品英文效果描述翻成繁體中文。")
    @PostMapping("/translate-item-effects")
    public ResponseEntity<ItemSyncService.TranslationReport> translateItemEffects(
            @Parameter(description = "為 true 時連已有中文效果描述的物品也重新翻譯")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(itemSyncService.translateEffects(forceRefresh));
    }

    @Operation(summary = "列出全部持有物品", description = "回傳資料庫中所有持有物品（含分類、取得方式、效果、Game8 連結等）。")
    @GetMapping("/items")
    public ResponseEntity<List<HeldItem>> listItems() {
        return ResponseEntity.ok(heldItemRepository.findAll());
    }

    @Operation(summary = "單一持有物品", description = "依物品 slug（小寫、連字號）查詢單一道具。")
    @GetMapping("/items/{name}")
    public ResponseEntity<HeldItem> getItem(
            @Parameter(description = "物品 slug，如 focus-sash", example = "focus-sash")
            @PathVariable String name) {
        return heldItemRepository.findByName(name.toLowerCase())
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @Operation(summary = "依物品分類篩選", description = "category 須為 DEFENSE、RECOVERY、POWER_BOOST、STAT_BOOST、MEGA_STONE、OTHER 之一（不分大小寫）。")
    @GetMapping("/items/category/{category}")
    public ResponseEntity<List<HeldItem>> itemsByCategory(
            @Parameter(description = "ItemCategory enum 名稱", example = "MEGA_STONE")
            @PathVariable String category) {
        try {
            HeldItem.ItemCategory cat = HeldItem.ItemCategory.valueOf(category.toUpperCase());
            return ResponseEntity.ok(heldItemRepository.findByCategory(cat));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().build();
        }
    }

    // ═══════════════════════════════════════════════════
    //  特性
    // ═══════════════════════════════════════════════════

    @Operation(summary = "同步寶可夢日文名稱", description = "從 PokeAPI /pokemon-species 取得日文名寫入 japaneseName。")
    @PostMapping("/sync-pokemon-japanese-names")
    public ResponseEntity<PokemonSyncService.SyncReport> syncPokemonJapaneseNames(
            @Parameter(description = "為 true 時連已有日文名的寶可夢也重新抓取")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(pokemonSyncService.syncJapaneseNames(forceRefresh));
    }

    @Operation(summary = "同步寶可夢特性", description = "從 PokeAPI 為所有寶可夢同步特性槽位。forceRefresh=true 時會覆寫既有列，用於補齊先前不完整同步。")
    @PostMapping("/sync-abilities")
    public ResponseEntity<PokemonSyncService.SyncReport> syncAbilities(
            @Parameter(description = "為 true 時連已有特性列的寶可夢也從 PokeAPI 重寫")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(pokemonSyncService.syncAbilities(forceRefresh));
    }

    @Operation(summary = "同步特性詳情", description = "從 PokeAPI 取得所有已登錄特性的中文名稱與描述。")
    @PostMapping("/sync-ability-details")
    public ResponseEntity<AbilitySyncService.SyncReport> syncAbilityDetails(
            @Parameter(description = "為 true 時連已同步過的特性也重新抓取")
            @RequestParam(defaultValue = "false") boolean forceRefresh
    ) {
        return ResponseEntity.ok(abilitySyncService.syncAbilityDetails(forceRefresh));
    }

    @Operation(summary = "列出全部特性", description = "回傳資料庫中所有已登錄的特性。")
    @GetMapping("/abilities")
    public ResponseEntity<List<Ability>> listAbilities() {
        return ResponseEntity.ok(abilityRepository.findAll());
    }

    @Operation(summary = "單一特性詳情", description = "依特性 slug（小寫英文名）查詢單一特性。")
    @GetMapping("/abilities/{name}")
    public ResponseEntity<Ability> getAbility(
            @Parameter(description = "特性 slug，如 overgrow", example = "overgrow")
            @PathVariable String name) {
        return abilityRepository.findByName(name.toLowerCase())
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @Operation(summary = "寶可夢特性", description = "回傳該寶可夢的特性列表（含隱藏特性標記）。")
    @GetMapping("/pokemon/{apiName}/abilities")
    public ResponseEntity<List<Map<String, Object>>> pokemonAbilities(
            @Parameter(description = "寶可夢 apiName", example = "charizard")
            @PathVariable String apiName) {
        return pokemonRepository.findByApiName(apiName)
                .map(pokemon -> {
                    List<Map<String, Object>> abilities = pokemonAbilityRepository
                            .findByPokemonOrderBySlot(pokemon).stream()
                            .map(pa -> {
                                Map<String, Object> m = new LinkedHashMap<>();
                                Ability a = pa.getAbility();
                                m.put("name", a.getName());
                                m.put("displayName", a.getDisplayName());
                                m.put("chineseName", a.getChineseName());
                                m.put("japaneseName", a.getJapaneseName());
                                m.put("description", a.getDescription());
                                m.put("chineseDescription", a.getChineseDescription());
                                m.put("japaneseDescription", a.getJapaneseDescription());
                                m.put("slot", pa.getSlot());
                                m.put("hidden", pa.isHidden());
                                return m;
                            })
                            .collect(Collectors.toList());
                    return ResponseEntity.ok(abilities);
                })
                .orElse(ResponseEntity.notFound().build());
    }
}
