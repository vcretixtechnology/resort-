package com.ecrbeachstays.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.http.*;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;

@RestControllerAdvice
class ApiErrors extends ResponseEntityExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiErrors.class);

    @ExceptionHandler(ApiException.class)
    ProblemDetail api(ApiException e) {
        return problem(e.status, e.code, e.getMessage());
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ProblemDetail constraint(DataIntegrityViolationException e) {
        String state = e.getMostSpecificCause() instanceof SQLException s ? s.getSQLState() : "";
        log.warn("Database constraint {}: {}", state, e.getMostSpecificCause().getMessage());
        return switch (state == null ? "" : state) {
            case "23P01" -> problem(HttpStatus.CONFLICT, "DATES_UNAVAILABLE", "Those dates have just been taken. Please choose other dates.");
            case "23505" -> problem(HttpStatus.CONFLICT, "ALREADY_EXISTS", "This already exists");
            case "23503" -> problem(HttpStatus.UNPROCESSABLE_CONTENT, "INVALID_REFERENCE", "A linked record does not exist, or this record is still in use");
            default -> problem(HttpStatus.UNPROCESSABLE_CONTENT, "INVALID_DATA", "Some of the values are not allowed");
        };
    }

    /** Too many people on the same row, or no free connection. Nothing was saved, so repeating the request is safe. */
    @ExceptionHandler({ConcurrencyFailureException.class, CannotCreateTransactionException.class, DataAccessResourceFailureException.class,
            QueryTimeoutException.class})
    ProblemDetail busy(RuntimeException e) {
        log.warn("Database busy: {}", e.toString());
        return problem(HttpStatus.SERVICE_UNAVAILABLE, "BUSY", "We are busy right now. Please try again in a moment.");
    }

    @ExceptionHandler(Exception.class)
    ProblemDetail unexpected(Exception e) {
        log.error("Unexpected error", e);
        return problem(HttpStatus.INTERNAL_SERVER_ERROR, "SERVER_ERROR", "Something went wrong. Please try again.");
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException e, HttpHeaders h,
                                                                  HttpStatusCode s, WebRequest r) {
        Map<String, String> fields = new LinkedHashMap<>();
        e.getBindingResult().getFieldErrors().forEach(f -> fields.putIfAbsent(f.getField(), f.getDefaultMessage()));
        ProblemDetail p = problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Please check the highlighted fields");
        p.setProperty("fields", fields);
        return ResponseEntity.badRequest().body(p);
    }

    private static ProblemDetail problem(HttpStatus status, String code, String detail) {
        ProblemDetail p = ProblemDetail.forStatusAndDetail(status, detail);
        p.setProperty("code", code);
        return p;
    }
}
