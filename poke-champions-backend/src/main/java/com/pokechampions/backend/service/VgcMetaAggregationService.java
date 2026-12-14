package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.*;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.VgcMetaSnapshotRepository;
import jakarta.persistence.EntityManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * 依本地已同步的 Limitless standings 計算使用率、招式與道具聚合。
 */
@Service
public class VgcMetaAggregationService {

    private static final Logger log = LoggerFactory.getLogger(VgcMetaAggregationService.class);

    /** 每隻寶可夢只保留最常同隊的前 N 名隊友（寫入 DB，避免 pair 矩陣爆量） */
    private static final int TOP_TEAMMATES_PER_SPECIES = 5;

    private final LimitlessStandingRepository standingRepository;
    private final VgcMetaSnapshotRepository snapshotRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final EntityManager entityManager;
    private final DecklistCanonicalizationService decklistCanonicalization;

    private final int statsWindowDays;
    private final int lowSampleThreshold;

    public VgcMetaAggregationService(
            LimitlessStandingRepository standingRepository,
            VgcMetaSnapshotRepository snapshotRepository,
            EntityManager entityManager,
            DecklistCanonicalizationService decklistCanonicalization,
            @Value("${limitless.stats-window-days:14}") int statsWindowDays,
            @Value("${limitless.low-sample-team-threshold:20}") int lowSampleThreshold) {
        this.standingRepository = standingRepository;
        this.snapshotRepository = snapshotRepository;
        this.entityManager = entityManager;
        this.decklistCanonicalization = decklistCanonicalization;
        this.statsWindowDays = statsWindowDays;
        this.lowSampleThreshold = lowSampleThreshold;
    }

    @Transactional
    public VgcMetaSnapshot aggregateForFormat(String format) {
        Instant windowEnd = Instant.now();
        Instant windowStart = windowEnd.minus(statsWindowDays, ChronoUnit.DAYS);

        List<LimitlessStanding> rows = standingRepository.findForAggregation(format, windowStart);
        log.info("VGC 聚合: format={} window={}..{} standings={}", format, windowStart, windowEnd, rows.size());

        // species -> team count (Bring)
        Map<String, Integer> speciesTeamBring = new HashMap<>();
        // species -> mon instance count
        Map<String, Integer> speciesSamples = new HashMap<>();
        // species -> move -> presence count (per mon instance if move appears in attacks at least once)
        Map<String, Map<String, Integer>> movePresence = new HashMap<>();
        // species -> move -> slot count (flattened)
        Map<String, Map<String, Integer>> moveSlot = new HashMap<>();
        // species -> slot denom
        Map<String, Integer> speciesSlotDenoms = new HashMap<>();
        // species -> item -> count (per mon instance)
        Map<String, Map<String, Integer>> speciesItem = new HashMap<>();
        // species -> ability -> count (per mon instance)
        Map<String, Map<String, Integer>> speciesAbility = new HashMap<>();
        // global item -> count
        Map<String, Integer> globalItem = new HashMap<>();
        /** anchor species -> teammate species -> 同隊隊伍數（同一賽事 decklist 內同時出現） */
        Map<String, Map<String, Integer>> coTeam = new HashMap<>();
        int totalSlots = 0;

        int totalTeams = 0;

        for (LimitlessStanding row : rows) {
            String json = row.getDecklistJson();
            if (json == null || json.isBlank()) {
                continue;
            }
            JsonNode arr;
            try {
                arr = objectMapper.readTree(json);
            } catch (Exception e) {
                continue;
            }
            if (!arr.isArray() || arr.isEmpty()) {
                continue;
            }
            totalTeams++;

            Set<String> distinctSpecies = new HashSet<>();
            for (JsonNode mon : arr) {
                String sid = mon.path("id").asText("");
                if (sid.isEmpty()) {
                    continue;
                }
                // 舊資料可能存的是無法對應的 Limitless 原始 id（如 indeedee-f），聚合前再對一次別名
                String canon = decklistCanonicalization.normalizeSpeciesId(sid);
                if (canon != null) {
                    sid = canon;
                }
                distinctSpecies.add(sid);
                speciesSamples.merge(sid, 1, Integer::sum);

                JsonNode attacks = mon.get("attacks");
                int slotCount = 0;
                if (attacks != null && attacks.isArray()) {
                    Set<String> seenInInstance = new HashSet<>();
                    for (JsonNode mv : attacks) {
                        if (mv == null || mv.isNull()) {
                            continue;
                        }
                        String m = mv.asText();
                        if (m == null || m.isBlank()) {
                            continue;
                        }
                        slotCount++;
                        moveSlot.computeIfAbsent(sid, k -> new HashMap<>()).merge(m, 1, Integer::sum);
                        seenInInstance.add(m);
                    }
                    speciesSlotDenoms.merge(sid, slotCount, Integer::sum);
                    for (String m : seenInInstance) {
                        movePresence.computeIfAbsent(sid, k -> new HashMap<>()).merge(m, 1, Integer::sum);
                    }
                }

                String item = normalizeItem(mon.path("item").asText(null));
                speciesItem.computeIfAbsent(sid, k -> new HashMap<>()).merge(item, 1, Integer::sum);
                globalItem.merge(item, 1, Integer::sum);
                totalSlots++;

                String abilityRaw = mon.path("ability").asText(null);
                if (abilityRaw != null && !abilityRaw.isBlank()) {
                    speciesAbility.computeIfAbsent(sid, k -> new HashMap<>()).merge(abilityRaw.trim(), 1, Integer::sum);
                }
            }

            for (String sid : distinctSpecies) {
                speciesTeamBring.merge(sid, 1, Integer::sum);
            }

            List<String> spList = new ArrayList<>(distinctSpecies);
            for (int i = 0; i < spList.size(); i++) {
                for (int j = 0; j < spList.size(); j++) {
                    if (i == j) {
                        continue;
                    }
                    String anchor = spList.get(i);
                    String mate = spList.get(j);
                    coTeam.computeIfAbsent(anchor, k -> new HashMap<>()).merge(mate, 1, Integer::sum);
                }
            }
        }

        List<VgcMetaSnapshot> old = snapshotRepository.findByFormatOrderByComputedAtDesc(format);
        snapshotRepository.deleteAll(old);
        entityManager.flush();
        entityManager.clear();

        VgcMetaSnapshot snap = new VgcMetaSnapshot();
        snap.setFormat(format);
        snap.setWindowStart(windowStart);
        snap.setWindowEnd(windowEnd);
        snap.setComputedAt(Instant.now());
        snap.setTotalTeams(totalTeams);
        snap.setLowSampleWarning(totalTeams < lowSampleThreshold);

        for (Map.Entry<String, Integer> e : speciesTeamBring.entrySet()) {
            String speciesId = e.getKey();
            int teams = e.getValue();
            VgcMetaSpeciesBring row = new VgcMetaSpeciesBring();
            row.setSnapshot(snap);
            row.setSpeciesId(speciesId);
            row.setTeamsWithSpecies(teams);
            double rate = totalTeams > 0 ? (double) teams / totalTeams : 0d;
            row.setBringRate(rate);
            snap.getSpeciesBring().add(row);
        }

        for (Map.Entry<String, Map<String, Integer>> se : movePresence.entrySet()) {
            String speciesId = se.getKey();
            int denom = speciesSamples.getOrDefault(speciesId, 0);
            int slotDenom = speciesSlotDenoms.getOrDefault(speciesId, 0);
            for (Map.Entry<String, Integer> me : se.getValue().entrySet()) {
                String moveName = me.getKey();
                int presNum = me.getValue();
                Map<String, Integer> slotMap = moveSlot.get(speciesId);
                int slotNum = slotMap == null ? 0 : slotMap.getOrDefault(moveName, 0);

                VgcMetaSpeciesMove m = new VgcMetaSpeciesMove();
                m.setSnapshot(snap);
                m.setSpeciesId(speciesId);
                m.setMoveName(moveName);
                m.setPresenceNumerator(presNum);
                m.setPresenceDenominator(denom);
                m.setPresenceRate(denom > 0 ? (double) presNum / denom : 0d);
                m.setSlotNumerator(slotNum);
                m.setSlotDenominator(slotDenom);
                m.setSlotRate(slotDenom > 0 ? (double) slotNum / slotDenom : 0d);
                snap.getSpeciesMoves().add(m);
            }
        }

        for (Map.Entry<String, Map<String, Integer>> se : speciesItem.entrySet()) {
            String speciesId = se.getKey();
            int samples = speciesSamples.getOrDefault(speciesId, 0);
            for (Map.Entry<String, Integer> ie : se.getValue().entrySet()) {
                VgcMetaSpeciesItem it = new VgcMetaSpeciesItem();
                it.setSnapshot(snap);
                it.setSpeciesId(speciesId);
                it.setItemLabel(ie.getKey());
                it.setCount(ie.getValue());
                it.setSpeciesSamples(samples);
                it.setRate(samples > 0 ? (double) ie.getValue() / samples : 0d);
                snap.getSpeciesItems().add(it);
            }
        }

        for (Map.Entry<String, Integer> ge : globalItem.entrySet()) {
            VgcMetaGlobalItem g = new VgcMetaGlobalItem();
            g.setSnapshot(snap);
            g.setItemLabel(ge.getKey());
            g.setCount(ge.getValue());
            g.setTotalSlots(totalSlots);
            g.setRate(totalSlots > 0 ? (double) ge.getValue() / totalSlots : 0d);
            snap.getGlobalItems().add(g);
        }

        for (Map.Entry<String, Map<String, Integer>> ae : coTeam.entrySet()) {
            String anchor = ae.getKey();
            int denom = speciesTeamBring.getOrDefault(anchor, 0);
            if (denom <= 0) {
                continue;
            }
            List<Map.Entry<String, Integer>> scored = new ArrayList<>(ae.getValue().entrySet());
            scored.sort((e1, e2) -> {
                int c = Integer.compare(e2.getValue(), e1.getValue());
                return c != 0 ? c : e1.getKey().compareToIgnoreCase(e2.getKey());
            });
            int limit = Math.min(TOP_TEAMMATES_PER_SPECIES, scored.size());
            for (int i = 0; i < limit; i++) {
                Map.Entry<String, Integer> e = scored.get(i);
                int both = e.getValue();
                VgcMetaSpeciesTeammate tt = new VgcMetaSpeciesTeammate();
                tt.setSnapshot(snap);
                tt.setSpeciesId(anchor);
                tt.setTeammateSpeciesId(e.getKey());
                tt.setTeamsWithBoth(both);
                tt.setAnchorTeamCount(denom);
                tt.setTeammateRate((double) both / denom);
                snap.getSpeciesTeammates().add(tt);
            }
        }

        for (Map.Entry<String, Map<String, Integer>> ae : speciesAbility.entrySet()) {
            String speciesId = ae.getKey();
            int samples = speciesSamples.getOrDefault(speciesId, 0);
            for (Map.Entry<String, Integer> be : ae.getValue().entrySet()) {
                VgcMetaSpeciesAbility ab = new VgcMetaSpeciesAbility();
                ab.setSnapshot(snap);
                ab.setSpeciesId(speciesId);
                ab.setAbilityName(be.getKey());
                ab.setCount(be.getValue());
                ab.setSpeciesSamples(samples);
                ab.setRate(samples > 0 ? (double) be.getValue() / samples : 0d);
                snap.getSpeciesAbilities().add(ab);
            }
        }

        VgcMetaSnapshot saved = snapshotRepository.save(snap);
        log.info("VGC 聚合完成: snapshotId={} totalTeams={} species={} moves={} items={} globalItems={} teammateRows={} abilityRows={}",
                saved.getId(), totalTeams, speciesTeamBring.size(),
                snap.getSpeciesMoves().size(), snap.getSpeciesItems().size(), snap.getGlobalItems().size(),
                snap.getSpeciesTeammates().size(), snap.getSpeciesAbilities().size());
        return saved;
    }

    private static String normalizeItem(String raw) {
        if (raw == null) {
            return "NONE";
        }
        String t = raw.trim();
        return t.isEmpty() ? "NONE" : t;
    }
}
