package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.OfficialNewsItem;
import com.pokechampions.backend.repository.OfficialNewsItemRepository;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.select.Elements;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class OfficialNewsSyncService {

    private static final Logger log = LoggerFactory.getLogger(OfficialNewsSyncService.class);
    private static final String SOURCE = "pokemonchampions-official";
    private static final String JSON_SOURCE_HOST = "https://champions-news.pokemon-home.com";
    private static final Pattern DATE_PATTERN = Pattern.compile("(20\\d{2})[./年\\-\\s]*(\\d{1,2})[./月\\-\\s]*(\\d{1,2})");

    private final OfficialNewsItemRepository newsItemRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Value("${official-news.base-url:https://www.pokemonchampions.jp/{locale}/news/}")
    private String baseUrlTemplate;

    @Value("${official-news.timeout-ms:15000}")
    private int timeoutMs;

    public OfficialNewsSyncService(OfficialNewsItemRepository newsItemRepository) {
        this.newsItemRepository = newsItemRepository;
    }

    @Transactional
    public SyncResult syncAll() {
        List<String> locales = List.of("tc", "en", "ja");
        int created = 0;
        int updated = 0;
        int skipped = 0;
        int failed = 0;
        for (String locale : locales) {
            try {
                SyncResult r = syncLocale(locale);
                created += r.created();
                updated += r.updated();
                skipped += r.skipped();
            } catch (Exception e) {
                failed++;
                log.warn("同步官方消息失敗 locale={}: {}", locale, e.getMessage());
            }
        }
        return new SyncResult(created, updated, skipped, failed);
    }

    @Transactional
    public SyncResult syncLocale(String locale) throws IOException {
        String url = baseUrlTemplate.replace("{locale}", locale);
        deactivateLandingUrl(url);
        List<ParsedNews> parsedRows = fetchJsonList(locale, url);
        if (parsedRows.isEmpty()) {
            parsedRows = fetchFromHtml(url);
        }
        int created = 0;
        int updated = 0;
        int skipped = 0;
        Instant now = Instant.now();
        Set<String> seenUrls = new HashSet<>();

        for (ParsedNews row : parsedRows) {
            if (!seenUrls.add(row.sourceUrl())) continue;
            UpsertResult result = upsert(locale, row, now);
            created += result.created();
            updated += result.updated();
            skipped += result.skipped();
        }
        log.info("官方消息同步完成 locale={} created={} updated={} skipped={}", locale, created, updated, skipped);
        return new SyncResult(created, updated, skipped, 0);
    }

    @Transactional(readOnly = true)
    public List<OfficialNewsItem> list(String locale, int size) {
        int pageSize = Math.max(1, Math.min(size, 100));
        String normalizedLocale = (locale == null || locale.isBlank()) ? null : locale;
        return newsItemRepository.findLatest(normalizedLocale, PageRequest.of(0, pageSize));
    }

    private String normalizeUrl(String baseUri, String href) {
        try {
            URI resolved = URI.create(baseUri).resolve(href);
            String out = resolved.toString();
            if (out.endsWith("#")) return out.substring(0, out.length() - 1);
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    private List<ParsedNews> fetchJsonList(String locale, String pageBaseUrl) {
        String apiUrl = JSON_SOURCE_HOST + "/" + locale + "/json/list.json";
        String detailBaseUrl = JSON_SOURCE_HOST + "/" + locale + "/";
        try {
            String body = Jsoup.connect(apiUrl)
                    .ignoreContentType(true)
                    .timeout(timeoutMs)
                    .userAgent("Mozilla/5.0 (compatible; PokéChampionsBot/1.0)")
                    .execute()
                    .body();
            JsonNode root = objectMapper.readTree(body);
            JsonNode data = root.path("data");
            if (!data.isArray() || data.isEmpty()) return List.of();

            List<ParsedNews> out = new ArrayList<>();
            for (JsonNode row : data) {
                String title = row.path("title").asText("").trim();
                if (title.isBlank()) continue;
                String link = row.path("link").asText("").trim();
                String absolute = normalizeUrl(detailBaseUrl, link);
                if (absolute == null || absolute.isBlank()) continue;
                if (isNewsLandingPage(absolute)) continue;
                String category = row.path("kindTxt").asText("").trim();
                long publishedEpoch = row.path("pubAt").asLong(0L);
                Instant publishedAt = publishedEpoch > 0 ? Instant.ofEpochSecond(publishedEpoch) : null;
                String publishedText = publishedAt != null ? publishedAt.toString() : "";
                out.add(new ParsedNews(title, category, absolute, category, publishedAt, publishedText));
            }
            return out;
        } catch (Exception e) {
            log.warn("官方消息 JSON 來源讀取失敗 locale={} msg={}", locale, e.getMessage());
            return List.of();
        }
    }

    private List<ParsedNews> fetchFromHtml(String url) throws IOException {
        Document document = Jsoup.connect(url)
                .timeout(timeoutMs)
                .userAgent("Mozilla/5.0 (compatible; PokéChampionsBot/1.0)")
                .get();
        Elements links = document.select("a[href]");
        List<ParsedNews> out = new ArrayList<>();
        for (Element link : links) {
            String href = link.attr("href").trim();
            String title = link.text().trim();
            if (title.isBlank()) continue;
            String absolute = normalizeUrl(document.baseUri(), href);
            if (absolute == null || absolute.isBlank() || !absolute.contains("/news/")) continue;
            if (isNewsLandingPage(absolute)) continue;
            String summary = summarizeNearby(link);
            String publishedText = extractPublishedText(link);
            Instant publishedAt = parsePublishedInstant(publishedText);
            String category = extractCategory(link);
            out.add(new ParsedNews(title, summary, absolute, category, publishedAt, publishedText));
        }
        return out;
    }

    private UpsertResult upsert(String locale, ParsedNews row, Instant now) {
        String hash = sha256(row.title() + "|" + row.summary() + "|" + row.publishedText() + "|" + row.category());
        Optional<OfficialNewsItem> existingOpt = newsItemRepository.findBySourceUrl(row.sourceUrl());
        if (existingOpt.isPresent()) {
            OfficialNewsItem existing = existingOpt.get();
            if (Objects.equals(existing.getContentHash(), hash) && existing.isActive()) {
                return new UpsertResult(0, 0, 1);
            }
            existing.setLocale(locale);
            existing.setTitle(row.title());
            existing.setSummary(row.summary());
            existing.setPublishedAtText(row.publishedText());
            existing.setPublishedAt(row.publishedAt());
            existing.setCategory(row.category());
            existing.setContentHash(hash);
            existing.setFetchedAt(now);
            existing.setActive(true);
            newsItemRepository.save(existing);
            return new UpsertResult(0, 1, 0);
        }

        OfficialNewsItem item = new OfficialNewsItem();
        item.setSource(SOURCE);
        item.setLocale(locale);
        item.setTitle(row.title());
        item.setSummary(row.summary());
        item.setSourceUrl(row.sourceUrl());
        item.setCategory(row.category());
        item.setPublishedAtText(row.publishedText());
        item.setPublishedAt(row.publishedAt());
        item.setContentHash(hash);
        item.setFetchedAt(now);
        item.setActive(true);
        newsItemRepository.save(item);
        return new UpsertResult(1, 0, 0);
    }

    private void deactivateLandingUrl(String baseUrl) {
        String normalized = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
        newsItemRepository.findBySourceUrl(normalized).ifPresent(existing -> {
            if (existing.isActive()) {
                existing.setActive(false);
                newsItemRepository.save(existing);
            }
        });
    }

    private boolean isNewsLandingPage(String url) {
        String normalized = url.endsWith("/") ? url : url + "/";
        return normalized.matches("^https://www\\.pokemonchampions\\.jp/[a-z\\-]+/news/$");
    }

    private String summarizeNearby(Element link) {
        Element parent = link.parent();
        if (parent == null) return "";
        String parentText = parent.text().trim();
        if (parentText.equals(link.text().trim())) return "";
        if (parentText.length() > 220) {
            return parentText.substring(0, 220).trim();
        }
        return parentText;
    }

    private String extractPublishedText(Element link) {
        Element cursor = link;
        for (int i = 0; i < 4 && cursor != null; i++) {
            Element time = cursor.selectFirst("time");
            if (time != null) {
                String dt = time.hasAttr("datetime") ? time.attr("datetime").trim() : "";
                if (!dt.isBlank()) return dt;
                String text = time.text().trim();
                if (!text.isBlank()) return text;
            }
            String own = cursor.ownText().trim();
            Matcher m = DATE_PATTERN.matcher(own);
            if (m.find()) return m.group();
            cursor = cursor.parent();
        }
        return "";
    }

    private Instant parsePublishedInstant(String text) {
        if (text == null || text.isBlank()) return null;
        try {
            return Instant.parse(text);
        } catch (DateTimeParseException ignored) {
        }
        try {
            LocalDate date = LocalDate.parse(text, DateTimeFormatter.ISO_LOCAL_DATE);
            return date.atStartOfDay().toInstant(ZoneOffset.UTC);
        } catch (DateTimeParseException ignored) {
        }
        Matcher m = DATE_PATTERN.matcher(text);
        if (m.find()) {
            int year = Integer.parseInt(m.group(1));
            int month = Integer.parseInt(m.group(2));
            int day = Integer.parseInt(m.group(3));
            return LocalDate.of(year, month, day).atStartOfDay().toInstant(ZoneOffset.UTC);
        }
        return null;
    }

    private String extractCategory(Element link) {
        Element cursor = link;
        for (int i = 0; i < 3 && cursor != null; i++) {
            Element categoryEl = cursor.selectFirst("[class*=category], [class*=tag], .badge");
            if (categoryEl != null) {
                String text = categoryEl.text().trim();
                if (!text.isBlank()) return text;
            }
            cursor = cursor.parent();
        }
        return "";
    }

    private String sha256(String raw) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(Objects.hash(raw));
        }
    }

    public record SyncResult(int created, int updated, int skipped, int failedLocales) {
    }

    private record ParsedNews(
            String title,
            String summary,
            String sourceUrl,
            String category,
            Instant publishedAt,
            String publishedText
    ) {
    }

    private record UpsertResult(int created, int updated, int skipped) {
    }
}
