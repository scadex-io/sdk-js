/** The optional Modbus Server module: the gateway as a Modbus TCP server, with a register map from tags to addresses. */

export type ModbusServerState = "off" | "starting" | "listening" | "failed";

/** The four places a Modbus server keeps data: registers (words) and coils, discrete inputs (bits). */
export type ModbusServerArea = "holding" | "input" | "coil" | "discrete";

/** Where the high and low bytes and words of a value of more than one register go. `ABCD` is the Modbus standard. */
export type ModbusServerByteOrder = "ABCD" | "CDAB" | "BADC" | "DCBA";

export type ModbusServerDataType = "bool" | "int16" | "uint16" | "int32" | "uint32" | "int64" | "uint64" | "float32" | "float64" | "string";

/** `waiting`: the tag has no value yet. `bad`: its quality is bad, and clients see the last good value. `error`: the row can't be served (its value doesn't fit its type, or it overlaps another row). */
export type ModbusServerRowState = "good" | "bad" | "waiting" | "error";

export interface ModbusServerStatus {
  enabled: boolean;
  state: ModbusServerState;
  stateChangedAt: string;
  error: string | null;
  startedAt: string | null;
  /** The port inside the gateway's container. The host's address and port are set where the gateway is started. */
  listen: { port: number };
  allowWrites: boolean;
  /** Connected now. */
  clients: number;
  /** Since the server started listening. */
  connections: number;
  /** Connections the server closed at once because the allowed clients don't include them. */
  turnedAway: number;
  /** Totals of the clients connected now. */
  requests: number;
  reads: number;
  writes: number;
  refusals: number;
  rows: { total: number; good: number; bad: number; waiting: number; error: number };
}

export interface ModbusServerSettings {
  enabled: boolean;
  allowWrites: boolean;
  /** Addresses and networks that may connect. Empty: any. */
  allowedClients: string[];
  /** Unit ids answered. Empty: any. */
  unitIds: number[];
  byteOrder: ModbusServerByteOrder;
  /** A read that touches an address no row maps is refused (true) or answered with 0 (false). */
  refuseUnmapped: boolean;
}

export type ModbusServerSettingsInput = Partial<ModbusServerSettings>;

export interface ModbusServerRow {
  id: string;
  tagPath: string;
  area: ModbusServerArea;
  /** As a client sends it: the first register is 0. */
  address: number;
  dataType: ModbusServerDataType;
  /** The row's own order; null uses the server's. */
  byteOrder: ModbusServerByteOrder | null;
  /** For text: the registers it takes. */
  length: number | null;
  writable: boolean;
  comment: string | null;
  /** How many addresses it covers; null when the row can't be read at all. */
  span: number | null;
  /** The number a PLC manual gives the address, such as 40101. */
  plc: string | null;
  state: ModbusServerRowState;
  value: unknown;
  /** Why a row is bad or in error. */
  detail: string | null;
  at: string | null;
}

export interface ModbusServerRowInput {
  tagPath?: string;
  area?: ModbusServerArea;
  address?: number;
  dataType?: ModbusServerDataType;
  /** An empty string uses the server's order. */
  byteOrder?: string;
  length?: number;
  writable?: boolean;
  comment?: string;
}

/** Maps tags one after another from `start`, each after the one before, whatever size its type is. */
export interface ModbusServerLayoutInput {
  tagPaths: string[];
  area?: ModbusServerArea;
  start?: number;
  dataType?: ModbusServerDataType;
  byteOrder?: string;
  length?: number;
  writable?: boolean;
}

export interface ModbusServerClient {
  id: number;
  address: string;
  connectedAt: string;
  lastRequestAt: string | null;
  requests: number;
  reads: number;
  writes: number;
  refusals: number;
  bytesIn: number;
  bytesOut: number;
}
