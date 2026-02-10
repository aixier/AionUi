/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SmartHomeBridge Service
 * @mda CIM: UC-08 智能家居控制 -> PIM: DS-10 SmartHomeControlService -> PSM: NS-09 -> CODE: smarthome-bridge.ts
 *
 * Smart home device control bridge with multi-protocol support.
 * Provides a unified interface to control smart home devices discovered by
 * LanDiscovery (NS-07) across different protocols:
 *
 * - miio (Xiaomi): LAN UDP direct control via `device.call(action, params)`
 * - MQTT: Publish commands to device topic via MQTT broker
 * - Home Assistant: REST API calls to HA instance
 *
 * Key features:
 * - Protocol-transparent control: callers use deviceId + action, bridge routes to correct protocol
 * - Per-command timeout (5s default) with offline device detection
 * - Connection pooling: protocol connections are reused across commands
 * - Graceful degradation when protocol libraries are unavailable
 *
 * All protocol libraries are dynamically imported to handle missing dependencies.
 * Implements IService interface for ServiceRegistry lifecycle management.
 */

import { serviceRegistry } from './types';
import type { IService } from './types';

import type { LanDiscovery, DiscoveredDevice } from './lan-discovery';
import type { SmartProtocol } from '../common/hwTypes';

// ---------------------------------------------------------------------------
// Exported Interfaces
// ---------------------------------------------------------------------------

/** Result of a device control command */
export interface ControlResult {
  /** Whether the command was executed successfully */
  success: boolean;
  /** Error message if the command failed */
  error?: string;
  /** Round-trip latency in milliseconds */
  latency: number;
}

/** Current state of a smart device */
export interface DeviceState {
  /** Whether the device is reachable */
  online: boolean;
  /** Protocol used to communicate */
  protocol: SmartProtocol;
  /** Device properties/state (protocol-specific) */
  properties: Record<string, unknown>;
  /** Timestamp of last successful communication */
  lastSeen: number;
}

/** A device capability descriptor */
export interface Capability {
  /** Capability action name (e.g. "power_on", "set_brightness") */
  action: string;
  /** Human-readable description */
  description: string;
  /** Parameter schema (if any) */
  params?: Record<string, string>;
}

/** Disposable handle returned by event subscriptions; call dispose() to unsubscribe */
export interface Disposable {
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[SmartHomeBridge]';

/** Default command timeout (ms) */
const DEFAULT_COMMAND_TIMEOUT_MS = 5000;

/** Default Home Assistant base URL */
const DEFAULT_HA_URL = 'http://localhost:8123';

// ---------------------------------------------------------------------------
// Internal Types
// ---------------------------------------------------------------------------

/** Cached MQTT client connection (wraps mqtt.MqttClient) */
interface MqttConnection {
  client: {
    publish(topic: string, payload: string, callback?: (err?: Error) => void): void;
    subscribe(topic: string, callback?: (err?: Error) => void): void;
    end(force?: boolean): void;
    on(event: 'message', callback: (topic: string, payload: Buffer) => void): void;
    on(event: string, callback: (...args: unknown[]) => void): void;
    connected: boolean;
  };
  lastUsed: number;
}

/** Cached miio device connection */
interface MiioConnection {
  device: {
    call: (method: string, params: unknown[]) => Promise<unknown>;
    destroy: () => void;
    properties: Record<string, unknown>;
    [key: string]: unknown;
  };
  lastUsed: number;
}

// ---------------------------------------------------------------------------
// SmartHomeBridge Service
// ---------------------------------------------------------------------------

/**
 * Smart home device control bridge
 *
 * Provides unified control over smart home devices discovered by LanDiscovery.
 * Routes commands to the appropriate protocol handler based on device metadata.
 *
 * Implements IService so that ServiceRegistry can manage its lifecycle.
 * Depends on 'lan-discovery' service for device lookup and 'database' for
 * device metadata (external, managed by AionUi).
 */
export class SmartHomeBridge implements IService {
  readonly name = 'smarthome-bridge';
  readonly dependencies: readonly string[] = ['lan-discovery', 'database'];

  /** Whether the service has been initialized */
  private initialized = false;

  /** LanDiscovery service reference (obtained at initialize time) */
  private lanDiscovery: LanDiscovery | null = null;

  /** Cached MQTT connections, keyed by broker address */
  private mqttConnections = new Map<string, MqttConnection>();

  /** Cached miio device connections, keyed by device address */
  private miioConnections = new Map<string, MiioConnection>();

  /** Home Assistant configuration */
  private haConfig: { baseUrl: string; token: string } = {
    baseUrl: DEFAULT_HA_URL,
    token: '',
  };

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Initialize the smart home bridge.
   *
   * Acquires a reference to the LanDiscovery service from the registry.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.warn(`${LOG_PREFIX} Already initialized, skipping`);
      return;
    }

    console.log(`${LOG_PREFIX} Initializing smart home bridge...`);

    // Get LanDiscovery service reference
    this.lanDiscovery = serviceRegistry.get<LanDiscovery>('lan-discovery');

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized successfully`);
  }

  /**
   * Shut down the smart home bridge.
   *
   * Closes all cached protocol connections and clears state.
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down...`);

    // Close all MQTT connections
    for (const [addr, conn] of this.mqttConnections) {
      try {
        conn.client.end(true);
      } catch (err) {
        console.error(`${LOG_PREFIX} Error closing MQTT connection to ${addr}:`, err);
      }
    }
    this.mqttConnections.clear();

    // Close all miio connections
    for (const [addr, conn] of this.miioConnections) {
      try {
        conn.device.destroy();
      } catch (err) {
        console.error(`${LOG_PREFIX} Error closing miio connection to ${addr}:`, err);
      }
    }
    this.miioConnections.clear();

    this.lanDiscovery = null;
    this.initialized = false;

    console.log(`${LOG_PREFIX} Shut down successfully`);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Send a control command to a smart device.
   *
   * Resolves the device by ID from LanDiscovery, then routes to the
   * appropriate protocol handler. Each command has a configurable timeout.
   *
   * @param deviceId - The unique device ID (from LanDiscovery)
   * @param action - The action to perform (e.g. "power_on", "set_brightness")
   * @param params - Optional action parameters (e.g. { brightness: 80 })
   * @returns ControlResult with success status and latency
   */
  async control(deviceId: string, action: string, params?: Record<string, unknown>): Promise<ControlResult> {
    const start = Date.now();

    const device = this.resolveDevice(deviceId);
    if (!device) {
      return {
        success: false,
        error: `Device '${deviceId}' not found`,
        latency: Date.now() - start,
      };
    }

    try {
      const result = await this.withTimeout(this.dispatchCommand(device, action, params), DEFAULT_COMMAND_TIMEOUT_MS);
      return {
        ...result,
        latency: Date.now() - start,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`${LOG_PREFIX} Control command failed for ${deviceId}:`, message);
      return {
        success: false,
        error: message.includes('timed out') ? `Device offline or unresponsive (timeout ${DEFAULT_COMMAND_TIMEOUT_MS}ms)` : message,
        latency: Date.now() - start,
      };
    }
  }

  /**
   * Get the current state of a smart device.
   *
   * Queries the device using its protocol to fetch current properties.
   *
   * @param deviceId - The unique device ID
   * @returns DeviceState with online status and properties
   */
  async getState(deviceId: string): Promise<DeviceState> {
    const device = this.resolveDevice(deviceId);
    if (!device) {
      return {
        online: false,
        protocol: 'MIIO', // fallback
        properties: {},
        lastSeen: 0,
      };
    }

    try {
      const properties = await this.withTimeout(this.fetchState(device), DEFAULT_COMMAND_TIMEOUT_MS);
      return {
        online: true,
        protocol: device.protocol,
        properties,
        lastSeen: Date.now(),
      };
    } catch (err) {
      console.warn(`${LOG_PREFIX} getState failed for ${deviceId}:`, err instanceof Error ? err.message : err);
      return {
        online: false,
        protocol: device.protocol,
        properties: {},
        lastSeen: 0,
      };
    }
  }

  /**
   * Get known capabilities for a device based on its protocol and model.
   *
   * Returns a static list of common capabilities for the device's protocol.
   * In a production system, this would query the device or a capability database.
   *
   * @param deviceId - The unique device ID
   * @returns Array of capability descriptors
   */
  getCapabilities(deviceId: string): Capability[] {
    const device = this.resolveDevice(deviceId);
    if (!device) {
      return [];
    }

    // Return common capabilities based on protocol
    return this.getProtocolCapabilities(device.protocol);
  }

  /**
   * Configure the Home Assistant connection.
   *
   * @param baseUrl - Home Assistant base URL (e.g. "http://192.168.1.100:8123")
   * @param token - Long-lived access token for HA REST API
   */
  configureHomeAssistant(baseUrl: string, token: string): void {
    this.haConfig = { baseUrl, token };
    console.log(`${LOG_PREFIX} Home Assistant configured: ${baseUrl}`);
  }

  /**
   * Connect to a device using its protocol.
   *
   * Establishes a persistent connection that will be reused for subsequent commands.
   *
   * @param deviceId - The unique device ID
   * @returns true if connection was established successfully
   */
  async connect(deviceId: string): Promise<boolean> {
    const device = this.resolveDevice(deviceId);
    if (!device) {
      console.warn(`${LOG_PREFIX} Cannot connect: device '${deviceId}' not found`);
      return false;
    }

    try {
      switch (device.protocol) {
        case 'MIIO':
          await this.getMiioConnection(device);
          return true;
        case 'MQTT':
          await this.getMqttConnection(device.address, device.port ?? 1883);
          return true;
        case 'HOME_ASSISTANT':
          // HA uses stateless REST API, no persistent connection needed
          return true;
        default:
          console.warn(`${LOG_PREFIX} Unsupported protocol for connect: ${device.protocol}`);
          return false;
      }
    } catch (err) {
      console.error(`${LOG_PREFIX} connect failed for ${deviceId}:`, err);
      return false;
    }
  }

  /**
   * Disconnect from a device, closing any cached protocol connections.
   *
   * @param deviceId - The unique device ID
   */
  async disconnect(deviceId: string): Promise<void> {
    const device = this.resolveDevice(deviceId);
    if (!device) return;

    switch (device.protocol) {
      case 'MIIO': {
        const conn = this.miioConnections.get(device.address);
        if (conn) {
          try {
            conn.device.destroy();
          } catch {
            /* ignore */
          }
          this.miioConnections.delete(device.address);
        }
        break;
      }
      case 'MQTT': {
        const brokerKey = `${device.address}:${device.port ?? 1883}`;
        const conn = this.mqttConnections.get(brokerKey);
        if (conn) {
          try {
            conn.client.end(true);
          } catch {
            /* ignore */
          }
          this.mqttConnections.delete(brokerKey);
        }
        break;
      }
      case 'HOME_ASSISTANT':
        // Stateless, nothing to disconnect
        break;
    }

    console.log(`${LOG_PREFIX} Disconnected from device: ${deviceId}`);
  }

  /**
   * Send a raw command to a device via its protocol.
   *
   * Lower-level than control(); sends the command directly without action mapping.
   *
   * @param deviceId - The unique device ID
   * @param command - Protocol-specific command string or object
   * @param params - Command parameters
   * @returns ControlResult
   */
  async sendCommand(deviceId: string, command: string, params?: Record<string, unknown>): Promise<ControlResult> {
    // Delegates to control() with the command as action
    return this.control(deviceId, command, params);
  }

  /**
   * Get the online/offline status of a device via a lightweight check.
   *
   * @param deviceId - The unique device ID
   * @returns Object with online status and protocol info
   */
  async getStatus(deviceId: string): Promise<{ online: boolean; protocol: SmartProtocol | null }> {
    const device = this.resolveDevice(deviceId);
    if (!device) {
      return { online: false, protocol: null };
    }

    // Use LanDiscovery ping for a lightweight check
    if (this.lanDiscovery) {
      const isOnline = await this.lanDiscovery.ping(device);
      return { online: isOnline, protocol: device.protocol };
    }

    return { online: false, protocol: device.protocol };
  }

  // -------------------------------------------------------------------------
  // Internal: Device Resolution
  // -------------------------------------------------------------------------

  /**
   * Look up a device by ID from LanDiscovery's known devices.
   *
   * @param deviceId - The unique device ID
   * @returns The discovered device, or null if not found
   */
  private resolveDevice(deviceId: string): DiscoveredDevice | null {
    if (!this.lanDiscovery) {
      console.warn(`${LOG_PREFIX} LanDiscovery not available`);
      return null;
    }

    const devices = this.lanDiscovery.getKnownDevices();
    return devices.find((d) => d.id === deviceId) ?? null;
  }

  // -------------------------------------------------------------------------
  // Internal: Command Dispatch
  // -------------------------------------------------------------------------

  /**
   * Route a control command to the appropriate protocol handler.
   *
   * @param device - The target device
   * @param action - The action to perform
   * @param params - Optional action parameters
   * @returns Partial ControlResult (latency added by caller)
   */
  private async dispatchCommand(device: DiscoveredDevice, action: string, params?: Record<string, unknown>): Promise<Omit<ControlResult, 'latency'>> {
    switch (device.protocol) {
      case 'MIIO':
        return this.controlMiio(device, action, params);
      case 'MQTT':
        return this.controlMqtt(device, action, params);
      case 'HOME_ASSISTANT':
        return this.controlHomeAssistant(device, action, params);
      default:
        return { success: false, error: `Unsupported protocol: ${device.protocol}` };
    }
  }

  /**
   * Fetch the current state of a device via its protocol.
   */
  private async fetchState(device: DiscoveredDevice): Promise<Record<string, unknown>> {
    switch (device.protocol) {
      case 'MIIO':
        return this.getStateMiio(device);
      case 'MQTT':
        return this.getStateMqtt(device);
      case 'HOME_ASSISTANT':
        return this.getStateHomeAssistant(device);
      default:
        return {};
    }
  }

  // -------------------------------------------------------------------------
  // Internal: miio Protocol
  // -------------------------------------------------------------------------

  /**
   * Control a Xiaomi device via miio LAN protocol.
   */
  private async controlMiio(device: DiscoveredDevice, action: string, params?: Record<string, unknown>): Promise<Omit<ControlResult, 'latency'>> {
    try {
      const conn = await this.getMiioConnection(device);
      const callParams = params ? Object.values(params) : [];
      await conn.device.call(action, callParams);
      conn.lastUsed = Date.now();
      return { success: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: `miio control failed: ${message}` };
    }
  }

  /**
   * Get state of a Xiaomi device via miio.
   */
  private async getStateMiio(device: DiscoveredDevice): Promise<Record<string, unknown>> {
    try {
      const conn = await this.getMiioConnection(device);
      conn.lastUsed = Date.now();
      return { ...conn.device.properties };
    } catch {
      return {};
    }
  }

  /**
   * Get or create a cached miio device connection.
   *
   * Dynamically imports the miio package.
   */
  private async getMiioConnection(device: DiscoveredDevice): Promise<MiioConnection> {
    const existing = this.miioConnections.get(device.address);
    if (existing) {
      return existing;
    }

    const miioModule = await import('miio');
    const miio = miioModule.default ?? miioModule;

    const miioDevice = await miio.device({
      address: device.address,
      token: device.token,
    });

    const conn: MiioConnection = {
      device: miioDevice as MiioConnection['device'],
      lastUsed: Date.now(),
    };

    this.miioConnections.set(device.address, conn);
    console.log(`${LOG_PREFIX} miio connection established: ${device.address}`);
    return conn;
  }

  // -------------------------------------------------------------------------
  // Internal: MQTT Protocol
  // -------------------------------------------------------------------------

  /**
   * Control a device via MQTT by publishing to its command topic.
   */
  private async controlMqtt(device: DiscoveredDevice, action: string, params?: Record<string, unknown>): Promise<Omit<ControlResult, 'latency'>> {
    try {
      const brokerPort = device.port ?? 1883;
      const conn = await this.getMqttConnection(device.address, brokerPort);

      // Build MQTT topic: homeassistant/{type}/{deviceId}/set
      // For generic control: devices/{deviceId}/command
      const topic = `devices/${device.id}/command`;
      const payload = JSON.stringify({ action, ...params });

      return new Promise<Omit<ControlResult, 'latency'>>((resolve) => {
        conn.client.publish(topic, payload, (err?: Error) => {
          conn.lastUsed = Date.now();
          if (err) {
            resolve({ success: false, error: `MQTT publish failed: ${err.message}` });
          } else {
            resolve({ success: true });
          }
        });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: `MQTT control failed: ${message}` };
    }
  }

  /**
   * Get state of a device via MQTT by subscribing to its state topic.
   *
   * Subscribes to the state topic, waits for one message, then returns.
   */
  private async getStateMqtt(device: DiscoveredDevice): Promise<Record<string, unknown>> {
    try {
      const brokerPort = device.port ?? 1883;
      const conn = await this.getMqttConnection(device.address, brokerPort);

      const stateTopic = `devices/${device.id}/state`;

      return new Promise<Record<string, unknown>>((resolve) => {
        const timeout = setTimeout(() => {
          resolve({});
        }, DEFAULT_COMMAND_TIMEOUT_MS);

        conn.client.subscribe(stateTopic, (err?: Error) => {
          if (err) {
            clearTimeout(timeout);
            resolve({});
            return;
          }
        });

        // Listen for the first state message
        const handler = (...args: unknown[]) => {
          const topic = args[0] as string;
          const message = args[1] as Buffer;
          if (topic === stateTopic) {
            clearTimeout(timeout);
            try {
              const state = JSON.parse(message.toString());
              resolve(state as Record<string, unknown>);
            } catch {
              resolve({});
            }
          }
        };

        conn.client.on('message', handler);
      });
    } catch {
      return {};
    }
  }

  /**
   * Get or create a cached MQTT client connection.
   *
   * Dynamically imports the mqtt package.
   *
   * @param brokerAddress - MQTT broker hostname or IP
   * @param brokerPort - MQTT broker port (default 1883)
   */
  private async getMqttConnection(brokerAddress: string, brokerPort: number): Promise<MqttConnection> {
    const key = `${brokerAddress}:${brokerPort}`;
    const existing = this.mqttConnections.get(key);
    if (existing && existing.client.connected) {
      return existing;
    }

    const mqttModule = await import('mqtt');
    const mqtt = mqttModule.default ?? mqttModule;

    return new Promise<MqttConnection>((resolve, reject) => {
      const url = `mqtt://${brokerAddress}:${brokerPort}`;
      const client = mqtt.connect(url, {
        connectTimeout: DEFAULT_COMMAND_TIMEOUT_MS,
        reconnectPeriod: 5000,
      });

      const connectTimeout = setTimeout(() => {
        reject(new Error(`MQTT connection timeout to ${url}`));
      }, DEFAULT_COMMAND_TIMEOUT_MS);

      client.on('connect', () => {
        clearTimeout(connectTimeout);
        const conn: MqttConnection = {
          client: client as unknown as MqttConnection['client'],
          lastUsed: Date.now(),
        };
        this.mqttConnections.set(key, conn);
        console.log(`${LOG_PREFIX} MQTT connection established: ${url}`);
        resolve(conn);
      });

      client.on('error', (err: Error) => {
        clearTimeout(connectTimeout);
        reject(new Error(`MQTT connection failed: ${err.message}`));
      });
    });
  }

  // -------------------------------------------------------------------------
  // Internal: Home Assistant Protocol
  // -------------------------------------------------------------------------

  /**
   * Control a device via Home Assistant REST API.
   *
   * Calls POST /api/services/{domain}/{service} with entity_id in the body.
   */
  private async controlHomeAssistant(device: DiscoveredDevice, action: string, params?: Record<string, unknown>): Promise<Omit<ControlResult, 'latency'>> {
    try {
      // Parse action as "domain.service" (e.g. "light.turn_on", "switch.toggle")
      const [domain, service] = action.includes('.') ? action.split('.', 2) : ['homeassistant', action];

      const url = `${this.haConfig.baseUrl}/api/services/${domain}/${service}`;
      const body = JSON.stringify({
        entity_id: device.id,
        ...params,
      });

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.haConfig.token}`,
        },
        body,
        signal: AbortSignal.timeout(DEFAULT_COMMAND_TIMEOUT_MS),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        return {
          success: false,
          error: `HA API error (${response.status}): ${errorText}`,
        };
      }

      return { success: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: `Home Assistant control failed: ${message}` };
    }
  }

  /**
   * Get state of a device via Home Assistant REST API.
   *
   * Calls GET /api/states/{entity_id}.
   */
  private async getStateHomeAssistant(device: DiscoveredDevice): Promise<Record<string, unknown>> {
    try {
      const url = `${this.haConfig.baseUrl}/api/states/${device.id}`;

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.haConfig.token}`,
        },
        signal: AbortSignal.timeout(DEFAULT_COMMAND_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {};
      }

      const data = (await response.json()) as Record<string, unknown>;
      return {
        state: data.state,
        ...(typeof data.attributes === 'object' && data.attributes !== null ? (data.attributes as Record<string, unknown>) : {}),
      };
    } catch {
      return {};
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Capabilities
  // -------------------------------------------------------------------------

  /**
   * Return common capabilities for a given protocol.
   *
   * In production, this would query a device capability database or the device itself.
   */
  private getProtocolCapabilities(protocol: SmartProtocol): Capability[] {
    switch (protocol) {
      case 'MIIO':
        return [
          { action: 'set_power', description: 'Turn device on/off', params: { power: 'boolean' } },
          { action: 'set_bright', description: 'Set brightness', params: { bright: 'number (0-100)' } },
          { action: 'set_ct_abx', description: 'Set color temperature', params: { ct: 'number' } },
          { action: 'get_prop', description: 'Get device properties', params: { props: 'string[]' } },
        ];
      case 'MQTT':
        return [
          { action: 'power_on', description: 'Turn device on' },
          { action: 'power_off', description: 'Turn device off' },
          { action: 'set_state', description: 'Set device state', params: { state: 'object' } },
        ];
      case 'HOME_ASSISTANT':
        return [
          { action: 'homeassistant.turn_on', description: 'Turn entity on' },
          { action: 'homeassistant.turn_off', description: 'Turn entity off' },
          { action: 'homeassistant.toggle', description: 'Toggle entity' },
          { action: 'light.turn_on', description: 'Turn light on', params: { brightness: 'number' } },
          { action: 'switch.turn_on', description: 'Turn switch on' },
          { action: 'cover.open_cover', description: 'Open cover/curtain' },
          { action: 'cover.close_cover', description: 'Close cover/curtain' },
        ];
      case 'SSDP':
        return [
          { action: 'play', description: 'Start media playback' },
          { action: 'pause', description: 'Pause media playback' },
          { action: 'stop', description: 'Stop media playback' },
        ];
      default:
        return [];
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Utility
  // -------------------------------------------------------------------------

  /**
   * Wrap a promise with a timeout.
   *
   * @param promise - The operation to execute
   * @param timeoutMs - Timeout in milliseconds
   * @returns The result of the promise
   * @throws Error if the operation times out
   */
  private withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Operation timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      promise
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }
}
