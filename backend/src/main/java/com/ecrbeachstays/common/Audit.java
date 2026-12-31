package com.ecrbeachstays.common;

import org.springframework.stereotype.Component;

import java.util.UUID;

/** Activity history: who changed what. Call inside the same transaction as the change. */
@Component
public class Audit {
    private final Db db;

    Audit(Db db) {
        this.db = db;
    }

    public void log(UUID actor, String action, String entity, Object id, UUID propertyId, Object details) {
        db.update("""
                insert into ecr.audit_log (actor_id, action, entity, entity_id, property_id, details)
                values (:actor, :action, :entity, :id, :property, :details::jsonb)""",
                "actor", actor, "action", action, "entity", entity, "id", id == null ? null : id.toString(),
                "property", propertyId, "details", details == null ? null : db.json(details));
    }
}
