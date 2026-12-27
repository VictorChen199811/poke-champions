package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.entity.SharedTeam;
import com.pokechampions.backend.repository.SharedTeamRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.util.List;
import java.util.Optional;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;

@Service
public class TeamShareService {

    private static final String BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    private static final int SHARE_CODE_LENGTH = 8;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final SharedTeamRepository repo;

    public TeamShareService(SharedTeamRepository repo) {
        this.repo = repo;
    }

    public String generateShareCode() {
        for (int attempt = 0; attempt < 10; attempt++) {
            StringBuilder sb = new StringBuilder(SHARE_CODE_LENGTH);
            for (int i = 0; i < SHARE_CODE_LENGTH; i++) {
                sb.append(BASE62.charAt(RANDOM.nextInt(BASE62.length())));
            }
            String code = sb.toString();
            if (!repo.existsByShareCode(code)) {
                return code;
            }
        }
        throw new RuntimeException("Failed to generate unique share code after 10 attempts");
    }

    @Transactional
    public SharedTeam create(SharedTeam team, AppUser owner) {
        team.setOwner(owner);
        team.setShareCode(generateShareCode());
        return repo.save(team);
    }

    public Optional<SharedTeam> findByShareCode(String shareCode) {
        return repo.findByShareCode(shareCode);
    }

    public List<SharedTeam> findByOwner(Long ownerId) {
        return repo.findByOwnerIdOrderByCreatedAtDesc(ownerId);
    }

    public Page<SharedTeam> listPublic(String sort, String format, int page, int size) {
        return listPublic(sort, format, page, size, "", List.of(), null);
    }

    public Page<SharedTeam> listPublic(String sort, String format, int page, int size,
                                       String title, List<String> pokemon, TeamTactic tactic) {
        return listPublic(sort, format, page, size, title, pokemon, tactic, List.of());
    }

    public List<String> publicCodes(List<String> codes) {
        return repo.publicCodes(codes);
    }

    public List<SharedTeam> publicTeams(List<String> codes) {
        return repo.publicTeams(codes);
    }

    public Page<SharedTeam> listPublic(String sort, String format, int page, int size, String title,
                                       List<String> pokemon, TeamTactic tactic, List<String> codes) {
        // JSON containment requires all selected members, in any slot order.
        var members = JsonNodeFactory.instance.arrayNode();
        for (String name : pokemon) members.addObject().putObject("pokemon").put("apiName", name);
        Sort ordering = "popular".equalsIgnoreCase(sort)
                ? Sort.by(Sort.Direction.DESC, "view_count")
                : Sort.by(Sort.Direction.DESC, "created_at");
        Pageable pageable = PageRequest.of(page, size, ordering.and(Sort.by(Sort.Direction.DESC, "id")));
        return repo.listPublic(format, title, members.toString(), tactic == null ? "$" : tactic.path(),
                String.join(",", codes), pageable);
    }

    @Transactional
    public void incrementViewCount(String shareCode) {
        repo.incrementViewCount(shareCode);
    }

    @Transactional
    public void incrementReportCount(String shareCode) {
        repo.incrementReportCount(shareCode);
    }

    @Transactional
    public SharedTeam update(SharedTeam team) {
        return repo.save(team);
    }

    @Transactional
    public void delete(SharedTeam team) {
        repo.delete(team);
    }

    public boolean isOwner(SharedTeam team, String firebaseUid) {
        return team.getOwner() != null
                && team.getOwner().getFirebaseUid().equals(firebaseUid);
    }
}
