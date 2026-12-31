package com.ecrbeachstays.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import static java.nio.charset.StandardCharsets.UTF_8;

/**
 * Keeps one visitor from slowing the service down for everyone: too many requests are refused, and so are large bodies, which
 * would otherwise fill the memory. Photos and videos never come through here. Counts are per server instance.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 100) // before the sign-in is checked, which costs work too
class RequestLimits extends OncePerRequestFilter {
    static final int MAX_BODY = 1024 * 1024;
    private static final int POSTS_WITHOUT_LOGIN = 30, ALL = 600; // per minute and address
    private final ConcurrentHashMap<String, AtomicInteger> hits = new ConcurrentHashMap<>();
    private volatile long minute;
    private final String siteKeyHash;

    RequestLimits(@Value("${app.site-key-hash}") String siteKeyHash) {
        this.siteKeyHash = siteKeyHash;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest r) {
        return !r.getRequestURI().startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        long now = System.currentTimeMillis() / 60_000;
        if (now != minute) {
            minute = now;
            hits.clear();
        }
        String who = visitor(req);
        if (who == null) {
            refuse(res, 403, "WRONG_ADDRESS", "Please use our website.");
            return;
        }
        // Razorpay reports many payments from the same few addresses: never refuse those
        boolean webhook = req.getRequestURI().startsWith("/api/webhooks/");
        boolean open = "POST".equals(req.getMethod()) && req.getRequestURI().startsWith("/api/public/");
        if (!webhook && over(who, ALL) || open && over("post " + who, POSTS_WITHOUT_LOGIN)) {
            refuse(res, 429, "TOO_MANY_REQUESTS", "Please wait a minute and try again.");
            return;
        }
        if (req.getContentLengthLong() > MAX_BODY) {
            refuse(res, 413, "TOO_LARGE", "This request is too large.");
            return;
        }
        chain.doFilter(req.getContentLengthLong() < 0 ? new Limited(req) : req, res);
    }

    /**
     * Every visitor of the website comes through its Worker (cloudflare/site.js), which names the real address and proves itself
     * with a key. Only the SHA-256 of that key is known here. Online there is no other way in; without a hash (on a computer, in
     * tests) everybody may ask directly.
     *
     * @return null for someone who goes around the website
     */
    private String visitor(HttpServletRequest req) {
        if (siteKeyHash.isBlank()) return req.getRemoteAddr();
        String key = req.getHeader("X-Site-Key"), address = req.getHeader("X-Visitor");
        if (key == null || !MessageDigest.isEqual(siteKeyHash.getBytes(UTF_8), sha256(key).getBytes(UTF_8))) return null;
        return address == null || address.isBlank() ? req.getRemoteAddr() : address;
    }

    static String sha256(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e); // every Java has it
        }
    }

    private boolean over(String key, int limit) {
        return hits.computeIfAbsent(key, k -> new AtomicInteger()).incrementAndGet() > limit;
    }

    private static void refuse(HttpServletResponse res, int status, String code, String detail) throws IOException {
        res.setStatus(status);
        res.setContentType("application/problem+json");
        res.getWriter().write("{\"status\":" + status + ",\"code\":\"" + code + "\",\"detail\":\"" + detail + "\"}");
    }

    /** A body sent in pieces does not say how long it is, so it is counted while it is read. */
    private static class Limited extends HttpServletRequestWrapper {
        private ServletInputStream counted;

        Limited(HttpServletRequest request) {
            super(request);
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (counted == null) counted = new Counted(super.getInputStream());
            return counted;
        }
    }

    private static class Counted extends ServletInputStream {
        private final ServletInputStream in;
        private long read;

        Counted(ServletInputStream in) {
            this.in = in;
        }

        private int count(int bytes) throws IOException {
            if (bytes > 0 && (read += bytes) > MAX_BODY) throw new IOException("Request body is too large");
            return bytes;
        }

        @Override
        public int read() throws IOException {
            int b = in.read();
            if (b >= 0) count(1);
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            return count(in.read(b, off, len));
        }

        @Override
        public boolean isFinished() {
            return in.isFinished();
        }

        @Override
        public boolean isReady() {
            return in.isReady();
        }

        @Override
        public void setReadListener(ReadListener listener) {
            in.setReadListener(listener);
        }
    }
}
