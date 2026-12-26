export class IndexTiming {
  private readonly started = Date.now();
  readonly stages: Record<string, number> = {};
  failureStage: string | null = null;
  thumbnailReused = false;
  verified = false;

  async measure<T>(stage: string, operation: () => Promise<T>): Promise<T> {
    const started = Date.now();
    try {
      return await operation();
    } catch (error) {
      this.failureStage ??= stage;
      throw error;
    } finally {
      this.stages[stage] = (this.stages[stage] ?? 0) + Date.now() - started;
    }
  }

  snapshot() {
    return {
      totalMs: Date.now() - this.started,
      stages: this.stages,
      failureStage: this.failureStage,
      thumbnailReused: this.thumbnailReused,
      verified: this.verified,
    };
  }
}

/** Finish sibling I/O before a failed job releases its resources or retries. */
export async function completeAll<T>(operations: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(operations);
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}
