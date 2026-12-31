// One JSON line per log entry on stderr, so that container logs stay greppable. Tests replace the sink.
export type LogLevel = "info" | "warn" | "error";
export type LogSink = (line: string) => void;

let sink: LogSink = (line) => process.stderr.write(`${line}\n`);

export function setLogSink(next: LogSink): LogSink {
  const previous = sink;
  sink = next;
  return previous;
}

export function log(level: LogLevel, message: string, data?: Record<string, unknown>): void {
  sink(JSON.stringify({ at: new Date().toISOString(), level, message, ...data }));
}

export function errorData(e: unknown): Record<string, unknown> {
  if (e instanceof Error) return { error: e.message, stack: e.stack };
  return { error: String(e) };
}
