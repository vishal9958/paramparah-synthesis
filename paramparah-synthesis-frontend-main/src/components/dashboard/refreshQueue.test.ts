import { describe, expect, it } from 'vitest';
import { createRefreshQueue } from './refreshQueue';

// A job the test finishes by hand.
function controlled() {
    const started: string[] = [];
    const finish: Record<string, () => void> = {};
    const fail: Record<string, () => void> = {};
    const run = (id: string) => new Promise<void>((resolve, reject) => {
        started.push(id);
        finish[id] = resolve;
        fail[id] = () => reject(new Error('boom'));
    });
    return { run, started, finish, fail };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the refresh queue', () => {
    it('runs no more jobs at once than its concurrency', async () => {
        const job = controlled();
        const queue = createRefreshQueue(job.run, 2);
        const all = ['a', 'b', 'c', 'd'].map((id) => queue.enqueue(id));
        expect(job.started).toEqual(['a', 'b']);
        expect([queue.running, queue.queued]).toEqual([2, 2]);
        job.finish.a();
        await tick();
        expect(job.started).toEqual(['a', 'b', 'c']);
        job.finish.b(); job.finish.c();
        await tick();
        job.finish.d();
        await Promise.all(all);
        expect([queue.running, queue.queued]).toEqual([0, 0]);
    });

    it('asking for an id that is queued or running joins that job instead of running it twice', async () => {
        const job = controlled();
        const queue = createRefreshQueue(job.run, 1);
        const first = queue.enqueue('a');
        const again = queue.enqueue('a');                       // running
        const waiting = queue.enqueue('b');
        const waitingAgain = queue.enqueue('b');                // queued
        expect(again).toBe(first);
        expect(waitingAgain).toBe(waiting);
        job.finish.a();
        await tick();
        job.finish.b();
        await Promise.all([first, again, waiting, waitingAgain]);
        expect(job.started).toEqual(['a', 'b']);
    });

    it('a job that fails does not stop the rest, and its promise still settles', async () => {
        const job = controlled();
        const queue = createRefreshQueue(job.run, 1);
        const failing = queue.enqueue('a');
        const next = queue.enqueue('b');
        job.fail.a();
        await failing;
        await tick();
        expect(job.started).toEqual(['a', 'b']);
        job.finish.b();
        await next;
    });

    it('cancelling drops what has not started, settles it, and lets the running ones finish', async () => {
        const job = controlled();
        const queue = createRefreshQueue(job.run, 1);
        const running = queue.enqueue('a');
        const dropped = queue.enqueue('b');
        expect(queue.cancelQueued()).toEqual(['b']);
        await dropped;                                          // settled at once
        expect(queue.queued).toBe(0);
        expect(job.started).toEqual(['a']);
        job.finish.a();
        await running;
        expect(job.started).toEqual(['a']);
    });

    it('can drop only some of the queued jobs', async () => {
        const job = controlled();
        const queue = createRefreshQueue(job.run, 1);
        queue.enqueue('a');
        const x1 = queue.enqueue('x1');
        queue.enqueue('y1');
        expect(queue.cancelQueued((id) => id.startsWith('x'))).toEqual(['x1']);
        await x1;
        expect(queue.queued).toBe(1);
        job.finish.a();
        await tick();
        expect(job.started).toEqual(['a', 'y1']);
    });

    it('a higher concurrency starts waiting jobs at once', async () => {
        const job = controlled();
        const queue = createRefreshQueue(job.run, 1);
        ['a', 'b', 'c'].forEach((id) => queue.enqueue(id));
        expect(job.started).toEqual(['a']);
        queue.setConcurrency(3);
        expect(job.started).toEqual(['a', 'b', 'c']);
    });

    it('never runs fewer than one at a time', () => {
        const job = controlled();
        const queue = createRefreshQueue(job.run, 0);
        queue.enqueue('a');
        expect(job.started).toEqual(['a']);
    });
});
