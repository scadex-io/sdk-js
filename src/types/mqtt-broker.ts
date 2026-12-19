/** The optional MQTT Broker module: a broker inside the gateway, made by NATS. */

export type BrokerState = "off" | "starting" | "running" | "failed" | "unavailable";

export type BrokerPublishingState = "off" | "waiting" | "connecting" | "catching-up" | "publishing";

export interface BrokerStatus {
  enabled: boolean;
  state: BrokerState;
  error: string | null;
  serverVersion: string | null;
  startedAt: string | null;
  restarts: number;
  listen: { address: string; port: number; tls: boolean };
  /** Devices and programs connected with a login of their own. */
  clients: number;
  /** The gateway's own connections to the broker (the tag publisher, the MQTT driver's link). */
  internalClients: number;
  subscriptions: number;
  messagesIn: number;
  messagesOut: number;
  bytesIn: number;
  bytesOut: number;
  slowConsumers: number;
  /** Logins the broker turned away since it started. */
  refusals: number;
  publishing: {
    enabled: boolean;
    state: BrokerPublishingState;
    published: number;
    /** Values that a newer one for the same topic overtook before they went out. */
    replaced: number;
    failed: number;
    waiting: number;
    lastPublishedAt: string | null;
    /** How many stored batches of tag values the publisher is behind. */
    lag: number;
    error: string | null;
  };
  /** The connection the MQTT driver keeps to this broker, so tags can be bound to its topics. */
  connection: { id: string; name: string; state: "ok" | "waiting" | "error" | "unsupported"; error: string | null };
}

export interface BrokerSettings {
  enabled: boolean;
  listen: string;
  port: number;
  tls: boolean;
  maxPayloadBytes: number;
  /** 0 leaves it to the server. */
  maxConnections: number;
  storageLimitMb: number;
  /** False when the gateway's image has no nats-server program. */
  serverFound: boolean;
  serverVersion: string | null;
}

export type BrokerSettingsInput = Partial<Pick<BrokerSettings, "enabled" | "listen" | "port" | "tls" | "maxPayloadBytes" | "maxConnections" | "storageLimitMb">>;

export interface BrokerPublishing {
  enabled: boolean;
  topicPrefix: string;
  /** `json`: value, quality and time together. `value`: the value alone, as text. */
  format: "json" | "value";
  retain: boolean;
  qos: number;
  include: string[];
  exclude: string[];
}

export type BrokerPublishingInput = Partial<BrokerPublishing>;

export interface BrokerUser {
  name: string;
  description: string | null;
  enabled: boolean;
  /** MQTT topic filters it may publish to; null is every topic. */
  publish: string[] | null;
  /** MQTT topic filters it may subscribe to; null is every topic. */
  subscribe: string[] | null;
  createdAt: string;
  updatedAt: string;
  /** How many clients are connected with this login now. */
  connected: number;
}

export interface BrokerUserInput {
  name: string;
  password: string;
  description?: string | null;
  enabled?: boolean;
  publish?: string[] | null;
  subscribe?: string[] | null;
}

export interface BrokerUserUpdate {
  /** Sets a new password. */
  password?: string;
  description?: string | null;
  enabled?: boolean;
  publish?: string[] | null;
  subscribe?: string[] | null;
}

export interface BrokerClient {
  id: number;
  clientId: string | null;
  user: string | null;
  address: string;
  connectedAt: string;
  lastActivity: string;
  messagesIn: number;
  messagesOut: number;
  bytesIn: number;
  bytesOut: number;
  /** The topic filters it subscribed to. */
  subscriptions: string[];
  internal: boolean;
}

export interface BrokerRefusal {
  at: string;
  address: string;
  clientId: string | null;
  reason: string;
}

export interface BrokerClients {
  clients: BrokerClient[];
  /** The latest few, newest first. */
  refusals: BrokerRefusal[];
  refusalCount: number;
}

export interface BrokerCertificate {
  subject: string;
  issuer: string | null;
  notBefore: string | null;
  notAfter: string | null;
  names: string[];
}

export interface BrokerTls {
  enabled: boolean;
  certificate: BrokerCertificate | null;
}
