package com.ecrbeachstays.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.ZoneId;
import java.util.List;

@ConfigurationProperties("app")
public record AppProperties(
        ZoneId timezone,
        int holdMinutes,
        boolean jobsEnabled,
        String frontendUrl,
        List<String> corsOrigins,
        String supabaseUrl,
        Razorpay razorpay,
        R2 r2,
        Mail mail,
        WhatsApp whatsapp,
        Sms sms) {

    public record Razorpay(String keyId, String keySecret, String webhookSecret) {
        public boolean configured() {
            return !keyId.isBlank() && !keySecret.isBlank();
        }
    }

    public record R2(String endpoint, String bucket, String accessKey, String secretKey, String publicUrl) {
        public boolean configured() {
            return !endpoint.isBlank() && !bucket.isBlank() && !accessKey.isBlank() && !secretKey.isBlank();
        }
    }

    public record Mail(String resendKey, String from) {
        public boolean configured() {
            return !resendKey.isBlank() && !from.isBlank();
        }
    }

    /** WhatsApp Cloud API of Meta. `owner` holds the numbers that hear about each online payment, with country code. */
    public record WhatsApp(String url, String token, String phoneId, String template, String language, List<String> owner) {
        public boolean configured() {
            return !token.isBlank() && !phoneId.isBlank() && !owner.isEmpty();
        }
    }

    /** Normal SMS through Fast2SMS. `owner` holds the Indian numbers that hear about each online payment. */
    public record Sms(String url, String key, List<String> owner) {
        public boolean configured() {
            return !key.isBlank() && !owner.isEmpty();
        }
    }
}
