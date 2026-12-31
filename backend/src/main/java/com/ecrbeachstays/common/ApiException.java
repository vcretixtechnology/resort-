package com.ecrbeachstays.common;

import org.springframework.http.HttpStatus;

/** An error that is safe to show to the user. The code lets the frontend react to it. */
public class ApiException extends RuntimeException {
    public final HttpStatus status;
    public final String code;

    public ApiException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public static ApiException invalid(String code, String message) {
        return new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, code, message);
    }

    public static ApiException conflict(String code, String message) {
        return new ApiException(HttpStatus.CONFLICT, code, message);
    }

    public static ApiException notFound(String what) {
        return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", what + " was not found");
    }

    public static ApiException forbidden() {
        return new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "You do not have permission to do this");
    }

    public static ApiException notConfigured(String what) {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "NOT_CONFIGURED", what + " is not set up yet");
    }
}
