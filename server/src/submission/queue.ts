// The in-process FIFO job queue of DESIGN.md 5.9: one kernel process per hub, concurrency 1.
export interface Job {
  kind: "instruct" | "apply";
  submissionId: string;
  attempt: number;
}

export class JobQueue {
  private readonly waiting: Job[] = [];
  private running: Job | null = null;
  private delayed = 0;
  private idleWaiters: (() => void)[] = [];
  private doneWaiters = new Map<string, (() => void)[]>();
  private readonly run: (job: Job) => Promise<void>;
  private readonly onError: (job: Job, error: unknown) => Promise<boolean>;

  /** onError returns true when the job should be retried (transient failure). */
  constructor(run: (job: Job) => Promise<void>, onError: (job: Job, error: unknown) => Promise<boolean>) {
    this.run = run;
    this.onError = onError;
  }

  push(kind: Job["kind"], submissionId: string, attempt = 0): void {
    this.waiting.push({ kind, submissionId, attempt });
    void this.pump();
  }

  /** Jobs waiting or running (delayed retries included). */
  length(): number {
    return this.waiting.length + (this.running ? 1 : 0) + this.delayed;
  }

  /** 0 when the submission's job is running, n for the n-th waiting job, null when it is not queued. */
  position(submissionId: string): number | null {
    if (this.running?.submissionId === submissionId) return 0;
    const i = this.waiting.findIndex((j) => j.submissionId === submissionId);
    return i < 0 ? null : i + 1;
  }

  has(submissionId: string): boolean {
    return this.position(submissionId) !== null;
  }

  idle(): Promise<void> {
    if (this.length() === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Resolves when no job of this submission is waiting or running. */
  whenDone(submissionId: string): Promise<void> {
    if (!this.has(submissionId)) return Promise.resolve();
    return new Promise((resolve) => {
      const list = this.doneWaiters.get(submissionId) ?? [];
      list.push(resolve);
      this.doneWaiters.set(submissionId, list);
    });
  }

  private async pump(): Promise<void> {
    if (this.running !== null) return;
    const job = this.waiting.shift();
    if (job === undefined) {
      this.settle();
      return;
    }
    this.running = job;
    try {
      await this.run(job);
    } catch (error) {
      let retry = false;
      try {
        retry = await this.onError(job, error);
      } catch {
        retry = false;
      }
      if (retry) {
        this.delayed++;
        const delay = Math.min(30_000, 1000 * 2 ** job.attempt);
        setTimeout(() => {
          this.delayed--;
          this.waiting.push({ ...job, attempt: job.attempt + 1 });
          void this.pump();
        }, delay);
      }
    } finally {
      this.running = null;
    }
    this.notifyDone(job.submissionId);
    void this.pump();
  }

  private notifyDone(submissionId: string): void {
    if (this.has(submissionId)) return;
    const list = this.doneWaiters.get(submissionId);
    if (list === undefined) return;
    this.doneWaiters.delete(submissionId);
    for (const resolve of list) resolve();
  }

  private settle(): void {
    if (this.length() !== 0) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve();
  }
}

/** Serializes async work per key (status transitions of one submission). */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<unknown>>();
  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.tails.set(key, tail);
    try {
      await previous;
      return await work();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
