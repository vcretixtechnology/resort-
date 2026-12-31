package com.ecrbeachstays.property;

import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.UUID;

@Component
public class PropertyStore {
    private final Db db;

    PropertyStore(Db db) {
        this.db = db;
    }

    public Property get(UUID id) {
        return db.one(Property.class, "select " + Property.COLUMNS + " from ecr.properties where id = :id", "id", id)
                .orElseThrow(() -> ApiException.notFound("Property"));
    }

    /**
     * Everything that changes a property's occupancy takes this lock first, so changes happen one at a time.
     * The database constraint on room_occupancy remains the final guard.
     */
    public Property lock(UUID id) {
        return db.one(Property.class, "select " + Property.COLUMNS + " from ecr.properties where id = :id for update", "id", id)
                .orElseThrow(() -> ApiException.notFound("Property"));
    }

    public List<Property> active() {
        return db.sql("select " + Property.COLUMNS + " from ecr.properties where status = 'ACTIVE' order by name")
                .query(Property.class).list();
    }

    /** Rooms that still exist, including temporarily disabled ones. */
    public List<Property.Room> rooms(UUID propertyId) {
        return db.sql("select " + Property.Room.COLUMNS + " " + """
                 from ecr.rooms where property_id = :p and status <> 'ARCHIVED' order by sort_order, name""", "p", propertyId)
                .query(Property.Room.class).list();
    }
}
