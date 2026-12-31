package com.ecrbeachstays.common;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import java.sql.*;
import java.util.*;

/** Thin helper over JdbcClient: named parameters in, camelCase rows out. */
@Component
public class Db {
    private final JdbcClient jdbc;
    private final JsonMapper json;

    public Db(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /** Parameters are name, value pairs. */
    public JdbcClient.StatementSpec sql(String sql, Object... params) {
        JdbcClient.StatementSpec s = jdbc.sql(sql);
        for (int i = 0; i < params.length; i += 2) s = s.param((String) params[i], params[i + 1]);
        return s;
    }

    public int update(String sql, Object... params) {
        return sql(sql, params).update();
    }

    public List<Map<String, Object>> rows(String sql, Object... params) {
        return sql(sql, params).query(mapper).list();
    }

    public Optional<Map<String, Object>> row(String sql, Object... params) {
        return sql(sql, params).query(mapper).optional();
    }

    public <T> Optional<T> one(Class<T> type, String sql, Object... params) {
        return sql(sql, params).query(type).optional();
    }

    public boolean exists(String sql, Object... params) {
        return sql("select exists(" + sql + ")", params).query(Boolean.class).single();
    }

    public String json(Object value) {
        return json.writeValueAsString(value);
    }

    public <T> T fromJson(String value, Class<T> type) {
        return json.readValue(value, type);
    }

    /** Text array parameters are sent as JSON: use array(select jsonb_array_elements_text(:x::jsonb)). */
    private final RowMapper<Map<String, Object>> mapper = (rs, n) -> {
        ResultSetMetaData meta = rs.getMetaData();
        Map<String, Object> row = new LinkedHashMap<>();
        for (int i = 1; i <= meta.getColumnCount(); i++) {
            row.put(camel(meta.getColumnLabel(i)), value(rs, i, meta.getColumnTypeName(i)));
        }
        return row;
    };

    private Object value(ResultSet rs, int i, String type) throws SQLException {
        return switch (type) {
            case "json", "jsonb" -> rs.getString(i) == null ? null : json.readValue(rs.getString(i), Object.class);
            case "timestamptz" -> rs.getTimestamp(i) == null ? null : rs.getTimestamp(i).toInstant();
            case "date" -> rs.getObject(i, java.time.LocalDate.class);
            case "time" -> rs.getObject(i, java.time.LocalTime.class);
            default -> {
                Object v = rs.getObject(i);
                yield v instanceof java.sql.Array a ? Arrays.asList((Object[]) a.getArray()) : v;
            }
        };
    }

    private static String camel(String s) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) == '_' && i + 1 < s.length()) out.append(Character.toUpperCase(s.charAt(++i)));
            else out.append(s.charAt(i));
        }
        return out.toString();
    }
}
