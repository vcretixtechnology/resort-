package com.ecrbeachstays.config;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.io.IOException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** One visitor cannot fill the memory or keep the service busy for everyone else. */
class RequestLimitsTest {
    private final RequestLimits limits = new RequestLimits(RequestLimits.sha256("the key"));

    private int send(String method, String path, String from, byte[] body) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest(method, path);
        req.setRemoteAddr(from);
        req.setContent(body);
        MockHttpServletResponse res = new MockHttpServletResponse();
        limits.doFilter(req, res, (a, b) -> a.getInputStream().readAllBytes());
        return res.getStatus();
    }

    private int visit(String visitor, String key) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/public/quote");
        req.setRemoteAddr("5.5.5.5"); // the Worker of the website, the same for everybody
        req.addHeader("X-Visitor", visitor);
        req.addHeader("X-Site-Key", key);
        MockHttpServletResponse res = new MockHttpServletResponse();
        limits.doFilter(req, res, (a, b) -> { });
        return res.getStatus();
    }

    @Test
    void visitorsOfTheWebsiteAreCountedOneByOneButOnlyWithTheKey() throws Exception {
        for (int i = 0; i < 30; i++) assertThat(visit("6.6.6.6", "the key")).isEqualTo(200);
        assertThat(visit("6.6.6.6", "the key")).isEqualTo(429);
        assertThat(visit("7.7.7.7", "the key")).isEqualTo(200);
        for (int i = 0; i < 30; i++) assertThat(visit("8.8.8." + i, "a guess")).isEqualTo(200);
        assertThat(visit("9.9.9.9", "a guess")).isEqualTo(429); // a made-up address does not help
    }

    @Test
    void largeBodiesAreRefusedBeforeTheyAreRead() throws Exception {
        assertThat(send("POST", "/api/webhooks/razorpay", "1.1.1.1", new byte[RequestLimits.MAX_BODY])).isEqualTo(200);
        assertThat(send("POST", "/api/webhooks/razorpay", "1.1.1.1", new byte[RequestLimits.MAX_BODY + 1])).isEqualTo(413);
    }

    @Test
    void aLargeBodyThatHidesItsLengthIsCutOff() {
        MockHttpServletRequest hidden = new MockHttpServletRequest("PUT", "/api/me") {
            @Override
            public long getContentLengthLong() {
                return -1;
            }
        };
        hidden.setContent(new byte[RequestLimits.MAX_BODY + 1]);
        assertThatThrownBy(() -> limits.doFilter(hidden, new MockHttpServletResponse(),
                (a, b) -> ((HttpServletRequest) a).getInputStream().readAllBytes())).isInstanceOf(IOException.class);
    }

    @Test
    void tooManyRequestsAreRefusedForThatAddressOnly() throws Exception {
        for (int i = 0; i < 30; i++) assertThat(send("POST", "/api/public/quote", "2.2.2.2", new byte[2])).isEqualTo(200);
        assertThat(send("POST", "/api/public/quote", "2.2.2.2", new byte[2])).isEqualTo(429);
        assertThat(send("GET", "/api/public/config", "2.2.2.2", null)).isEqualTo(200); // reading still works
        assertThat(send("POST", "/api/public/quote", "3.3.3.3", new byte[2])).isEqualTo(200);
        for (int i = 0; i < 600; i++) send("GET", "/api/public/properties", "4.4.4.4", null);
        assertThat(send("GET", "/api/public/properties", "4.4.4.4", null)).isEqualTo(429);
        assertThat(send("POST", "/api/webhooks/razorpay", "4.4.4.4", new byte[2])).isEqualTo(200); // payments always get through
    }
}
