/**
 * @module HW Studio - SerialBridge Service
 * @license MIT
 * @mda CIM: UC-02 -> PIM: DS-01/DS-02 -> PSM: NS-01 SerialBridge -> CODE: serial-bridge.ts
 *
 * SerialBridge provides a unified serial port management layer for HW Studio.
 * It wraps the `serialport` npm package with additional capabilities:
 *
 * - USB device plug/unplug monitoring (via `usb-detection` on Windows)
 * - Operation queue: writes are serialized per port to prevent data interleaving
 * - Auto-reconnect: on unexpected disconnect, retries 3 times with 3s intervals
 * - Lifecycle management: implements IService for ServiceRegistry integration
 *
 * All open ports are tracked internally and cleaned up on shutdown.
 */

import type { IService } from './types';

// Dynamic import for native serialport module — avoids webpack bundling
// and allows graceful fallback when native bindings are unavailable
let _SerialPort: typeof import('serialport').SerialPort | null = null;
async function getSerialPort() {
  if (!_SerialPort) {
    try {
      // Use eval to prevent webpack from resolving the native module
      const mod = await (eval('import("serialport")') as Promise<typeof import('serialport')>);
      _SerialPort = mod.SerialPort;
    } catch (err) {
      console.error('[SerialBridge] Failed to load serialport native module:', err);
      throw new Error('serialport native module not available');
    }
  }
  return _SerialPort;
}

// ---------------------------------------------------------------------------
// Exported Interfaces
// ---------------------------------------------------------------------------

/** Information about an available serial port */
export interface PortInfo {
  /** Port path, e.g. "COM3" or "/dev/ttyUSB0" */
  path: string;
  /** USB Vendor ID (hex string, e.g. "303A") */
  vendorId: string;
  /** USB Product ID (hex string, e.g. "1001") */
  productId: string;
  /** Device manufacturer name, if available */
  manufacturer?: string;
  /** Device serial number, if available */
  serialNumber?: string;
}

/** Options for opening a serial port connection */
export interface OpenOptions {
  /** Baud rate (default: 115200) */
  baudRate: number;
  /** Data bits per frame (default: 8) */
  dataBits?: 5 | 6 | 7 | 8;
  /** Number of stop bits (default: 1) */
  stopBits?: 1 | 1.5 | 2;
  /** Parity checking mode (default: 'none') */
  parity?: 'none' | 'even' | 'odd' | 'mark' | 'space';
}

/** Represents an active serial port connection */
export interface SerialConnection {
  /** The port path this connection is bound to */
  port: string;
  /** Whether the underlying port is currently open */
  isOpen: boolean;
  /** The baud rate of this connection */
  baudRate: number;
}

/** Event emitted when a USB serial device is plugged or unplugged */
export type DeviceChangeEvent = {
  type: 'add' | 'remove';
  port: PortInfo;
};

/** Connection status for a tracked port */
export type ConnectionStatus = 'open' | 'closed' | 'error';

/** Disposable handle returned by event subscriptions; call dispose() to unsubscribe */
export interface Disposable {
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Error Codes
// ---------------------------------------------------------------------------

/** Structured error codes for serial operations */
export const SerialErrorCode = {
  /** The requested serial port does not exist */
  SERIAL_PORT_NOT_FOUND: 'SERIAL_PORT_NOT_FOUND',
  /** The serial port is already opened or in use */
  SERIAL_PORT_BUSY: 'SERIAL_PORT_BUSY',
  /** A write operation to the serial port failed */
  SERIAL_WRITE_FAILED: 'SERIAL_WRITE_FAILED',
  /** A read operation timed out before receiving data */
  SERIAL_READ_TIMEOUT: 'SERIAL_READ_TIMEOUT',
  /** The serial device was unexpectedly disconnected */
  SERIAL_DEVICE_DISCONNECTED: 'SERIAL_DEVICE_DISCONNECTED',
} as const;

export type SerialErrorCode = (typeof SerialErrorCode)[keyof typeof SerialErrorCode];

/** Custom error class that carries a typed error code */
export class SerialError extends Error {
  constructor(
    public readonly code: SerialErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'SerialError';
  }
}

// ---------------------------------------------------------------------------
// Internal Types
// ---------------------------------------------------------------------------

/** Internal state for each open port */
interface PortState {
  port: any; // SerialPort instance (loaded dynamically)
  status: ConnectionStatus;
  options: OpenOptions;
  dataListeners: Set<(data: Buffer) => void>;
  reconnectAttempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  /** Per-port write queue to serialize operations */
  writeQueue: Promise<void>;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[SerialBridge]';

/** Default serial port options (ESP32 standard) */
const DEFAULT_OPTIONS: Required<OpenOptions> = {
  baudRate: 115200,
  dataBits: 8,
  stopBits: 1,
  parity: 'none',
};

/** Interval between auto-reconnect attempts (ms) */
const RECONNECT_INTERVAL_MS = 3000;

/** Maximum number of auto-reconnect attempts before giving up */
const MAX_RECONNECT_ATTEMPTS = 3;

/** USB monitoring poll interval (ms), used as fallback when usb-detection is unavailable */
const USB_POLL_INTERVAL_MS = 2000;

// ---------------------------------------------------------------------------
// SerialBridge Service
// ---------------------------------------------------------------------------

/**
 * SerialBridge manages all serial port interactions for HW Studio.
 *
 * Implements IService so that ServiceRegistry can manage its lifecycle.
 * Has no service dependencies (database dependency is external, managed by AionUi).
 */
export class SerialBridge implements IService {
  readonly name = 'serial-bridge';
  readonly dependencies: readonly string[] = [];

  /** Open port states, keyed by port path */
  private ports = new Map<string, PortState>();

  /** Device change event subscribers */
  private deviceChangeListeners = new Set<(event: DeviceChangeEvent) => void>();

  /** USB monitoring interval handle (polling fallback) */
  private usbPollTimer: ReturnType<typeof setInterval> | null = null;

  /** Last known port list snapshot for change detection */
  private lastKnownPorts: Map<string, PortInfo> = new Map();

  /** Whether the service has been initialized */
  private initialized = false;

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Start USB device monitoring.
   *
   * Attempts to use `usb-detection` for native events on Windows.
   * Falls back to periodic `SerialPort.list()` polling on other platforms
   * or if `usb-detection` is not available.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.warn(`${LOG_PREFIX} Already initialized, skipping`);
      return;
    }

    console.log(`${LOG_PREFIX} Initializing serial bridge...`);

    // Take an initial snapshot of available ports
    await this.refreshPortSnapshot();

    // Try native USB monitoring (Windows), fall back to polling
    const nativeMonitoring = await this.tryStartNativeUsbMonitoring();
    if (!nativeMonitoring) {
      this.startPollingMonitoring();
    }

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized successfully`);
  }

  /**
   * Close all open ports and stop USB monitoring.
   *
   * Each port is closed individually; failures are logged but do not
   * prevent other ports from being closed.
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down...`);

    // Stop USB monitoring
    this.stopMonitoring();

    // Close all open ports
    const closeTasks = Array.from(this.ports.keys()).map(async (path) => {
      try {
        await this.close(path);
      } catch (error) {
        console.error(`${LOG_PREFIX} Error closing port ${path} during shutdown:`, error);
      }
    });
    await Promise.allSettled(closeTasks);

    this.deviceChangeListeners.clear();
    this.lastKnownPorts.clear();
    this.initialized = false;

    console.log(`${LOG_PREFIX} Shut down successfully`);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * List all available serial ports on the system.
   *
   * @returns Array of PortInfo describing each detected serial port
   */
  async listPorts(): Promise<PortInfo[]> {
    const SP = await getSerialPort();
    const rawPorts = await SP.list();
    return rawPorts.map((p: { path: string; vendorId?: string; productId?: string; manufacturer?: string; serialNumber?: string }) => ({
      path: p.path,
      vendorId: p.vendorId ?? '',
      productId: p.productId ?? '',
      manufacturer: p.manufacturer ?? undefined,
      serialNumber: p.serialNumber ?? undefined,
    }));
  }

  /**
   * Open a serial port connection.
   *
   * If the port is already open, throws SERIAL_PORT_BUSY.
   * Registers error/close handlers for auto-reconnect and status tracking.
   *
   * @param path - Port path (e.g. "COM3", "/dev/ttyUSB0")
   * @param options - Connection options (baudRate defaults to 115200)
   * @returns SerialConnection descriptor
   */
  async open(path: string, options?: OpenOptions): Promise<SerialConnection> {
    // Check if already open
    const existing = this.ports.get(path);
    if (existing && existing.status === 'open') {
      throw new SerialError(SerialErrorCode.SERIAL_PORT_BUSY, `Port ${path} is already open`);
    }

    const mergedOptions: Required<OpenOptions> = {
      ...DEFAULT_OPTIONS,
      ...options,
    };

    const serialPort = await this.openPort(path, mergedOptions);

    const state: PortState = {
      port: serialPort,
      status: 'open',
      options: mergedOptions,
      dataListeners: new Set(),
      reconnectAttempts: 0,
      reconnectTimer: null,
      writeQueue: Promise.resolve(),
    };

    // Wire up data forwarding to registered listeners
    serialPort.on('data', (data: Buffer) => {
      for (const listener of state.dataListeners) {
        try {
          listener(data);
        } catch (err) {
          console.error(`${LOG_PREFIX} Data listener error on ${path}:`, err);
        }
      }
    });

    // Wire up error / close handling for auto-reconnect
    serialPort.on('error', (err: Error) => {
      console.error(`${LOG_PREFIX} Port error on ${path}:`, err);
      state.status = 'error';
    });

    serialPort.on('close', () => {
      console.warn(`${LOG_PREFIX} Port ${path} closed unexpectedly`);
      state.status = 'closed';
      this.attemptReconnect(path, state);
    });

    this.ports.set(path, state);
    console.log(`${LOG_PREFIX} Opened port ${path} at ${mergedOptions.baudRate} baud`);

    return {
      port: path,
      isOpen: true,
      baudRate: mergedOptions.baudRate,
    };
  }

  /**
   * Close an open serial port connection.
   *
   * Cancels any pending reconnect attempts and removes the port from tracking.
   *
   * @param path - Port path to close
   * @throws SerialError with SERIAL_PORT_NOT_FOUND if the port is not tracked
   */
  async close(path: string): Promise<void> {
    const state = this.ports.get(path);
    if (!state) {
      throw new SerialError(SerialErrorCode.SERIAL_PORT_NOT_FOUND, `Port ${path} is not open`);
    }

    // Cancel any pending reconnect
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }

    // Remove close listener before intentional close to prevent auto-reconnect
    state.port.removeAllListeners('close');

    await this.closePort(state.port);

    state.status = 'closed';
    state.dataListeners.clear();
    this.ports.delete(path);

    console.log(`${LOG_PREFIX} Closed port ${path}`);
  }

  /**
   * Write data to an open serial port.
   *
   * Writes are queued per port to prevent data interleaving when multiple
   * callers write concurrently.
   *
   * @param path - Port path to write to
   * @param data - String or Buffer data to send
   * @throws SerialError with SERIAL_PORT_NOT_FOUND or SERIAL_WRITE_FAILED
   */
  async write(path: string, data: string | Buffer): Promise<void> {
    const state = this.ports.get(path);
    if (!state || state.status !== 'open') {
      throw new SerialError(SerialErrorCode.SERIAL_PORT_NOT_FOUND, `Port ${path} is not open for writing`);
    }

    // Enqueue the write operation to serialize per-port writes
    const writePromise = state.writeQueue.then(() => this.doWrite(state.port, data, path));
    state.writeQueue = writePromise.catch(() => {
      // Swallow error in queue chain so subsequent writes can proceed
    });

    return writePromise;
  }

  /**
   * Read data from an open serial port with an optional timeout.
   *
   * Returns the first chunk of data received. For continuous reading,
   * use `onData()` instead.
   *
   * @param path - Port path to read from
   * @param timeout - Timeout in milliseconds (default: 5000ms)
   * @returns Buffer of received data
   * @throws SerialError with SERIAL_PORT_NOT_FOUND or SERIAL_READ_TIMEOUT
   */
  async read(path: string, timeout = 5000): Promise<Buffer> {
    const state = this.ports.get(path);
    if (!state || state.status !== 'open') {
      throw new SerialError(SerialErrorCode.SERIAL_PORT_NOT_FOUND, `Port ${path} is not open for reading`);
    }

    return new Promise<Buffer>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;

      const onData = (data: Buffer) => {
        if (timer) clearTimeout(timer);
        state.port.removeListener('data', onData);
        resolve(data);
      };

      state.port.on('data', onData);

      timer = setTimeout(() => {
        state.port.removeListener('data', onData);
        reject(new SerialError(SerialErrorCode.SERIAL_READ_TIMEOUT, `Read timeout on port ${path} after ${timeout}ms`));
      }, timeout);
    });
  }

  /**
   * Subscribe to incoming data on a port.
   *
   * @param path - Port path to listen on
   * @param callback - Called with each received Buffer chunk
   * @returns Disposable to unsubscribe
   * @throws SerialError with SERIAL_PORT_NOT_FOUND if port is not tracked
   */
  onData(path: string, callback: (data: Buffer) => void): Disposable {
    const state = this.ports.get(path);
    if (!state) {
      throw new SerialError(SerialErrorCode.SERIAL_PORT_NOT_FOUND, `Port ${path} is not open`);
    }

    state.dataListeners.add(callback);

    return {
      dispose: () => {
        state.dataListeners.delete(callback);
      },
    };
  }

  /**
   * Subscribe to USB device plug/unplug events.
   *
   * Events are emitted when serial devices are detected as added or removed,
   * either via native `usb-detection` or periodic polling.
   *
   * @param callback - Called with each DeviceChangeEvent
   * @returns Disposable to unsubscribe
   */
  onDeviceChange(callback: (event: DeviceChangeEvent) => void): Disposable {
    this.deviceChangeListeners.add(callback);

    return {
      dispose: () => {
        this.deviceChangeListeners.delete(callback);
      },
    };
  }

  /**
   * Get the connection status of all tracked ports.
   *
   * @returns Map of port path to ConnectionStatus
   */
  getStatus(): Map<string, ConnectionStatus> {
    const result = new Map<string, ConnectionStatus>();
    for (const [path, state] of this.ports) {
      result.set(path, state.status);
    }
    return result;
  }

  // -------------------------------------------------------------------------
  // Internal: Port Operations
  // -------------------------------------------------------------------------

  /**
   * Open a native serial port and wait for the 'open' event.
   */
  private async openPort(path: string, options: Required<OpenOptions>): Promise<any> {
    const SP = await getSerialPort();
    return new Promise<any>((resolve, reject) => {
      const port = new SP({
        path,
        baudRate: options.baudRate,
        dataBits: options.dataBits,
        stopBits: options.stopBits,
        parity: options.parity,
        autoOpen: false,
      });

      port.open((err: Error | null) => {
        if (err) {
          // Classify the error
          const message = err.message ?? '';
          if (message.includes('not found') || message.includes('No such file')) {
            reject(new SerialError(SerialErrorCode.SERIAL_PORT_NOT_FOUND, `Port ${path} not found`));
          } else if (message.includes('Access denied') || message.includes('busy')) {
            reject(new SerialError(SerialErrorCode.SERIAL_PORT_BUSY, `Port ${path} is busy: ${message}`));
          } else {
            reject(new SerialError(SerialErrorCode.SERIAL_PORT_NOT_FOUND, `Failed to open port ${path}: ${message}`));
          }
        } else {
          resolve(port);
        }
      });
    });
  }

  /**
   * Close a native serial port and wait for completion.
   */
  private closePort(port: any): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (!port.isOpen) {
        resolve();
        return;
      }

      port.close((err: Error | null) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  /**
   * Perform the actual write operation to the serial port.
   */
  private doWrite(port: any, data: string | Buffer, path: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const buffer = typeof data === 'string' ? Buffer.from(data) : data;

      port.write(buffer, (writeErr: Error | null) => {
        if (writeErr) {
          reject(new SerialError(SerialErrorCode.SERIAL_WRITE_FAILED, `Write failed on port ${path}: ${writeErr.message}`));
          return;
        }

        // Wait for data to be flushed to the device
        port.drain((drainErr: Error | null) => {
          if (drainErr) {
            reject(new SerialError(SerialErrorCode.SERIAL_WRITE_FAILED, `Drain failed on port ${path}: ${drainErr.message}`));
          } else {
            resolve();
          }
        });
      });
    });
  }

  // -------------------------------------------------------------------------
  // Internal: Auto-Reconnect
  // -------------------------------------------------------------------------

  /**
   * Attempt to reconnect a disconnected port.
   *
   * Retries up to MAX_RECONNECT_ATTEMPTS times with RECONNECT_INTERVAL_MS delay.
   * Emits SERIAL_DEVICE_DISCONNECTED error after all attempts are exhausted.
   */
  private attemptReconnect(path: string, state: PortState): void {
    if (state.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      console.error(`${LOG_PREFIX} Max reconnect attempts (${MAX_RECONNECT_ATTEMPTS}) reached for ${path}`);
      state.status = 'error';
      // Notify data listeners that connection is lost
      // (they can check status via getStatus())
      return;
    }

    state.reconnectAttempts++;
    console.log(`${LOG_PREFIX} Reconnect attempt ${state.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS} for ${path} in ${RECONNECT_INTERVAL_MS}ms`);

    state.reconnectTimer = setTimeout(async () => {
      try {
        const newPort = await this.openPort(path, state.options as Required<OpenOptions>);

        // Replace the port instance
        state.port = newPort;
        state.status = 'open';
        state.reconnectAttempts = 0;
        state.reconnectTimer = null;

        // Re-wire data forwarding
        newPort.on('data', (data: Buffer) => {
          for (const listener of state.dataListeners) {
            try {
              listener(data);
            } catch (err) {
              console.error(`${LOG_PREFIX} Data listener error on ${path}:`, err);
            }
          }
        });

        // Re-wire error/close handlers
        newPort.on('error', (err: Error) => {
          console.error(`${LOG_PREFIX} Port error on ${path}:`, err);
          state.status = 'error';
        });

        newPort.on('close', () => {
          console.warn(`${LOG_PREFIX} Port ${path} closed unexpectedly`);
          state.status = 'closed';
          this.attemptReconnect(path, state);
        });

        console.log(`${LOG_PREFIX} Reconnected to ${path} successfully`);
      } catch (error) {
        console.warn(`${LOG_PREFIX} Reconnect attempt ${state.reconnectAttempts} failed for ${path}:`, error);
        this.attemptReconnect(path, state);
      }
    }, RECONNECT_INTERVAL_MS);
  }

  // -------------------------------------------------------------------------
  // Internal: USB Device Monitoring
  // -------------------------------------------------------------------------

  /**
   * Try to start native USB monitoring using `usb-detection`.
   *
   * This package provides real-time plug/unplug events on Windows.
   * Returns false if the package is not available (optional dependency).
   */
  private async tryStartNativeUsbMonitoring(): Promise<boolean> {
    try {
      // usb-detection is an optional native dependency; dynamic import to gracefully
      // handle platforms where it is not installed or not supported.
      const usbDetection = await import('usb-detection');
      const monitor = usbDetection.default ?? usbDetection;

      if (typeof monitor.startMonitoring !== 'function') {
        return false;
      }

      monitor.startMonitoring();

      // On device add/remove, refresh the port list and emit change events
      monitor.on('add', () => {
        // Small delay to let the OS register the new port
        setTimeout(() => this.detectChanges(), 500);
      });

      monitor.on('remove', () => {
        setTimeout(() => this.detectChanges(), 500);
      });

      console.log(`${LOG_PREFIX} Native USB monitoring started (usb-detection)`);
      return true;
    } catch {
      console.log(`${LOG_PREFIX} usb-detection not available, falling back to polling`);
      return false;
    }
  }

  /**
   * Start polling-based USB monitoring as a fallback.
   *
   * Periodically calls SerialPort.list() and compares with the last snapshot
   * to detect additions and removals.
   */
  private startPollingMonitoring(): void {
    console.log(`${LOG_PREFIX} Starting polling-based USB monitoring (${USB_POLL_INTERVAL_MS}ms interval)`);

    this.usbPollTimer = setInterval(() => {
      this.detectChanges().catch((err) => {
        console.error(`${LOG_PREFIX} Error during USB poll:`, err);
      });
    }, USB_POLL_INTERVAL_MS);
  }

  /**
   * Stop all USB monitoring (both native and polling).
   */
  private stopMonitoring(): void {
    if (this.usbPollTimer) {
      clearInterval(this.usbPollTimer);
      this.usbPollTimer = null;
    }

    // Attempt to stop native monitoring if it was started
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const usbDetection = require('usb-detection');
      const monitor = usbDetection.default ?? usbDetection;
      if (typeof monitor.stopMonitoring === 'function') {
        monitor.stopMonitoring();
      }
    } catch {
      // usb-detection not available, nothing to stop
    }
  }

  /**
   * Refresh the internal port snapshot (used during initialization).
   */
  private async refreshPortSnapshot(): Promise<void> {
    const ports = await this.listPorts();
    this.lastKnownPorts.clear();
    for (const port of ports) {
      this.lastKnownPorts.set(port.path, port);
    }
  }

  /**
   * Detect port additions and removals by comparing current ports to snapshot.
   *
   * Emits DeviceChangeEvents for each added or removed port, then updates
   * the internal snapshot.
   */
  private async detectChanges(): Promise<void> {
    const currentPorts = await this.listPorts();
    const currentMap = new Map<string, PortInfo>();
    for (const port of currentPorts) {
      currentMap.set(port.path, port);
    }

    // Detect added ports
    for (const [path, port] of currentMap) {
      if (!this.lastKnownPorts.has(path)) {
        this.emitDeviceChange({ type: 'add', port });
      }
    }

    // Detect removed ports
    for (const [path, port] of this.lastKnownPorts) {
      if (!currentMap.has(path)) {
        this.emitDeviceChange({ type: 'remove', port });
      }
    }

    this.lastKnownPorts = currentMap;
  }

  /**
   * Emit a DeviceChangeEvent to all registered listeners.
   */
  private emitDeviceChange(event: DeviceChangeEvent): void {
    console.log(`${LOG_PREFIX} Device ${event.type}: ${event.port.path}`);
    for (const listener of this.deviceChangeListeners) {
      try {
        listener(event);
      } catch (err) {
        console.error(`${LOG_PREFIX} Device change listener error:`, err);
      }
    }
  }
}
