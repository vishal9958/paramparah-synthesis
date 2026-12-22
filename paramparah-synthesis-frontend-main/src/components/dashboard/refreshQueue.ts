// A queue that runs at most `concurrency` jobs at a time, the same id never twice at once, and can drop what has not
// started. Re-running tiles queries the source database, so a board of twelve must not fire twelve at the same moment.

export interface RefreshQueue {
    /** Queues a job for the id; resolves when it settled. Asking again for an id that is queued or running joins that job. */
    enqueue: (id: string) => Promise<void>;
    /** Drops the jobs that have not started (the ones passing `shouldDrop`, or all); they settle at once. Running ones finish. Returns the ids dropped. */
    cancelQueued: (shouldDrop?: (id: string) => boolean) => string[];
    setConcurrency: (concurrency: number) => void;
    readonly queued: number;
    readonly running: number;
}

interface Job {
    id: string;
    promise: Promise<void>;
    resolve: () => void;
}

export function createRefreshQueue(run: (id: string) => Promise<unknown>, initialConcurrency: number): RefreshQueue {
    let concurrency = Math.max(1, initialConcurrency);
    const waiting: Job[] = [];
    const active = new Map<string, Job>();

    const pump = () => {
        while (active.size < concurrency && waiting.length > 0) {
            const job = waiting.shift()!;
            active.set(job.id, job);
            // A job never rejects the queue: whoever needs the outcome keeps it (the store records it on the tile).
            run(job.id)
                .catch(() => undefined)
                .finally(() => {
                    active.delete(job.id);
                    job.resolve();
                    pump();
                });
        }
    };

    return {
        enqueue(id) {
            const existing = active.get(id) ?? waiting.find((job) => job.id === id);
            if (existing) return existing.promise;
            let resolve!: () => void;
            const promise = new Promise<void>((done) => { resolve = done; });
            waiting.push({ id, promise, resolve });
            pump();
            return promise;
        },
        cancelQueued(shouldDrop) {
            const dropped: string[] = [];
            for (let i = waiting.length - 1; i >= 0; i--) {
                if (!shouldDrop || shouldDrop(waiting[i].id)) {
                    const job = waiting.splice(i, 1)[0];
                    dropped.unshift(job.id);
                    job.resolve();
                }
            }
            return dropped;
        },
        setConcurrency(next) {
            concurrency = Math.max(1, next);
            pump();
        },
        get queued() { return waiting.length; },
        get running() { return active.size; },
    };
}
