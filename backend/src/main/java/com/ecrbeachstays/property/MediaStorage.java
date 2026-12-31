package com.ecrbeachstays.property;

import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.config.AppProperties;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.*;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import java.net.URI;
import java.time.Duration;
import java.util.*;

/**
 * Photos and videos live in Supabase Storage (bucket "gallery", see data/storage-2026-12-30.sql), or in Cloudflare R2 once its
 * keys are set. The browser uploads straight to the storage: to Supabase with the sign-in of the staff member, to R2 with a
 * short-lived link. Files in Supabase start with "villas/", those in R2 with "properties/", so both can be used side by side.
 */
@Component
public class MediaStorage {
    private static final Map<String, String> TYPES = Map.of("image/jpeg", "jpg", "image/png", "png", "image/webp", "webp",
            "image/avif", "avif", "video/mp4", "mp4", "video/webm", "webm", "video/quicktime", "mov");
    private static final long MB = 1024 * 1024;

    private static final String SUPABASE = "villas/";

    /** With signIn, the browser sends a POST with its own Supabase sign-in, otherwise a plain PUT. */
    public record Upload(String key, String url, String contentType, boolean signIn) {}

    private final AppProperties.R2 r2;
    private final String supabase;
    private final Db db;
    private final S3Client s3;
    private final S3Presigner presigner;

    MediaStorage(AppProperties app, Db db) {
        this.r2 = app.r2();
        this.supabase = app.supabaseUrl().replaceAll("/+$", "") + "/storage/v1/object/";
        this.db = db;
        if (r2.configured()) {
            var credentials = StaticCredentialsProvider.create(AwsBasicCredentials.create(r2.accessKey(), r2.secretKey()));
            var pathStyle = S3Configuration.builder().pathStyleAccessEnabled(true).build();
            s3 = S3Client.builder().endpointOverride(URI.create(r2.endpoint())).region(Region.of("auto")).credentialsProvider(credentials)
                    .serviceConfiguration(pathStyle).requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED).build();
            presigner = S3Presigner.builder().endpointOverride(URI.create(r2.endpoint())).region(Region.of("auto"))
                    .credentialsProvider(credentials).serviceConfiguration(pathStyle).s3Client(s3).build();
        } else {
            s3 = null;
            presigner = null;
        }
    }

    Upload prepareUpload(UUID propertyId, String contentType, long size) {
        String extension = TYPES.get(contentType);
        if (extension == null) throw ApiException.invalid("FILE_TYPE", "Use JPG, PNG, WebP or AVIF photos, or MP4, WebM or MOV videos");
        long limit = contentType.startsWith("image/") ? 20 * MB : presigner == null ? 50 * MB : 300 * MB;
        if (size > limit) throw ApiException.invalid("FILE_TOO_LARGE", "This file is larger than " + limit / MB + " MB");
        String file = propertyId + "/" + UUID.randomUUID() + "." + extension;
        if (presigner == null) return new Upload(SUPABASE + file, supabase + "gallery/" + SUPABASE + file, contentType, true);
        String key = "properties/" + file;
        String url = presigner.presignPutObject(b -> b.signatureDuration(Duration.ofMinutes(15))
                .putObjectRequest(o -> o.bucket(r2.bucket()).key(key).contentType(contentType).contentLength(size))).url().toString();
        return new Upload(key, url, contentType, false);
    }

    /** Deletes from R2 and returns the addresses in Supabase, which only the browser of the staff member may delete. */
    List<String> delete(List<String> keys) {
        List<String> left = new ArrayList<>();
        for (String key : keys) {
            if (key.startsWith(SUPABASE)) left.add(supabase + "gallery/" + key);
            else if (s3 != null) s3.deleteObject(b -> b.bucket(r2.bucket()).key(key));
        }
        return left;
    }

    public String url(String key) {
        if (key == null) return null;
        return key.startsWith(SUPABASE) ? supabase + "public/gallery/" + key : r2.publicUrl().replaceAll("/+$", "") + "/" + key;
    }

    /** Puts addresses in place of the keys. */
    public List<Map<String, Object>> withUrls(List<Map<String, Object>> rows) {
        rows.forEach(r -> {
            String url = url((String) r.remove("storageKey")), preview = url((String) r.remove("previewKey"));
            r.put("url", url);
            r.put("previewUrl", preview == null && "IMAGE".equals(r.get("kind")) ? url : preview);
        });
        return rows;
    }

    public List<Map<String, Object>> list(UUID propertyId) {
        return withUrls(db.rows("""
                select id, room_id, kind, storage_key, preview_key, alt_text, category, width, height, sort_order from ecr.media
                where property_id = :p order by sort_order, created_at""", "p", propertyId));
    }

    @PreDestroy
    void close() {
        if (s3 != null) {
            presigner.close();
            s3.close();
        }
    }
}
