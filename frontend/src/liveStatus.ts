// liveStatus.ts — shows the current step and how long it has been running.
// The backend announces each step once; the running time shows that a slow
// step is still going.

const MILLISECONDS_PER_SECOND = 1000;
// Quick steps would only flicker if their time were shown.
const SLOW_STEP_SECONDS = 3;

export class LiveStatus {
  private ticker: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly show: (message: string) => void) {}

  update(message: string): void {
    this.stop();
    this.show(message);
    let elapsedSeconds = 0;
    this.ticker = setInterval(() => {
      elapsedSeconds++;
      if (elapsedSeconds >= SLOW_STEP_SECONDS) this.show(`${message} (${elapsedSeconds} s)`);
    }, MILLISECONDS_PER_SECOND);
  }

  stop(): void {
    clearInterval(this.ticker);
  }
}
