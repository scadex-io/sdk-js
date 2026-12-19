/**
 * What each module costs the gateway, as `GET /api/v1/runtime/modules/usage` says it.
 *
 * The counts (requests, tag operations, values, events, documents, files) are exact: calls that went through the gateway's doors. CPU and the
 * memory a module allocates are attributed, not the operating system's per-process numbers: modules share one gateway process, so the gateway
 * measures the processor time of the threads that ran the module's code (tasks and timers it starts included) and the bytes its code allocated.
 * Both are a lower bound: work a library does on threads of its own is not seen, and memory a module holds, as opposed to allocates, is not
 * measured at all.
 */

/** One stretch of ten seconds of a module, as rates. */
export interface ModuleUsagePoint {
  /** The end of the stretch. */
  at: string;
  /** The share of all the processors the module's code used, 0 to 100, as the gateway's own CPU figure is given. Reads 0 where `cpuMeasured` is false. */
  cpuPercent: number;
  /** Bytes the module's code allocated per second. */
  allocatedPerSecond: number;
  /** Calls to the module's own HTTP routes per second. */
  requestsPerSecond: number;
  /** Tag publishes, reads and writes the module made, per second. */
  tagOperationsPerSecond: number;
  /** Tag values the gateway handed the module's value consumer, per second. */
  valuesPerSecond: number;
}

/** Everything counted about a module since it started. */
export interface ModuleUsageTotals {
  /** Processor time of the module's threads, in seconds. */
  cpuSeconds: number;
  allocatedBytes: number;
  /** Values the module published to the tag runtime. */
  tagPublishes: number;
  /** Tags the module read the current state of. */
  tagReads: number;
  /** Writes the module sent to tags. */
  tagWrites: number;
  /** Values the gateway handed the module's value consumer. */
  valuesDelivered: number;
  /** Tag, alarm and message events the gateway handed the module's handlers. */
  events: number;
  /** Calls to the module's own HTTP routes. */
  requests: number;
  /** Routes that ended in a server error or an exception. */
  requestFailures: number;
  /** The total time requests took, in milliseconds (the average is this over `requests`). */
  requestMillis: number;
  documentReads: number;
  documentWrites: number;
  assetReads: number;
  assetWrites: number;
}

/** One module on this gateway run. */
export interface ModuleUsageView {
  id: string;
  /** When it started: the counts are "since this start". */
  startedAt: string;
  /** False after it stopped: the figures stay, the chart stops. */
  running: boolean;
  /** The average of the last minute (up to six points), or null before the first reading. */
  now: ModuleUsagePoint | null;
  /** The last fifteen minutes, ten seconds a point, oldest first (up to 90 points). */
  recent: ModuleUsagePoint[];
  totals: ModuleUsageTotals;
}

/** The gateway process as a whole, for the modules' shares to be read against. */
export interface GatewayUsage {
  cpuPercent: number;
  memoryMb: number;
  managedHeapMb: number;
  /** Bytes allocated per second. */
  allocatedPerSecond: number;
}

export interface ModuleUsageSnapshot {
  /** Seconds between two points: ten. */
  intervalSeconds: number;
  /** The processor count `cpuPercent` is a share of. */
  processors: number;
  /** False where the operating system gives no per-thread clock: CPU figures then read 0 and are not measurements. */
  cpuMeasured: boolean;
  gateway: GatewayUsage;
  /** Only modules that have started since the gateway did. */
  modules: ModuleUsageView[];
}
