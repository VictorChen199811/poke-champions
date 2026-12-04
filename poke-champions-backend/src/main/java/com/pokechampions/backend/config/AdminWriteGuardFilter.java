package com.pokechampions.backend.config;

import java.io.IOException;
import java.util.List;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 資料同步、寫入類 API 必須帶管理員 Bearer token。
 *
 * <p>X-Api-Key 會被打包進前端 JS，任何人都拿得到，所以不能當成寫入權限。
 * 這個 filter 在 {@link ApiKeyFilter} 之後執行，對下列請求另外要求
 * {@code Authorization: Bearer <admin token>}（由 /api/admin/login 簽發）：
 * <ul>
 *   <li>/api/roster/** 的所有非 GET 請求（爬蟲、同步、翻譯、修改招式關聯、刪除關聯…）</li>
 *   <li>/api/meta/vgc/sync-tournaments、/aggregate、/run-full</li>
 *   <li>/api/meta/ranked/sync、/api/meta/trends/refresh、/api/news/official/sync</li>
 * </ul>
 * 公開讀取用的 POST（/api/meta/vgc/species-batch、/api/meta/ranked/species-batch）不受影響；
 * Cloud Scheduler 走 /api/internal/scheduler/**，有自己的 token，也不受影響。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 2)
public class AdminWriteGuardFilter extends OncePerRequestFilter {

    static final List<String> PROTECTED_EXACT_POST_PATHS = List.of(
            "/api/meta/vgc/sync-tournaments",
            "/api/meta/vgc/aggregate",
            "/api/meta/vgc/run-full",
            "/api/meta/ranked/sync",
            "/api/meta/trends/refresh",
            "/api/news/official/sync"
    );

    private final AdminTokenService tokenService;

    public AdminWriteGuardFilter(AdminTokenService tokenService) {
        this.tokenService = tokenService;
    }

    static boolean requiresAdmin(String method, String path) {
        if (method == null || path == null) return false;
        String m = method.toUpperCase();
        if (m.equals("GET") || m.equals("HEAD") || m.equals("OPTIONS")) return false;
        String p = path.endsWith("/") && path.length() > 1 ? path.substring(0, path.length() - 1) : path;
        if (p.startsWith("/api/roster/") || p.equals("/api/roster")) return true;
        return PROTECTED_EXACT_POST_PATHS.contains(p);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        if (!requiresAdmin(request.getMethod(), request.getRequestURI())) {
            filterChain.doFilter(request, response);
            return;
        }
        if (!tokenService.isConfigured()) {
            reject(response, HttpServletResponse.SC_SERVICE_UNAVAILABLE, "Admin not configured");
            return;
        }
        if (!tokenService.verifyAuthorizationHeader(request.getHeader("Authorization"))) {
            reject(response, HttpServletResponse.SC_UNAUTHORIZED, "Admin token required");
            return;
        }
        filterChain.doFilter(request, response);
    }

    private static void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.getWriter().write("{\"error\":\"" + message + "\"}");
    }
}
