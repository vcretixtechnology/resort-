package com.ecrbeachstays.common;

import org.junit.jupiter.api.Test;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.transaction.CannotCreateTransactionException;

import static org.assertj.core.api.Assertions.assertThat;

/** When the database gives up on a crowded row, the guest is told to try again, not that the site is broken. */
class ApiErrorsTest {
    @Test
    void aCrowdedDatabaseAsksForARetry() {
        for (RuntimeException e : new RuntimeException[]{new CannotAcquireLockException("deadlock"), new CannotCreateTransactionException("pool"),
                new QueryTimeoutException("slow")}) {
            var p = new ApiErrors().busy(e);
            assertThat(p.getStatus()).isEqualTo(503);
            assertThat(p.getProperties()).containsEntry("code", "BUSY");
        }
    }
}
