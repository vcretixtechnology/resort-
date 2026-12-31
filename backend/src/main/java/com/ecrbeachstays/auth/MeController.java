package com.ecrbeachstays.auth;

import com.ecrbeachstays.common.Db;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/me")
class MeController {
    record UpdateMe(@NotBlank @Size(max = 120) String fullName,
                    @Pattern(regexp = "^$|^\\+?[0-9 -]{7,20}$", message = "is not a valid phone number") String phone) {}

    private final Access access;
    private final Db db;

    MeController(Access access, Db db) {
        this.access = access;
        this.db = db;
    }

    @GetMapping
    Map<String, Object> me() {
        Profile p = access.me();
        return Map.of("profile", p, "permissions", Permission.of(p));
    }

    @PutMapping
    Map<String, Object> update(@Valid @RequestBody UpdateMe in) {
        db.update("update ecr.profiles set full_name = :n, phone = nullif(:p::text, '') where id = :id",
                "n", in.fullName().trim(), "p", in.phone(), "id", access.me().id());
        return me();
    }

    @GetMapping("/notifications")
    List<Map<String, Object>> notifications() {
        return db.rows("""
                select id, type, title, body, booking_id, read_at, created_at from ecr.notifications
                where user_id = :u order by created_at desc limit 50""", "u", access.me().id());
    }

    @PostMapping("/notifications/read")
    void read() {
        db.update("update ecr.notifications set read_at = now() where user_id = :u and read_at is null", "u", access.me().id());
    }
}
