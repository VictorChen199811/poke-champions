package com.pokechampions.backend.service;

import java.time.LocalDateTime;
import java.util.Optional;

import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.repository.AppUserRepository;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {

    private final AppUserRepository repo;

    public UserService(AppUserRepository repo) {
        this.repo = repo;
    }

    @Transactional
    public AppUser syncUser(String firebaseUid, String displayName, String email, String photoUrl) {
        Optional<AppUser> existing = repo.findByFirebaseUid(firebaseUid);

        if (existing.isPresent()) {
            AppUser user = existing.get();
            user.setDisplayName(displayName);
            user.setEmail(email);
            user.setPhotoUrl(photoUrl);
            user.setLastLoginAt(LocalDateTime.now());
            return repo.save(user);
        }

        AppUser user = new AppUser();
        user.setFirebaseUid(firebaseUid);
        user.setDisplayName(displayName);
        user.setEmail(email);
        user.setPhotoUrl(photoUrl);
        return repo.save(user);
    }

    public Optional<AppUser> findByFirebaseUid(String uid) {
        return repo.findByFirebaseUid(uid);
    }
}
