package com.voxelhaven.server;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;

/**
 * Deterministic regression tests for {@link CoalescingSnapshotWriter}: slow-disk coalescing,
 * final-flush ordering under backlog, failure backoff/retry and explicit flush failure handling.
 */
public final class CoalescingSnapshotWriterSelfTest {
    private CoalescingSnapshotWriterSelfTest() {
    }

    public static void main(String[] args) throws Exception {
        testCoalescesToLatestSnapshotUnderBacklog();
        testFlushFinalWaitsForExactFinalSnapshot();
        testFailureBackoffAndRetryTrigger();
        testFlushFinalReportsFailureExplicitly();
        testFlushFinalCancelsPendingRetryAndRejectsLaterPublishes();
        System.out.println("CoalescingSnapshotWriterSelfTest: all tests passed");
    }

    private static ExecutorService newIo() {
        return Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "coalesce-test-io");
            t.setDaemon(true);
            return t;
        });
    }

    private static ScheduledExecutorService newRetry() {
        return Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "coalesce-test-retry");
            t.setDaemon(true);
            return t;
        });
    }

    private static void testCoalescesToLatestSnapshotUnderBacklog() throws Exception {
        ExecutorService io = newIo();
        ScheduledExecutorService retry = newRetry();
        try {
            CountDownLatch firstStarted = new CountDownLatch(1);
            CountDownLatch releaseFirst = new CountDownLatch(1);
            List<String> written = Collections.synchronizedList(new ArrayList<>());
            AtomicInteger writes = new AtomicInteger();

            CoalescingSnapshotWriter writer = new CoalescingSnapshotWriter(
                    snapshot -> {
                        if (writes.incrementAndGet() == 1) {
                            firstStarted.countDown();
                            if (!releaseFirst.await(5, TimeUnit.SECONDS)) {
                                throw new IOException("timed out waiting for slow disk release");
                            }
                        }
                        written.add(snapshot);
                    },
                    (message, error) -> {
                        throw new AssertionError("unexpected persistence error: " + message, error);
                    },
                    () -> {
                        throw new AssertionError("unexpected retry trigger");
                    },
                    io,
                    retry,
                    10,
                    50
            );

            writer.publish("v0");
            assertTrue(firstStarted.await(5, TimeUnit.SECONDS), "first slow write should start");
            for (int i = 1; i <= 200; i++) {
                writer.publish("v" + i);
            }
            releaseFirst.countDown();
            awaitCondition(() -> written.size() >= 2, 5000, "expected second coalesced write");
            Thread.sleep(100);

            synchronized (written) {
                assertEquals(2, written.size(), "slow disk should bound writes to initial + latest: " + written);
                assertEquals("v0", written.get(0), "first write");
                assertEquals("v200", written.get(1), "coalesced latest snapshot");
            }
        } finally {
            io.shutdownNow();
            retry.shutdownNow();
        }
    }

    private static void testFlushFinalWaitsForExactFinalSnapshot() throws Exception {
        ExecutorService io = newIo();
        ScheduledExecutorService retry = newRetry();
        try {
            CountDownLatch firstStarted = new CountDownLatch(1);
            CountDownLatch releaseFirst = new CountDownLatch(1);
            List<String> written = Collections.synchronizedList(new ArrayList<>());
            AtomicInteger writes = new AtomicInteger();

            CoalescingSnapshotWriter writer = new CoalescingSnapshotWriter(
                    snapshot -> {
                        if (writes.incrementAndGet() == 1) {
                            firstStarted.countDown();
                            if (!releaseFirst.await(5, TimeUnit.SECONDS)) {
                                throw new IOException("timed out waiting for slow disk release");
                            }
                        }
                        written.add(snapshot);
                    },
                    (message, error) -> {
                        throw new AssertionError("unexpected persistence error: " + message, error);
                    },
                    () -> {
                        throw new AssertionError("unexpected retry trigger");
                    },
                    io,
                    retry,
                    10,
                    50
            );

            writer.publish("old");
            assertTrue(firstStarted.await(5, TimeUnit.SECONDS), "slow write should start");
            writer.publish("pending-stale");
            AtomicReference<Boolean> flushResult = new AtomicReference<>();
            Thread flusher = new Thread(() -> flushResult.set(writer.flushFinal("final", 5000)), "flush-caller");
            flusher.start();
            Thread.sleep(50);
            releaseFirst.countDown();
            flusher.join(5000);

            assertEquals(Boolean.TRUE, flushResult.get(), "flushFinal should succeed");
            synchronized (written) {
                assertTrue(!written.isEmpty(), "expected at least one write");
                assertEquals("final", written.get(written.size() - 1), "final snapshot must be the last write: " + written);
            }
        } finally {
            io.shutdownNow();
            retry.shutdownNow();
        }
    }

    private static void testFailureBackoffAndRetryTrigger() throws Exception {
        ExecutorService io = newIo();
        ScheduledExecutorService retry = newRetry();
        try {
            List<String> written = Collections.synchronizedList(new ArrayList<>());
            AtomicInteger attempts = new AtomicInteger();
            AtomicInteger triggers = new AtomicInteger();
            AtomicInteger errors = new AtomicInteger();
            AtomicReference<CoalescingSnapshotWriter> writerRef = new AtomicReference<>();

            CoalescingSnapshotWriter writer = new CoalescingSnapshotWriter(
                    snapshot -> {
                        if (attempts.incrementAndGet() <= 2) {
                            throw new IOException("simulated disk full");
                        }
                        written.add(snapshot);
                    },
                    (message, error) -> errors.incrementAndGet(),
                    () -> {
                        int n = triggers.incrementAndGet();
                        writerRef.get().publish("retry" + n);
                    },
                    io,
                    retry,
                    15,
                    100
            );
            writerRef.set(writer);

            writer.publish("v0");
            awaitCondition(() -> written.contains("retry2"), 5000, "third attempt should persist latest re-snapshot");

            assertEquals(2, triggers.get(), "retry trigger count");
            assertEquals(2, errors.get(), "failure notifications before success");
            synchronized (written) {
                assertEquals(1, written.size(), "only successful write recorded: " + written);
                assertEquals("retry2", written.get(0), "latest re-snapshot persisted");
            }
        } finally {
            io.shutdownNow();
            retry.shutdownNow();
        }
    }

    private static void testFlushFinalReportsFailureExplicitly() throws Exception {
        ExecutorService io = newIo();
        ScheduledExecutorService retry = newRetry();
        try {
            AtomicInteger errors = new AtomicInteger();
            CoalescingSnapshotWriter writer = new CoalescingSnapshotWriter(
                    snapshot -> {
                        throw new IOException("simulated read-only disk");
                    },
                    (message, error) -> errors.incrementAndGet(),
                    () -> {
                    },
                    io,
                    retry,
                    10,
                    50
            );

            assertFalse(writer.flushFinal("final", 2000), "flushFinal must return false on write failure");
            assertTrue(errors.get() >= 1, "failure should be reported to error listener");
        } finally {
            io.shutdownNow();
            retry.shutdownNow();
        }

        ExecutorService slowIo = newIo();
        ScheduledExecutorService slowRetry = newRetry();
        try {
            AtomicInteger errors = new AtomicInteger();
            CoalescingSnapshotWriter slowWriter = new CoalescingSnapshotWriter(
                    snapshot -> Thread.sleep(500),
                    (message, error) -> errors.incrementAndGet(),
                    () -> {
                    },
                    slowIo,
                    slowRetry,
                    10,
                    50
            );

            assertFalse(slowWriter.flushFinal("final", 50), "flushFinal must fail when timeout elapses");
            assertTrue(errors.get() >= 1, "timeout should be reported to error listener");
        } finally {
            slowIo.shutdownNow();
            slowRetry.shutdownNow();
        }
    }

    private static void testFlushFinalCancelsPendingRetryAndRejectsLaterPublishes() throws Exception {
        ExecutorService io = newIo();
        ScheduledExecutorService retry = newRetry();
        try {
            List<String> written = Collections.synchronizedList(new ArrayList<>());
            AtomicInteger failures = new AtomicInteger();
            AtomicInteger errors = new AtomicInteger();
            AtomicInteger triggers = new AtomicInteger();
            AtomicReference<CoalescingSnapshotWriter> writerRef = new AtomicReference<>();

            CoalescingSnapshotWriter writer = new CoalescingSnapshotWriter(
                    snapshot -> {
                        if (failures.incrementAndGet() == 1) {
                            throw new IOException("transient failure");
                        }
                        written.add(snapshot);
                    },
                    (message, error) -> errors.incrementAndGet(),
                    () -> {
                        triggers.incrementAndGet();
                        writerRef.get().publish("retry");
                    },
                    io,
                    retry,
                    200,
                    400
            );
            writerRef.set(writer);

            writer.publish("first");
            awaitCondition(() -> errors.get() >= 1, 2000, "initial failure should schedule a retry");

            assertTrue(writer.flushFinal("final", 2000), "flushFinal should succeed");
            // Late publish from an obsolete owner must be ignored after flushFinal().
            writer.publish("late-publish");
            // Wait well past the originally scheduled 200ms retry window.
            Thread.sleep(450);

            assertEquals(0, triggers.get(), "queued retry trigger must be cancelled by flushFinal");
            synchronized (written) {
                assertEquals(1, written.size(), "nothing may be written after final flush: " + written);
                assertEquals("final", written.get(0), "only the final snapshot should be persisted");
            }
        } finally {
            io.shutdownNow();
            retry.shutdownNow();
        }
    }

    private static void awaitCondition(BooleanSupplier condition, long timeoutMs, String message) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        while (System.nanoTime() < deadline) {
            if (condition.getAsBoolean()) {
                return;
            }
            Thread.sleep(10);
        }
        throw new AssertionError("Timed out: " + message);
    }

    private static void assertTrue(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }

    private static void assertFalse(boolean condition, String message) {
        if (condition) {
            throw new AssertionError(message);
        }
    }

    private static void assertEquals(Object expected, Object actual, String message) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(message + " (expected=" + expected + ", actual=" + actual + ")");
        }
    }
}
