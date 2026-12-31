package com.ecrbeachstays.customer;

import com.ecrbeachstays.auth.Access;
import com.ecrbeachstays.common.Db;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/wishlist")
class WishlistController {
    private final Db db;
    private final Access access;

    WishlistController(Db db, Access access) {
        this.db = db;
        this.access = access;
    }

    @GetMapping
    List<UUID> list() {
        return db.sql("select property_id from ecr.wishlist where customer_id = :c order by created_at desc", "c", access.me().id()).query(UUID.class).list();
    }

    @PutMapping("/{propertyId}")
    void add(@PathVariable UUID propertyId) {
        db.update("insert into ecr.wishlist (customer_id, property_id) values (:c, :p) on conflict do nothing", "c", access.me().id(), "p", propertyId);
    }

    @DeleteMapping("/{propertyId}")
    void remove(@PathVariable UUID propertyId) {
        db.update("delete from ecr.wishlist where customer_id = :c and property_id = :p", "c", access.me().id(), "p", propertyId);
    }
}
