package com.ecrbeachstays.auth;

import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

/** Who is calling, and what they may do. Roles come from our database, never from the token. */
@Component
public class Access {
    private static final String COLUMNS =
            "id, email, full_name, phone, role, can_edit_prices, can_approve_refunds, active";
    private final Db db;

    Access(Db db) {
        this.db = db;
    }

    /** The signed-in user. Their profile is created the first time they appear. */
    public Profile me() {
        if (!(SecurityContextHolder.getContext().getAuthentication() instanceof
                org.springframework.security.core.Authentication a) || !(a.getPrincipal() instanceof Jwt jwt)) {
            throw ApiException.forbidden();
        }
        UUID id = UUID.fromString(jwt.getSubject());
        String email = jwt.getClaimAsString("email");
        Profile p = find(id);
        if (p == null || !p.email().equals(email)) {
            Object name = jwt.getClaim("user_metadata") instanceof Map<?, ?> m ? m.get("full_name") : null;
            String fullName = name == null ? "" : name.toString();
            db.update("""
                    insert into ecr.profiles (id, email, full_name) values (:id, :email, :name)
                    on conflict (id) do update set email = excluded.email""",
                    "id", id, "email", email, "name", fullName.substring(0, Math.min(fullName.length(), 120)));
            p = find(id);
        }
        if (!p.active()) throw ApiException.forbidden();
        return p;
    }

    /** For public pages that show a little more to someone signed in. Null for visitors. */
    public static UUID visitorId() {
        return SecurityContextHolder.getContext().getAuthentication() instanceof org.springframework.security.core.Authentication a
                && a.getPrincipal() instanceof Jwt jwt ? UUID.fromString(jwt.getSubject()) : null;
    }

    private Profile find(UUID id) {
        return db.one(Profile.class, "select " + COLUMNS + " from ecr.profiles where id = :id", "id", id).orElse(null);
    }

    public Profile require(Permission permission) {
        Profile p = me();
        if (!permission.allows(p)) throw ApiException.forbidden();
        return p;
    }

    /** Also checks that managers and receptionists are assigned to the property. */
    public Profile require(Permission permission, UUID propertyId) {
        Profile p = require(permission);
        if (!p.seesAllProperties() && (propertyId == null || !db.exists(
                "select 1 from ecr.staff_properties where user_id = :u and property_id = :p", "u", p.id(), "p", propertyId))) {
            throw ApiException.forbidden();
        }
        return p;
    }

    /** SQL condition limiting a column to the properties returned by {@link #scope}. Needs the "scope" parameter. */
    public static String scoped(String column) {
        return " (:scope::text is null or " + column + " = any(string_to_array(:scope, ',')::uuid[])) ";
    }

    /** Properties the caller may list, comma separated. Null means all. */
    public String scope(Permission permission) {
        Profile p = require(permission);
        if (p.seesAllProperties()) return null;
        return db.sql("select property_id from ecr.staff_properties where user_id = :u", "u", p.id())
                .query(UUID.class).list().stream().map(UUID::toString).collect(Collectors.joining(","));
    }
}
