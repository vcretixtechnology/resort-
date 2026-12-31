package com.ecrbeachstays.payment;

import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.config.AppProperties;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.YearMonth;
import java.util.*;
import java.util.stream.StreamSupport;

@Component
class RazorpayGateway implements PaymentGateway {
    private final RestClient http;
    private final boolean configured;

    RazorpayGateway(AppProperties app, RestClient.Builder builder) {
        var keys = app.razorpay();
        configured = keys.configured();
        var requests = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
        requests.setReadTimeout(Duration.ofSeconds(20));
        http = builder.requestFactory(requests).baseUrl("https://api.razorpay.com/v1")
                .defaultHeaders(h -> h.setBasicAuth(keys.keyId(), keys.keySecret(), StandardCharsets.UTF_8))
                // 409 means "still processing", which is worth retrying
                .defaultStatusHandler(s -> s.is4xxClientError() && s.value() != 409 && s.value() != 429 && s.value() != 401,
                        (req, res) -> {
                            throw new Rejected(new String(res.getBody().readAllBytes(), StandardCharsets.UTF_8));
                        })
                .build();
    }

    private RestClient http() {
        if (!configured) throw ApiException.notConfigured("Online payment");
        return http;
    }

    @Override
    public String createOrder(long amount, String receipt, Map<String, String> notes) {
        return http().post().uri("/orders")
                .body(Map.of("amount", amount, "currency", "INR", "receipt", receipt, "notes", notes))
                .retrieve().body(JsonNode.class).path("id").asString();
    }

    @Override
    public GatewayPayment payment(String id) {
        return toPayment(http().get().uri("/payments/{id}", id).retrieve().body(JsonNode.class));
    }

    @Override
    public List<GatewayPayment> paymentsForOrder(String orderId) {
        return items(http().get().uri("/orders/{id}/payments", orderId).retrieve().body(JsonNode.class))
                .stream().map(RazorpayGateway::toPayment).toList();
    }

    @Override
    public GatewayPayment capture(String id, long amount) {
        return toPayment(http().post().uri("/payments/{id}/capture", id).body(Map.of("amount", amount, "currency", "INR"))
                .retrieve().body(JsonNode.class));
    }

    @Override
    public GatewayRefund refund(String paymentId, long amount, String key) {
        JsonNode r = http().post().uri("/payments/{id}/refund", paymentId).header("X-Refund-Idempotency", key)
                .body(Map.of("amount", amount, "speed", "normal")).retrieve().body(JsonNode.class);
        return new GatewayRefund(r.path("id").asString(), r.path("status").asString());
    }

    @Override
    public String refundStatus(String refundId) {
        return http().get().uri("/refunds/{id}", refundId).retrieve().body(JsonNode.class).path("status").asString();
    }

    @Override
    public List<SettledPayment> settledPayments(YearMonth month) {
        List<SettledPayment> out = new ArrayList<>();
        int page = 1000;
        for (int skip = 0; ; skip += page) {
            int from = skip;
            List<JsonNode> rows = items(http().get().uri(u -> u.path("/settlements/recon/combined")
                    .queryParam("year", month.getYear()).queryParam("month", String.format("%02d", month.getMonthValue()))
                    .queryParam("count", page).queryParam("skip", from).build()).retrieve().body(JsonNode.class));
            for (JsonNode r : rows) {
                if (r.path("type").asString().equals("payment") && r.path("settled").asBoolean() && r.path("settled_at").isNumber()) {
                    out.add(new SettledPayment(r.path("entity_id").asString(), r.path("settlement_id").asString(),
                            Instant.ofEpochSecond(r.path("settled_at").asLong()), r.path("fee").asLong()));
                }
            }
            if (rows.size() < page) return out;
        }
    }

    static GatewayPayment toPayment(JsonNode n) {
        return new GatewayPayment(n.path("id").asString(), n.path("order_id").asString(""), n.path("status").asString(),
                n.path("amount").asLong(), n.path("fee").asLong(0));
    }

    private static List<JsonNode> items(JsonNode n) {
        return StreamSupport.stream(n.path("items").spliterator(), false).toList();
    }
}
