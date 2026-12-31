package com.ecrbeachstays.auth;

import java.util.EnumSet;
import java.util.Set;

/** The role table from the project plan, in one place. */
public enum Permission {
    VIEW_BOOKINGS("OWNER", "MANAGER", "RECEPTIONIST", "ACCOUNTANT"),
    MANAGE_BOOKINGS("OWNER", "MANAGER", "RECEPTIONIST"),
    RECORD_PAYMENTS("OWNER", "MANAGER", "RECEPTIONIST", "ACCOUNTANT"),
    EDIT_PROPERTY("OWNER", "MANAGER"),
    EDIT_PRICES("OWNER"),          // plus managers with can_edit_prices
    APPROVE_REFUNDS("OWNER"),      // plus managers with can_approve_refunds
    VIEW_FINANCE("OWNER", "ACCOUNTANT", "MANAGER"), // managers see assigned properties only
    MANAGE_EXPENSES("OWNER", "ACCOUNTANT"),
    OWNER_ONLY("OWNER");

    private final Set<String> roles;

    Permission(String... roles) {
        this.roles = Set.of(roles);
    }

    boolean allows(Profile p) {
        if (!p.active()) return false;
        if (roles.contains(p.role())) return true;
        return p.role().equals("MANAGER")
                && (this == EDIT_PRICES && p.canEditPrices() || this == APPROVE_REFUNDS && p.canApproveRefunds());
    }

    static Set<Permission> of(Profile p) {
        EnumSet<Permission> set = EnumSet.noneOf(Permission.class);
        for (Permission x : values()) if (x.allows(p)) set.add(x);
        return set;
    }
}
