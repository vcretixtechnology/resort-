package com.ecrbeachstays.config;

import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.*;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jwt.*;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.*;
import org.springframework.security.oauth2.jwt.*;

import java.net.InetSocketAddress;
import java.util.*;

import static org.assertj.core.api.Assertions.*;

/** Real signature checks against a stand-in for Supabase's public key endpoint. */
class TokenTest {
    static HttpServer server;
    static ECKey key;
    static String url;
    static JwtDecoder decoder;

    @BeforeAll
    static void start() throws Exception {
        key = new ECKeyGenerator(Curve.P_256).keyID("k1").generate();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/auth/v1/.well-known/jwks.json", x -> {
            byte[] body = new JWKSet(key.toPublicJWK()).toString().getBytes();
            x.getResponseHeaders().add("Content-Type", "application/json");
            x.sendResponseHeaders(200, body.length);
            x.getResponseBody().write(body);
            x.close();
        });
        server.start();
        url = "http://127.0.0.1:" + server.getAddress().getPort();
        decoder = new SecurityConfig().jwtDecoder(new AppProperties(null, 15, false, "", List.of(), url, null, null, null, null, null));
    }

    @AfterAll
    static void stop() {
        server.stop(0);
    }

    static JWTClaimsSet.Builder claims() {
        return new JWTClaimsSet.Builder().subject(UUID.randomUUID().toString()).issuer(url + "/auth/v1").audience("authenticated")
                .claim("email", "a@example.com").claim("is_anonymous", false).expirationTime(new Date(System.currentTimeMillis() + 600_000));
    }

    static String token(ECKey with, JWTClaimsSet.Builder c) throws Exception {
        SignedJWT t = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.ES256).keyID("k1").build(), c.build());
        t.sign(new ECDSASigner(with));
        return t.serialize();
    }

    static void rejected(String token) {
        assertThatThrownBy(() -> decoder.decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    void acceptsOnlyGenuineEmailLogins() throws Exception {
        assertThat(decoder.decode(token(key, claims())).getClaimAsString("email")).isEqualTo("a@example.com");
        rejected(token(new ECKeyGenerator(Curve.P_256).generate(), claims()));
        rejected(token(key, claims().issuer("https://evil.supabase.co/auth/v1")));
        rejected(token(key, claims().audience("anon")));
        rejected(token(key, claims().claim("is_anonymous", true)));
        rejected(token(key, claims().claim("email", null)));
        rejected(token(key, claims().expirationTime(new Date(System.currentTimeMillis() - 600_000))));
        rejected(new PlainJWT(claims().build()).serialize());
        SignedJWT hs = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims().build());
        hs.sign(new MACSigner(key.toPublicJWK().toString().getBytes()));
        rejected(hs.serialize());
    }
}
