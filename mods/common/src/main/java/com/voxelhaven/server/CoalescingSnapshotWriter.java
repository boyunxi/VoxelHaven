package com.voxelhaven.server;

import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Coalescing single-slot snapshot writer for slow disks.
 *
 * <p>At most one un-written snapshot is kept in memory: publishing a newer snapshot replaces the
 * older pending one, so a slow disk can never grow an unbounded queue of full-state JSON copies.
 * A failure discards the stale snapshot, notifies the listener with backoff and invokes
 * {@code retryTrigger} so the owner can re-snapshot the latest in-memory state.</p>
 */
public final class CoalescingSnapshotWriter {
    @FunctionalInterface
    public interface SnapshotWriter {
        void write(String snapshot) throws Exception;
    }

    @FunctionalInterface
    public interface ErrorListener {
        void onError(String message, Throwable error);
    }

    private final SnapshotWriter snapshotWriter;
    private final ErrorListener errorListener;
    private final Runnable retryTrigger;
    private final ExecutorService ioExecutor;
    private final ScheduledExecutorService retryScheduler;
    private final long initialRetryDelayMs;
    private final long maxRetryDelayMs;

    private String pendingSnapshot;
    private boolean drainScheduled;
    private boolean retryScheduled;
    private int retryAttempt;

    public CoalescingSnapshotWriter(
            SnapshotWriter snapshotWriter,
            ErrorListener errorListener,
            Runnable retryTrigger,
            ExecutorService ioExecutor,
            ScheduledExecutorService retryScheduler,
            long initialRetryDelayMs,
            long maxRetryDelayMs) {
        this.snapshotWriter = snapshotWriter;
        this.errorListener = errorListener;
        this.retryTrigger = retryTrigger;
        this.ioExecutor = ioExecutor;
        this.retryScheduler = retryScheduler;
        this.initialRetryDelayMs = Math.max(1L, initialRetryDelayMs);
        this.maxRetryDelayMs = Math.max(this.initialRetryDelayMs, maxRetryDelayMs);
    }

    /**
     * Stores the latest snapshot in the single pending slot (older un-written snapshots are
     * dropped) and schedules the drain loop if it is not already active.
     */
    public void publish(String snapshot) {
        boolean scheduleDrain;
        synchronized (this) {
            pendingSnapshot = snapshot;
            scheduleDrain = !drainScheduled;
            if (scheduleDrain) {
                drainScheduled = true;
            }
        }
        if (scheduleDrain) {
            ioExecutor.execute(this::drain);
        }
    }

    private void drain() {
        while (true) {
            String next;
            synchronized (this) {
                next = pendingSnapshot;
                pendingSnapshot = null;
                if (next == null) {
                    drainScheduled = false;
                    return;
                }
            }
            Exception failure = writeOrError(next);
            if (failure == null) {
                synchronized (this) {
                    retryAttempt = 0;
                }
                continue;
            }

            boolean scheduleRetry = false;
            long delayMs = 0;
            int attempt = 0;
            synchronized (this) {
                drainScheduled = false;
                pendingSnapshot = null;
                if (!retryScheduled) {
                    retryScheduled = true;
                    retryAttempt++;
                    attempt = retryAttempt;
                    long backoff = initialRetryDelayMs << Math.min(retryAttempt - 1, 20);
                    delayMs = Math.min(maxRetryDelayMs, backoff);
                    scheduleRetry = true;
                }
            }
            if (scheduleRetry) {
                errorListener.onError(
                        "Snapshot write failed (attempt " + attempt + "), retrying in " + delayMs + "ms",
                        failure
                );
                scheduleRetryTrigger(delayMs, failure);
            }
            return;
        }
    }

    private void scheduleRetryTrigger(long delayMs, Exception failure) {
        final long delay = delayMs;
        try {
            retryScheduler.schedule(() -> {
                synchronized (CoalescingSnapshotWriter.this) {
                    retryScheduled = false;
                }
                retryTrigger.run();
            }, delay, TimeUnit.MILLISECONDS);
        } catch (RuntimeException rejected) {
            synchronized (this) {
                retryScheduled = false;
            }
            errorListener.onError("Unable to schedule snapshot write retry", failure != null ? failure : rejected);
        }
    }

    /**
     * Writes the final snapshot as a FIFO barrier behind any in-flight drain write and waits until
     * exactly this snapshot has been persisted. Older pending snapshots are superseded.
     *
     * @return {@code true} only when the final snapshot was written successfully in time
     */
    public boolean flushFinal(String snapshot, long timeoutMs) {
        synchronized (this) {
            pendingSnapshot = null;
        }
        try {
            Future<Void> result = ioExecutor.submit(() -> {
                snapshotWriter.write(snapshot);
                return null;
            });
            result.get(timeoutMs, TimeUnit.MILLISECONDS);
            synchronized (this) {
                retryAttempt = 0;
            }
            return true;
        } catch (ExecutionException e) {
            errorListener.onError("Failed to write final snapshot", e.getCause() != null ? e.getCause() : e);
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            errorListener.onError("Interrupted while waiting for final snapshot flush", e);
            return false;
        } catch (Exception e) {
            errorListener.onError("Timed out waiting for final snapshot flush", e);
            return false;
        }
    }

    private Exception writeOrError(String snapshot) {
        try {
            snapshotWriter.write(snapshot);
            return null;
        } catch (Exception e) {
            return e;
        }
    }
}
