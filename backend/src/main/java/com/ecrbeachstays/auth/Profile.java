package com.ecrbeachstays.auth;

import java.util.UUID;

public record Profile(UUID id, String email, String fullName, String phone, String role,
                      boolean canEditPrices, boolean canApproveRefunds, boolean active) {
    public boolean seesAllProperties() {
        return role.equals("OWNER") || role.equals("ACCOUNTANT");
    }
}
