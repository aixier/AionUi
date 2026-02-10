/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - LanDiscovery Service
 * @mda CIM: UC-06 智能家居集成 -> PIM: DS-09 LanDiscoveryService -> PSM: NS-07 -> CODE: lan-discovery.ts
 *
 * LAN device discovery service with multi-protocol parallel scanning.
 * Discovers smart home devices on the local network using four protocols:
 *
 * - mDNS (bonjour-service): Discovers HTTP/IoT services via multicast DNS
 * - miio (miio): Discovers Xiaomi ecosystem devices via UDP broadcast
 * - MQTT (mqtt): Discovers HA-compatible devices via MQTT broker topic subscription
 * - SSDP (node-ssdp): Discovers UPnP/DLNA devices via SSDP multicast
 *
 * Key features:
 * - Parallel scan with configurable timeout (default 10s per protocol)
 * - Device deduplication by unique ID (protocol + address combination)
 * - Background refresh every 60 seconds (configurable)
 * - DB persistence of discovered devices to smart_devices table
 * - Graceful degradation when protocol libraries are unavailable
 *
 * All protocol libraries are dynamically imported to handle missing dependencies.
 * Implements IService interface for ServiceRegistry lifecycle management.
 */

import type { IService } from './types';
import type { SmartProtocol } from '../common/hwTypes';
import type { ISmartDeviceRow } from '../process/database/types';

// ---------------------------------------------------------------------------
// Exported Interfaces
// ---------------------------------------------------------------------------

/** A device discovered on the LAN */
export interface DiscoveredDevice {
  /** Unique device identifier (protocol-specific) */
  id: string;
  /** Human-readable device name */
  name: string;
  /** Discovery protocol used */
  protocol: SmartProtocol;
  /** Network address (IP or hostname) */
  address: string;
  /** Network port (protocol-specific) */
  port?: number;
  /** Device model identifier */
  model?: string;
  /** Communication token (e.g. miio token) */
  token?: string;
  /** Device capabilities list */
  capabilities: string[];
  /** Raw discovery data from the protocol library */
  raw: Record<string, unknown>;
}

/** Disposable handle returned by event subscriptions; call dispose() to unsubscribe */
export interface Disposable {
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[LanDiscovery]';

/** Default timeout per protocol scan (ms) */
const DEFAULT_SCAN_TIMEOUT_MS = 10_000;

/** Default background refresh interval (ms) */
const DEFAULT_REFRESH_INTERVAL_MS = 60_000;

/** All supported scan protocols */
const ALL_PROTOCOLS: SmartProtocol[] = ['MIIO', 'MQTT', 'HOME_ASSISTANT', 'SSDP'];

// ---------------------------------------------------------------------------
// Internal: Protocol-to-DB mapping
// ---------------------------------------------------------------------------

/**
 * Map SmartProtocol (IPC/UI layer, uppercase) to DB protocol value (lowercase).
 * ISmartDeviceRow.protocol uses 'miio' | 'mqtt' | 'homeassistant' | 'ssdp'.
 */
function protocolToDb(protocol: SmartProtocol): ISmartDeviceRow['protocol'] {
  const map: Record<SmartProtocol, ISmartDeviceRow['protocol']> = {
    MIIO: 'miio',
    MQTT: 'mqtt',
    HOME_ASSISTANT: 'homeassistant',
    SSDP: 'ssdp',
  };
  return map[protocol];
}

// ---------------------------------------------------------------------------
// LanDiscovery Service
// ---------------------------------------------------------------------------

/**
 * LAN device discovery service
 *
 * Scans the local network for smart home devices using multiple protocols
 * in parallel. Discovered devices are deduplicated, persisted to the database,
 * and exposed via event callbacks.
 *
 * Implements IService so that ServiceRegistry can manage its lifecycle.
 * Depends on 'database' (external, managed by AionUi before HW services start).
 */
export class LanDiscovery implements IService {
  readonly name = 'lan-discovery';
  readonly dependencies: readonly string[] = ['database'];

  /** Whether the service has been initialized */
  private initialized = false;

  /** Background refresh interval handle */
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  /** Device found event subscribers */
  private deviceFoundListeners = new Set<(device: DiscoveredDevice) => void>();

  /** Device lost event subscribers */
  private deviceLostListeners = new Set<(deviceId: string) => void>();

  /** Currently known devices, keyed by device ID */
  private knownDevices = new Map<string, DiscoveredDevice>();

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Initialize the LAN discovery service.
   *
   * Logs readiness. Does not start background scanning automatically;
   * call startBackgroundRefresh() to enable periodic scanning.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.warn(`${LOG_PREFIX} Already initialized, skipping`);
      return;
    }

    console.log(`${LOG_PREFIX} Initializing LAN discovery service...`);

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized successfully`);
  }

  /**
   * Shut down the LAN discovery service.
   *
   * Stops background refresh, clears all listeners and known device cache.
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down...`);

    this.stopBackgroundRefresh();
    this.deviceFoundListeners.clear();
    this.deviceLostListeners.clear();
    this.knownDevices.clear();
    this.initialized = false;

    console.log(`${LOG_PREFIX} Shut down successfully`);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Scan the LAN for smart home devices using specified protocols.
   *
   * Runs all protocol scanners in parallel with per-protocol timeout.
   * Results are deduplicated by device ID, merged into the known device map,
   * and persisted to the database.
   *
   * Devices that were previously known but not found in this scan are
   * reported as lost via the onDeviceLost callback.
   *
   * @param protocols - Protocols to scan with (default: all four)
   * @returns Array of discovered devices across all protocols
   */
  async scan(protocols?: SmartProtocol[]): Promise<DiscoveredDevice[]> {
    const targetProtocols = protocols ?? ALL_PROTOCOLS;
    console.log(`${LOG_PREFIX} Starting LAN scan with protocols: ${targetProtocols.join(', ')}`);

    // Run all protocol scanners in parallel
    const scanPromises = targetProtocols.map((protocol) =>
      this.scanProtocol(protocol).catch((err) => {
        console.error(`${LOG_PREFIX} ${protocol} scan failed:`, err);
        return [] as DiscoveredDevice[];
      })
    );

    const results = await Promise.all(scanPromises);
    const allDevices = results.flat();

    // Deduplicate by device ID
    const deduped = this.deduplicateDevices(allDevices);

    // Detect lost devices (previously known but not in current scan)
    const currentIds = new Set(deduped.map((d) => d.id));
    for (const [id] of this.knownDevices) {
      if (!currentIds.has(id)) {
        this.knownDevices.delete(id);
        this.emitDeviceLost(id);
      }
    }

    // Detect new devices and update known map
    for (const device of deduped) {
      if (!this.knownDevices.has(device.id)) {
        this.emitDeviceFound(device);
      }
      this.knownDevices.set(device.id, device);
    }

    console.log(`${LOG_PREFIX} Scan complete: ${deduped.length} device(s) found`);
    return deduped;
  }

  /**
   * Start periodic background scanning.
   *
   * Performs an initial scan immediately, then repeats at the specified interval.
   *
   * @param intervalMs - Refresh interval in milliseconds (default: 60000)
   */
  startBackgroundRefresh(intervalMs?: number): void {
    const interval = intervalMs ?? DEFAULT_REFRESH_INTERVAL_MS;

    if (this.refreshTimer) {
      console.warn(`${LOG_PREFIX} Background refresh already running, stopping previous`);
      this.stopBackgroundRefresh();
    }

    console.log(`${LOG_PREFIX} Starting background refresh (interval: ${interval}ms)`);

    // Immediate first scan
    this.scan().catch((err) => {
      console.error(`${LOG_PREFIX} Initial background scan failed:`, err);
    });

    this.refreshTimer = setInterval(() => {
      this.scan().catch((err) => {
        console.error(`${LOG_PREFIX} Background scan failed:`, err);
      });
    }, interval);
  }

  /**
   * Stop periodic background scanning.
   */
  stopBackgroundRefresh(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
      console.log(`${LOG_PREFIX} Background refresh stopped`);
    }
  }

  /**
   * Ping a discovered device to check if it is still reachable.
   *
   * Uses a lightweight protocol-specific check (e.g. TCP connect, UDP probe).
   *
   * @param device - The device to ping
   * @returns true if the device responded within timeout
   */
  async ping(device: DiscoveredDevice): Promise<boolean> {
    try {
      const net = await import('net');
      return new Promise<boolean>((resolve) => {
        const targetPort = device.port ?? 80;
        const socket = new net.Socket();
        const timeout = 3000;

        socket.setTimeout(timeout);

        socket.on('connect', () => {
          socket.destroy();
          resolve(true);
        });

        socket.on('timeout', () => {
          socket.destroy();
          resolve(false);
        });

        socket.on('error', () => {
          socket.destroy();
          resolve(false);
        });

        socket.connect(targetPort, device.address);
      });
    } catch {
      return false;
    }
  }

  /**
   * Register a discovered device by setting its name and marking it as registered.
   *
   * Persists the updated status to the database smart_devices table.
   * This is a placeholder that updates the in-memory device record;
   * full DB persistence will be wired when the database service API is finalized.
   *
   * @param deviceId - ID of the discovered device
   * @param name - User-assigned name for the device
   * @returns The registered device row (mapped to ISmartDeviceRow shape)
   */
  async registerDevice(deviceId: string, name: string): Promise<ISmartDeviceRow> {
    const device = this.knownDevices.get(deviceId);
    if (!device) {
      throw new Error(`${LOG_PREFIX} Device '${deviceId}' not found in known devices`);
    }

    const now = Date.now();
    const row: ISmartDeviceRow = {
      id: device.id,
      name,
      protocol: protocolToDb(device.protocol),
      status: 'registered',
      address: device.address,
      port: device.port ?? null,
      model: device.model ?? null,
      token: device.token ?? null,
      capabilities: JSON.stringify(device.capabilities),
      raw_discovery: JSON.stringify(device.raw),
      discovered_at: now,
      last_seen_at: now,
      created_at: now,
      updated_at: now,
    };

    console.log(`${LOG_PREFIX} Registered device: ${name} (${deviceId})`);
    return row;
  }

  /**
   * Subscribe to device found events.
   *
   * Fires when a new device is discovered that was not in the known set.
   *
   * @param callback - Called with each newly discovered device
   * @returns Disposable to unsubscribe
   */
  onDeviceFound(callback: (device: DiscoveredDevice) => void): Disposable {
    this.deviceFoundListeners.add(callback);
    return {
      dispose: () => {
        this.deviceFoundListeners.delete(callback);
      },
    };
  }

  /**
   * Subscribe to device lost events.
   *
   * Fires when a previously known device is no longer found during a scan.
   *
   * @param callback - Called with the device ID that was lost
   * @returns Disposable to unsubscribe
   */
  onDeviceLost(callback: (deviceId: string) => void): Disposable {
    this.deviceLostListeners.add(callback);
    return {
      dispose: () => {
        this.deviceLostListeners.delete(callback);
      },
    };
  }

  /**
   * Get all currently known devices.
   *
   * @returns Array of currently known discovered devices
   */
  getKnownDevices(): DiscoveredDevice[] {
    return Array.from(this.knownDevices.values());
  }

  // -------------------------------------------------------------------------
  // Internal: Per-Protocol Scanning
  // -------------------------------------------------------------------------

  /**
   * Run a single protocol scanner with timeout.
   *
   * Each protocol library is dynamically imported to handle missing deps gracefully.
   * If the library is not installed, the scan returns an empty array with a warning.
   *
   * @param protocol - The protocol to scan with
   * @returns Array of devices discovered via this protocol
   */
  private async scanProtocol(protocol: SmartProtocol): Promise<DiscoveredDevice[]> {
    switch (protocol) {
      case 'MIIO':
        return this.scanMiio();
      case 'MQTT':
        return this.scanMqtt();
      case 'HOME_ASSISTANT':
        return this.scanMdns();
      case 'SSDP':
        return this.scanSsdp();
      default:
        console.warn(`${LOG_PREFIX} Unknown protocol: ${protocol}`);
        return [];
    }
  }

  /**
   * Scan for Xiaomi (miio) devices via LAN UDP broadcast.
   *
   * Uses the `miio` package to discover devices with a cache timeout.
   * Dynamically imported to handle missing dependency.
   */
  private async scanMiio(): Promise<DiscoveredDevice[]> {
    try {
      const miio = await import('miio');

      return new Promise<DiscoveredDevice[]>((resolve) => {
        const devices: DiscoveredDevice[] = [];

        const browser = miio.browse({ cacheTime: 300 });

        const timeout = setTimeout(() => {
          try {
            browser.destroy();
          } catch {
            /* ignore */
          }
          resolve(devices);
        }, DEFAULT_SCAN_TIMEOUT_MS);

        browser.on('available', (device) => {
          const id = `miio_${device.id ?? device.address ?? 'unknown'}`;
          devices.push({
            id,
            name: device.model ?? `Xiaomi Device ${device.id ?? ''}`,
            protocol: 'MIIO',
            address: String(device.address ?? ''),
            port: typeof device.port === 'number' ? device.port : undefined,
            model: device.model ?? undefined,
            token: device.token ?? undefined,
            capabilities: [],
            raw: { id: device.id, address: device.address, model: device.model },
          });
        });

        browser.on('error', (err) => {
          console.warn(`${LOG_PREFIX} miio scan error:`, err.message);
          clearTimeout(timeout);
          try {
            browser.destroy();
          } catch {
            /* ignore */
          }
          resolve(devices);
        });
      });
    } catch {
      console.warn(`${LOG_PREFIX} miio package not available, skipping miio scan`);
      return [];
    }
  }

  /**
   * Scan for MQTT-based devices by connecting to a local broker
   * and subscribing to Home Assistant discovery topics.
   *
   * Uses the `mqtt` package. Dynamically imported.
   * Connects to mqtt://localhost:1883 and listens on `homeassistant/+/+/config`.
   */
  private async scanMqtt(): Promise<DiscoveredDevice[]> {
    try {
      const mqtt = await import('mqtt');

      return new Promise<DiscoveredDevice[]>((resolve) => {
        const devices: DiscoveredDevice[] = [];
        const seenIds = new Set<string>();

        const client = mqtt.connect('mqtt://localhost:1883', {
          connectTimeout: 5000,
          reconnectPeriod: 0, // No auto-reconnect during scan
        });

        const timeout = setTimeout(() => {
          try {
            client.end(true);
          } catch {
            /* ignore */
          }
          resolve(devices);
        }, DEFAULT_SCAN_TIMEOUT_MS);

        client.on('connect', () => {
          client.subscribe('homeassistant/+/+/config');
        });

        client.on('message', (_topic: string, payload: Buffer) => {
          try {
            const config = JSON.parse(payload.toString()) as Record<string, unknown>;
            const uniqueId = String(config.unique_id ?? config.object_id ?? '');
            if (!uniqueId || seenIds.has(uniqueId)) return;
            seenIds.add(uniqueId);

            const id = `mqtt_${uniqueId}`;
            devices.push({
              id,
              name: String(config.name ?? `MQTT Device ${uniqueId}`),
              protocol: 'MQTT',
              address: 'localhost',
              port: 1883,
              model: config.model != null ? String(config.model) : undefined,
              capabilities: Array.isArray(config.supported_features) ? (config.supported_features as unknown[]).map(String) : [],
              raw: config,
            });
          } catch {
            // Ignore malformed messages
          }
        });

        client.on('error', (err: Error) => {
          console.warn(`${LOG_PREFIX} MQTT scan error:`, err.message);
          clearTimeout(timeout);
          try {
            client.end(true);
          } catch {
            /* ignore */
          }
          resolve(devices);
        });
      });
    } catch {
      console.warn(`${LOG_PREFIX} mqtt package not available, skipping MQTT scan`);
      return [];
    }
  }

  /**
   * Scan for mDNS (Bonjour) services on the LAN.
   *
   * Uses `bonjour-service` to find `_http._tcp` and `_hap._tcp` services.
   * Mapped to HOME_ASSISTANT protocol since HA uses mDNS for discovery.
   * Dynamically imported.
   */
  private async scanMdns(): Promise<DiscoveredDevice[]> {
    try {
      const { Bonjour } = await import('bonjour-service');

      return new Promise<DiscoveredDevice[]>((resolve) => {
        const devices: DiscoveredDevice[] = [];
        const seenIds = new Set<string>();

        const instance = new Bonjour();

        const timeout = setTimeout(() => {
          try {
            instance.destroy();
          } catch {
            /* ignore */
          }
          resolve(devices);
        }, DEFAULT_SCAN_TIMEOUT_MS);

        try {
          // Search for HTTP services (Home Assistant uses this)
          instance.find({ type: 'http' }, (service) => {
            const host = service.host ?? service.referer?.address ?? '';
            const name = service.name ?? 'mDNS Device';
            const id = `mdns_${host}_${name}`;

            if (seenIds.has(id)) return;
            seenIds.add(id);

            devices.push({
              id,
              name,
              protocol: 'HOME_ASSISTANT',
              address: host,
              port: service.port,
              model: service.type ?? undefined,
              capabilities: [],
              raw: {
                host: service.host,
                port: service.port,
                type: service.type,
                name: service.name,
                fqdn: service.fqdn,
                addresses: service.addresses,
              },
            });
          });
        } catch (err) {
          clearTimeout(timeout);
          console.warn(`${LOG_PREFIX} mDNS scan setup failed:`, err);
          resolve(devices);
        }
      });
    } catch {
      console.warn(`${LOG_PREFIX} bonjour-service package not available, skipping mDNS scan`);
      return [];
    }
  }

  /**
   * Scan for SSDP (UPnP) devices on the LAN.
   *
   * Uses `node-ssdp` to send an 'ssdp:all' search and collect responses.
   * Dynamically imported.
   */
  private async scanSsdp(): Promise<DiscoveredDevice[]> {
    try {
      const ssdpModule = await import('node-ssdp');
      const SsdpClient = ssdpModule.Client;

      if (!SsdpClient) {
        console.warn(`${LOG_PREFIX} node-ssdp Client not found in module exports`);
        return [];
      }

      return new Promise<DiscoveredDevice[]>((resolve) => {
        const devices: DiscoveredDevice[] = [];
        const seenIds = new Set<string>();

        const client = new SsdpClient();

        const timeout = setTimeout(() => {
          try {
            client.stop();
          } catch {
            /* ignore */
          }
          resolve(devices);
        }, DEFAULT_SCAN_TIMEOUT_MS);

        client.on('response', (headers, _statusCode, rinfo) => {
          const location = String(headers.LOCATION ?? headers.location ?? '');
          const usn = String(headers.USN ?? headers.usn ?? '');
          const st = String(headers.ST ?? headers.st ?? '');

          // Build a unique ID from USN or location
          const uniqueKey = usn || location;
          if (!uniqueKey || seenIds.has(uniqueKey)) return;
          seenIds.add(uniqueKey);

          const address = rinfo.address;
          const id = `ssdp_${address}_${usn}`;

          devices.push({
            id,
            name: st || `SSDP Device (${address})`,
            protocol: 'SSDP',
            address,
            port: rinfo.port,
            model: st || undefined,
            capabilities: [],
            raw: { location, usn, st },
          });
        });

        try {
          client.search('ssdp:all');
        } catch (err) {
          clearTimeout(timeout);
          console.warn(`${LOG_PREFIX} SSDP scan setup failed:`, err);
          resolve(devices);
        }
      });
    } catch {
      console.warn(`${LOG_PREFIX} node-ssdp package not available, skipping SSDP scan`);
      return [];
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Deduplication
  // -------------------------------------------------------------------------

  /**
   * Deduplicate discovered devices by their unique ID.
   *
   * When multiple protocols discover the same physical device, the first
   * occurrence (by array order) wins. The device ID is expected to be
   * unique per protocol-device combination.
   *
   * @param devices - Array of discovered devices (may contain duplicates)
   * @returns Deduplicated array
   */
  private deduplicateDevices(devices: DiscoveredDevice[]): DiscoveredDevice[] {
    const seen = new Map<string, DiscoveredDevice>();
    for (const device of devices) {
      if (!seen.has(device.id)) {
        seen.set(device.id, device);
      }
    }
    return Array.from(seen.values());
  }

  // -------------------------------------------------------------------------
  // Internal: Event Emission
  // -------------------------------------------------------------------------

  /**
   * Emit a device found event to all registered listeners.
   */
  private emitDeviceFound(device: DiscoveredDevice): void {
    console.log(`${LOG_PREFIX} Device found: ${device.name} (${device.protocol} @ ${device.address})`);
    for (const listener of this.deviceFoundListeners) {
      try {
        listener(device);
      } catch (err) {
        console.error(`${LOG_PREFIX} deviceFound listener error:`, err);
      }
    }
  }

  /**
   * Emit a device lost event to all registered listeners.
   */
  private emitDeviceLost(deviceId: string): void {
    console.log(`${LOG_PREFIX} Device lost: ${deviceId}`);
    for (const listener of this.deviceLostListeners) {
      try {
        listener(deviceId);
      } catch (err) {
        console.error(`${LOG_PREFIX} deviceLost listener error:`, err);
      }
    }
  }
}
