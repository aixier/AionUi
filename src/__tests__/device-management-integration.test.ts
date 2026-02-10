/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Device Management Integration Test
 *
 * End-to-end integration test for the full device management lifecycle:
 *
 *   USB insert → DeviceDetector.onDeviceFound → emit 'discovered' event
 *     → user registers device → hw.device.register → DB INSERT → emit 'registered' event
 *       → provision → hw.device.provision → serial communication → DB UPDATE status/ip → emit 'online' event
 *         → USB unplug → DeviceDetector.onDeviceLost → DB UPDATE status='offline' → emit 'disconnected' event
 *
 * This test validates the complete data flow across hwDeviceBridge (device events,
 * register, provision) and hwSerialBridge (serial monitor) by:
 *
 * 1. Mocking ipcBridge to capture all provider handlers and emitted events
 * 2. Mocking the database layer (getDatabase) with an in-memory Map for devices
 * 3. Mocking serviceRegistry to return mock DeviceDetector and SerialBridge
 * 4. Calling initHwDeviceBridge() to register all IPC handlers
 * 5. Simulating device events by invoking the captured DeviceDetector callbacks
 * 6. Invoking captured IPC provider handlers directly and verifying:
 *    - Event emission order and content
 *    - Database state transitions
 *    - Correct handler return values
 *
 * Covered requirements: 1.1, 1.6, 2.1, 2.7, 2.8, 3.8, 7.1, 7.2, 7.3
 */

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

// ---------------------------------------------------------------------------
// Type definitions
// ---------------------------------------------------------------------------

type ProviderHandler = (req: any) => Promise<any>;

// ---------------------------------------------------------------------------
// Mock state — shared across all mocks
// ---------------------------------------------------------------------------

/** Captured IPC provider handler callbacks, keyed by channel name */
const capturedProviders: Record<string, ProviderHandler> = {};

/** Array of all emitted events across all channels */
const emittedEvents: Array<{ channel: string; event: any }> = [];

/** Mock database state — simulates the `devices` table rows */
let mockDeviceRows: Map<string, any>;

/** Captured DeviceDetector event callbacks from setupDeviceEventForwarding() */
let capturedOnDeviceFoundCallback: ((device: any) => void) | null = null;
let capturedOnDeviceLostCallback: ((portPath: string) => void) | null = null;

/** Captured SerialBridge.onData callback for serial data forwarding */
let capturedSerialOnDataCallback: ((data: Buffer) => void) | null = null;

/** Mock SerialBridge — simulates serial port operations for provision */
const mockSerialBridge = {
  open: jest.fn<(port: string, opts: any) => Promise<any>>().mockResolvedValue({
    port: 'COM15',
    isOpen: true,
    baudRate: 115200,
  }),
  close: jest.fn<(port: string) => Promise<void>>().mockResolvedValue(undefined),
  write: jest.fn<(port: string, data: string) => Promise<void>>().mockResolvedValue(undefined),
  read: jest.fn<(port: string, timeout: number) => Promise<Buffer>>().mockResolvedValue(Buffer.from('')),
  onData: jest.fn().mockImplementation((_port: string, callback: (data: Buffer) => void) => {
    capturedSerialOnDataCallback = callback;
    return { dispose: jest.fn() };
  }),
  onDeviceChange: jest.fn().mockImplementation(() => {
    return { dispose: jest.fn() };
  }),
};

/** Mock DeviceDetector — captures onDeviceFound/onDeviceLost callbacks */
const mockDeviceDetector = {
  scanNow: jest.fn<() => Promise<any[]>>().mockResolvedValue([]),
  onDeviceFound: jest.fn().mockImplementation((callback: (device: any) => void) => {
    capturedOnDeviceFoundCallback = callback;
    return { dispose: jest.fn() };
  }),
  onDeviceLost: jest.fn().mockImplementation((callback: (portPath: string) => void) => {
    capturedOnDeviceLostCallback = callback;
    return { dispose: jest.fn() };
  }),
};

// ---------------------------------------------------------------------------
// Mock: ../../common (ipcBridge) — unified mock for both hwDevice and hwSerial
// ---------------------------------------------------------------------------

jest.mock('../common', () => {
  const buildMockProvider = (channelName: string) => ({
    provider: (handler: ProviderHandler) => {
      capturedProviders[channelName] = handler;
    },
    invoke: jest.fn(),
  });

  const buildMockEmitter = (channelName: string) => ({
    emit: (event: any) => {
      emittedEvents.push({ channel: channelName, event });
    },
    on: jest.fn(),
  });

  return {
    ipcBridge: {
      hwDevice: {
        detect: buildMockProvider('hw.device.detect'),
        provision: buildMockProvider('hw.device.provision'),
        list: buildMockProvider('hw.device.list'),
        status: buildMockProvider('hw.device.status'),
        register: buildMockProvider('hw.device.register'),
        remove: buildMockProvider('hw.device.remove'),
        event: buildMockEmitter('hw.device.event'),
      },
      hwSerial: {
        open: buildMockProvider('hw.serial.open'),
        close: buildMockProvider('hw.serial.close'),
        write: buildMockProvider('hw.serial.write'),
        data: buildMockEmitter('hw.serial.data'),
      },
    },
  };
});

// ---------------------------------------------------------------------------
// Mock: ../process/database (getDatabase)
// ---------------------------------------------------------------------------

/**
 * Creates a mock prepared statement that delegates to mockDeviceRows.
 *
 * Supports:
 * - SELECT queries: .get() returns a matching row by serial_port or id
 * - INSERT/UPDATE/DELETE: .run() modifies mockDeviceRows accordingly
 * - SELECT * ... ORDER BY: .all() returns all rows
 */
function createMockPrepare() {
  return (sql: string) => {
    const sqlLower = sql.toLowerCase().trim();

    return {
      get: (...args: any[]) => {
        // SELECT ... WHERE serial_port = ?
        if (sqlLower.includes('where serial_port')) {
          const portArg = args[0];
          for (const [, row] of mockDeviceRows) {
            if (row.serial_port === portArg) {
              return { ...row };
            }
          }
          return undefined;
        }
        // SELECT ... WHERE id = ?
        if (sqlLower.includes('where id')) {
          const idArg = args[0];
          const row = mockDeviceRows.get(idArg);
          return row ? { ...row } : undefined;
        }
        return undefined;
      },

      run: (...args: any[]) => {
        // INSERT INTO devices
        if (sqlLower.includes('insert into devices')) {
          const [id, name, model, serialPort, firmwareVersion, createdAt, updatedAt] = args;
          mockDeviceRows.set(id, {
            id,
            name,
            model,
            status: 'discovered',
            serial_port: serialPort,
            firmware_version: firmwareVersion,
            connection_type: 'usb_serial',
            ip_address: null,
            created_at: createdAt,
            updated_at: updatedAt,
          });
          return { changes: 1 };
        }

        // UPDATE devices SET name=?, model=?, firmware_version=?, status='discovered', updated_at=? WHERE serial_port=?
        if (sqlLower.includes('update devices') && sqlLower.includes('set name') && sqlLower.includes('where serial_port')) {
          const serialPort = args[args.length - 1];
          for (const [, row] of mockDeviceRows) {
            if (row.serial_port === serialPort) {
              row.name = args[0];
              row.model = args[1];
              row.firmware_version = args[2];
              row.status = 'discovered';
              row.updated_at = args[3];
              return { changes: 1 };
            }
          }
          return { changes: 0 };
        }

        // UPDATE devices SET status = 'online', ip_address = ?, updated_at = ? WHERE serial_port = ?
        if (sqlLower.includes("status = 'online'") && sqlLower.includes('ip_address')) {
          const [ipAddress, updatedAt, serialPort] = args;
          for (const [, row] of mockDeviceRows) {
            if (row.serial_port === serialPort) {
              row.status = 'online';
              row.ip_address = ipAddress;
              row.updated_at = updatedAt;
              return { changes: 1 };
            }
          }
          return { changes: 0 };
        }

        // UPDATE devices SET status = ?, updated_at = ? WHERE id = ?
        if (sqlLower.includes('update devices') && sqlLower.includes('set status') && sqlLower.includes('where id')) {
          const [status, updatedAt, id] = args;
          const row = mockDeviceRows.get(id);
          if (row) {
            row.status = status;
            row.updated_at = updatedAt;
            return { changes: 1 };
          }
          return { changes: 0 };
        }

        // UPDATE devices SET status = ?, updated_at = ? WHERE serial_port = ?
        // (generic status update by serial_port, used by onDeviceLost)
        if (sqlLower.includes('update devices') && sqlLower.includes('set status') && sqlLower.includes('where serial_port')) {
          const [status, updatedAt, serialPort] = args;
          for (const [, row] of mockDeviceRows) {
            if (row.serial_port === serialPort) {
              row.status = status;
              row.updated_at = updatedAt;
              return { changes: 1 };
            }
          }
          return { changes: 0 };
        }

        // DELETE FROM devices WHERE id = ?
        if (sqlLower.includes('delete from devices')) {
          const idToDelete = args[0];
          const existed = mockDeviceRows.has(idToDelete);
          mockDeviceRows.delete(idToDelete);
          return { changes: existed ? 1 : 0 };
        }

        return { changes: 0 };
      },

      all: () => {
        return Array.from(mockDeviceRows.values());
      },
    };
  };
}

jest.mock('../process/database', () => ({
  getDatabase: () => ({
    db: {
      prepare: createMockPrepare(),
    },
  }),
}));

// ---------------------------------------------------------------------------
// Mock: ../services/types (serviceRegistry)
// ---------------------------------------------------------------------------

jest.mock('../services/types', () => ({
  serviceRegistry: {
    get: (serviceName: string) => {
      if (serviceName === 'device-detector') {
        return mockDeviceDetector;
      }
      if (serviceName === 'serial-bridge') {
        return mockSerialBridge;
      }
      throw new Error(`Unknown service: ${serviceName}`);
    },
  },
}));

// ---------------------------------------------------------------------------
// Import SUT (System Under Test) — must come AFTER jest.mock() calls
// ---------------------------------------------------------------------------

import { initHwDeviceBridge } from '../process/bridge/hwDeviceBridge';

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

/**
 * Returns all emitted events on the hw.device.event channel.
 */
function getDeviceEvents(): any[] {
  return emittedEvents.filter((e) => e.channel === 'hw.device.event').map((e) => e.event);
}

/**
 * Creates a mock DetectedDevice object simulating a USB-connected ESP32.
 */
function createMockDetectedDevice(
  overrides?: Partial<{
    path: string;
    vendorId: string;
    productId: string;
    chipModel: string;
    hasFirmware: boolean;
    firmwareVersion: string;
  }>
) {
  return {
    port: {
      path: overrides?.path ?? 'COM15',
      vendorId: overrides?.vendorId ?? '303A',
      productId: overrides?.productId ?? '1001',
    },
    chipModel: overrides?.chipModel ?? 'ESP32-S3',
    hasFirmware: overrides?.hasFirmware ?? true,
    firmwareVersion: overrides?.firmwareVersion ?? 'HW-OS v1.2.0',
  };
}

// ---------------------------------------------------------------------------
// Test Suite
// ---------------------------------------------------------------------------

describe('Device Management Integration — full lifecycle', () => {
  beforeEach(() => {
    // Reset all mock state
    mockDeviceRows = new Map();
    emittedEvents.length = 0;
    capturedOnDeviceFoundCallback = null;
    capturedOnDeviceLostCallback = null;
    capturedSerialOnDataCallback = null;

    // Reset mock functions
    mockSerialBridge.open.mockClear();
    mockSerialBridge.close.mockClear();
    mockSerialBridge.write.mockClear();
    mockSerialBridge.read.mockClear();
    mockSerialBridge.onData.mockClear();

    mockDeviceDetector.scanNow.mockClear();
    mockDeviceDetector.onDeviceFound.mockClear();
    mockDeviceDetector.onDeviceLost.mockClear();

    // Reset open/close/read defaults
    mockSerialBridge.open.mockResolvedValue({
      port: 'COM15',
      isOpen: true,
      baudRate: 115200,
    });
    mockSerialBridge.close.mockResolvedValue(undefined);
    mockSerialBridge.write.mockResolvedValue(undefined);
    mockSerialBridge.read.mockResolvedValue(Buffer.from(''));

    // Clear previously captured providers
    Object.keys(capturedProviders).forEach((key) => delete capturedProviders[key]);

    // Initialize the bridge — registers all IPC handlers and event forwarding
    initHwDeviceBridge();
  });

  // =========================================================================
  // Test 1: USB insert -> discovered event (new device)
  // =========================================================================

  describe('Phase 1: USB insert -> discovered event', () => {
    it('should emit "discovered" event when a new (unregistered) device is plugged in', () => {
      expect(capturedOnDeviceFoundCallback).not.toBeNull();

      // Simulate USB insert: DeviceDetector fires onDeviceFound
      const mockDevice = createMockDetectedDevice();
      capturedOnDeviceFoundCallback!(mockDevice);

      // Should emit a 'discovered' event on hw.device.event
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('discovered');
      expect(events[0].port).toBe('COM15');
      expect(events[0].data.chipModel).toBe('ESP32-S3');
      expect(events[0].data.hasFirmware).toBe(true);
      expect(events[0].data.firmwareVersion).toBe('HW-OS v1.2.0');
      expect(typeof events[0].timestamp).toBe('number');
    });

    it('should include vendorId and productId in discovered event data', () => {
      const mockDevice = createMockDetectedDevice({
        vendorId: '10C4',
        productId: 'EA60',
        chipModel: 'CP210x',
      });
      capturedOnDeviceFoundCallback!(mockDevice);

      const events = getDeviceEvents();
      expect(events[0].data.vendorId).toBe('10C4');
      expect(events[0].data.productId).toBe('EA60');
    });
  });

  // =========================================================================
  // Test 2: Register device -> DB write -> registered event
  // =========================================================================

  describe('Phase 2: Device registration -> DB write -> registered event', () => {
    it('should register a new device: write to DB and emit "registered" event', async () => {
      const registerHandler = capturedProviders['hw.device.register'];
      expect(registerHandler).toBeDefined();

      const result = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });

      // Registration should succeed
      expect(result.success).toBe(true);
      expect(result.deviceId).toBeDefined();
      expect(result.deviceId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

      // DB should contain the new device with status='discovered'
      expect(mockDeviceRows.size).toBe(1);
      const device = mockDeviceRows.get(result.deviceId);
      expect(device).toBeDefined();
      expect(device.serial_port).toBe('COM15');
      expect(device.model).toBe('ESP32-S3');
      expect(device.name).toBe('ESP32-S3 (COM15)');
      expect(device.status).toBe('discovered');
      expect(device.firmware_version).toBe('HW-OS v1.2.0');
      expect(device.ip_address).toBeNull();

      // Should have emitted a 'registered' event
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('registered');
      expect(events[0].deviceId).toBe(result.deviceId);
      expect(events[0].port).toBe('COM15');
      expect(events[0].data.chipModel).toBe('ESP32-S3');
    });

    it('should update existing device (same serial_port) instead of duplicating', async () => {
      const registerHandler = capturedProviders['hw.device.register'];

      // Pre-seed an existing device
      const existingId = 'existing-device-id';
      mockDeviceRows.set(existingId, {
        id: existingId,
        name: 'ESP32-S3 (COM15)',
        model: 'ESP32-S3',
        status: 'online',
        serial_port: 'COM15',
        firmware_version: 'HW-OS v1.0.0',
        ip_address: '192.168.1.100',
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      const result = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v2.0.0',
      });

      // Should succeed and return existing device ID
      expect(result.success).toBe(true);
      expect(result.deviceId).toBe(existingId);

      // Should still have exactly 1 row (UPDATE, not INSERT)
      expect(mockDeviceRows.size).toBe(1);

      // Device should be updated with new firmware version and status reset
      const device = mockDeviceRows.get(existingId);
      expect(device.firmware_version).toBe('HW-OS v2.0.0');
      expect(device.status).toBe('discovered');
    });
  });

  // =========================================================================
  // Test 3: Provision -> serial communication -> DB update -> online event
  // =========================================================================

  describe('Phase 3: Provision -> serial communication -> DB update -> online event', () => {
    it('should provision device: send WiFi credentials, update DB to online, emit "online" event', async () => {
      const registerHandler = capturedProviders['hw.device.register'];
      const provisionHandler = capturedProviders['hw.device.provision'];
      expect(provisionHandler).toBeDefined();

      // Step 1: Register the device first
      const registerResult = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });
      expect(registerResult.success).toBe(true);
      const deviceId = registerResult.deviceId;

      // Verify device is in 'discovered' state before provision
      const deviceBefore = mockDeviceRows.get(deviceId);
      expect(deviceBefore.status).toBe('discovered');
      expect(deviceBefore.ip_address).toBeNull();

      // Clear events from registration phase
      emittedEvents.length = 0;

      // Step 2: Mock SerialBridge.read to return successful provision response
      mockSerialBridge.read.mockResolvedValue(Buffer.from('{"ok":true,"device_id":"esp32-001","ip":"192.168.1.42"}'));

      // Step 3: Call provision
      const provisionResult = await provisionHandler({
        port: 'COM15',
        ssid: 'MyWiFi',
        password: 'MyPassword123',
      });

      // Provision should succeed
      expect(provisionResult.success).toBe(true);
      expect(provisionResult.deviceId).toBe('esp32-001');
      expect(provisionResult.ipAddress).toBe('192.168.1.42');

      // SerialBridge should have been called with correct sequence:
      // 1. open(port, { baudRate: 115200 })
      // 2. write(port, Ctrl+C)
      // 3. write(port, wifi_connect command)
      // 4. read(port, timeout)
      // 5. close(port)
      expect(mockSerialBridge.open).toHaveBeenCalledWith('COM15', { baudRate: 115200 });
      expect(mockSerialBridge.write).toHaveBeenCalledTimes(2);
      expect(mockSerialBridge.write).toHaveBeenNthCalledWith(1, 'COM15', '\x03');
      // The second write should contain the wifi_connect command
      const wifiCmd = mockSerialBridge.write.mock.calls[1][1] as string;
      expect(wifiCmd).toContain('wifi_connect');
      expect(wifiCmd).toContain('MyWiFi');
      expect(wifiCmd).toContain('MyPassword123');
      expect(mockSerialBridge.read).toHaveBeenCalledWith('COM15', 15000);
      expect(mockSerialBridge.close).toHaveBeenCalledWith('COM15');

      // DB should be updated: status='online', ip_address set
      const deviceAfter = mockDeviceRows.get(deviceId);
      expect(deviceAfter.status).toBe('online');
      expect(deviceAfter.ip_address).toBe('192.168.1.42');

      // Should have emitted an 'online' event
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('online');
      expect(events[0].port).toBe('COM15');
      expect(events[0].data.ipAddress).toBe('192.168.1.42');
      expect(events[0].data.deviceId).toBe('esp32-001');
    });

    it('should handle provision failure gracefully without updating DB', async () => {
      const registerHandler = capturedProviders['hw.device.register'];
      const provisionHandler = capturedProviders['hw.device.provision'];

      // Register device
      const registerResult = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });
      const deviceId = registerResult.deviceId;
      emittedEvents.length = 0;

      // Mock SerialBridge.read to return failure response
      mockSerialBridge.read.mockResolvedValue(Buffer.from('{"ok":false,"error":"WiFi connection timeout"}'));

      const provisionResult = await provisionHandler({
        port: 'COM15',
        ssid: 'BadSSID',
        password: 'WrongPassword',
      });

      // Provision should fail
      expect(provisionResult.success).toBe(false);

      // DB should NOT be updated — device should remain in 'discovered' state
      const device = mockDeviceRows.get(deviceId);
      expect(device.status).toBe('discovered');
      expect(device.ip_address).toBeNull();

      // Should NOT emit an 'online' event
      const onlineEvents = getDeviceEvents().filter((e) => e.type === 'online');
      expect(onlineEvents.length).toBe(0);
    });
  });

  // =========================================================================
  // Test 4: USB unplug -> DB update status=offline -> disconnected event
  // =========================================================================

  describe('Phase 4: USB unplug -> DB update status=offline -> disconnected event', () => {
    it('should update DB to offline and emit "disconnected" event when device is unplugged', async () => {
      const registerHandler = capturedProviders['hw.device.register'];
      expect(capturedOnDeviceLostCallback).not.toBeNull();

      // Register and provision a device to 'online' state
      const registerResult = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });
      const deviceId = registerResult.deviceId;

      // Manually set device to 'online' state (simulating successful provision)
      const device = mockDeviceRows.get(deviceId)!;
      device.status = 'online';
      device.ip_address = '192.168.1.42';

      // Clear events from registration
      emittedEvents.length = 0;

      // Simulate USB unplug: DeviceDetector fires onDeviceLost
      capturedOnDeviceLostCallback!('COM15');

      // DB should be updated: status='offline'
      const deviceAfter = mockDeviceRows.get(deviceId);
      expect(deviceAfter.status).toBe('offline');
      // ip_address should be preserved (used for status recovery on reconnect)
      expect(deviceAfter.ip_address).toBe('192.168.1.42');

      // Should emit a 'disconnected' event
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('disconnected');
      expect(events[0].port).toBe('COM15');
      expect(typeof events[0].timestamp).toBe('number');
    });

    it('should handle unplug of discovered (not provisioned) device', async () => {
      const registerHandler = capturedProviders['hw.device.register'];

      // Register device (status='discovered', no ip_address)
      const registerResult = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
      });
      const deviceId = registerResult.deviceId;
      emittedEvents.length = 0;

      // Simulate USB unplug
      capturedOnDeviceLostCallback!('COM15');

      // DB should be updated to offline
      const device = mockDeviceRows.get(deviceId);
      expect(device.status).toBe('offline');

      // Should emit disconnected event
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('disconnected');
    });
  });

  // =========================================================================
  // Test 5: Full lifecycle — end to end
  // =========================================================================

  describe('Full lifecycle: discover -> register -> provision -> online -> unplug -> reconnect', () => {
    it('should complete the full device management lifecycle with correct event sequence', async () => {
      const registerHandler = capturedProviders['hw.device.register'];
      const provisionHandler = capturedProviders['hw.device.provision'];
      expect(capturedOnDeviceFoundCallback).not.toBeNull();
      expect(capturedOnDeviceLostCallback).not.toBeNull();

      // --- Step 1: USB insert (new device) ---
      const mockDevice = createMockDetectedDevice();
      capturedOnDeviceFoundCallback!(mockDevice);

      let events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('discovered');

      // --- Step 2: User registers device ---
      const registerResult = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });
      expect(registerResult.success).toBe(true);
      const deviceId = registerResult.deviceId;

      events = getDeviceEvents();
      expect(events.length).toBe(2);
      expect(events[1].type).toBe('registered');
      expect(events[1].deviceId).toBe(deviceId);

      // DB state check: discovered
      expect(mockDeviceRows.get(deviceId).status).toBe('discovered');

      // --- Step 3: Provision (WiFi configuration) ---
      mockSerialBridge.read.mockResolvedValue(Buffer.from('{"ok":true,"device_id":"esp32-001","ip":"192.168.1.42"}'));

      const provisionResult = await provisionHandler({
        port: 'COM15',
        ssid: 'HomeWiFi',
        password: 'SecretPass',
      });
      expect(provisionResult.success).toBe(true);

      events = getDeviceEvents();
      expect(events.length).toBe(3);
      expect(events[2].type).toBe('online');

      // DB state check: online with IP
      const deviceOnline = mockDeviceRows.get(deviceId);
      expect(deviceOnline.status).toBe('online');
      expect(deviceOnline.ip_address).toBe('192.168.1.42');

      // --- Step 4: USB unplug ---
      capturedOnDeviceLostCallback!('COM15');

      events = getDeviceEvents();
      expect(events.length).toBe(4);
      expect(events[3].type).toBe('disconnected');

      // DB state check: offline (ip_address preserved)
      const deviceOffline = mockDeviceRows.get(deviceId);
      expect(deviceOffline.status).toBe('offline');
      expect(deviceOffline.ip_address).toBe('192.168.1.42');

      // --- Step 5: USB reconnect (already registered device) ---
      capturedOnDeviceFoundCallback!(mockDevice);

      events = getDeviceEvents();
      expect(events.length).toBe(5);
      // Since device has ip_address, it should be restored to 'online' status
      expect(events[4].type).toBe('online');
      expect(events[4].deviceId).toBe(deviceId);

      // DB state check: back to online
      const deviceReconnected = mockDeviceRows.get(deviceId);
      expect(deviceReconnected.status).toBe('online');

      // --- Verify full event sequence ---
      const eventTypes = events.map((e) => e.type);
      expect(eventTypes).toEqual([
        'discovered', // Step 1: new device USB insert
        'registered', // Step 2: user registers device
        'online', // Step 3: provision success
        'disconnected', // Step 4: USB unplug
        'online', // Step 5: reconnect (auto-recovery with ip_address)
      ]);
    });

    it('should restore discovered device as "discovered" (not "online") when reconnecting without ip_address', async () => {
      const registerHandler = capturedProviders['hw.device.register'];

      // Register device without provisioning (no ip_address)
      const registerResult = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
      });
      const deviceId = registerResult.deviceId;
      emittedEvents.length = 0;

      // Simulate USB unplug
      capturedOnDeviceLostCallback!('COM15');

      // Verify disconnected
      expect(mockDeviceRows.get(deviceId).status).toBe('offline');

      // Simulate USB reconnect
      const mockDevice = createMockDetectedDevice({ hasFirmware: false });
      capturedOnDeviceFoundCallback!(mockDevice);

      // Since device has no ip_address, it should be restored to 'discovered'
      const events = getDeviceEvents();
      const reconnectEvent = events[events.length - 1];
      expect(reconnectEvent.type).toBe('discovered');
      expect(reconnectEvent.deviceId).toBe(deviceId);

      // DB should reflect 'discovered' status
      expect(mockDeviceRows.get(deviceId).status).toBe('discovered');
    });
  });

  // =========================================================================
  // Test 6: Already-registered device reconnection (silent recovery)
  // =========================================================================

  describe('Already-registered device reconnection (silent recovery)', () => {
    it('should not emit "discovered" notification for already-registered devices', () => {
      // Pre-seed a registered online device in DB
      const deviceId = 'pre-registered-device';
      mockDeviceRows.set(deviceId, {
        id: deviceId,
        name: 'ESP32-S3 (COM15)',
        model: 'ESP32-S3',
        status: 'offline',
        serial_port: 'COM15',
        firmware_version: 'HW-OS v1.2.0',
        ip_address: '192.168.1.42',
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      // Simulate USB reconnection
      const mockDevice = createMockDetectedDevice();
      capturedOnDeviceFoundCallback!(mockDevice);

      // Should emit 'online' (not 'discovered') since device is already registered
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('online');
      expect(events[0].deviceId).toBe(deviceId);

      // DB should be updated to 'online'
      const device = mockDeviceRows.get(deviceId);
      expect(device.status).toBe('online');
    });

    it('should restore as "discovered" when registered device has no ip_address', () => {
      // Pre-seed a device without ip_address
      const deviceId = 'pre-registered-no-ip';
      mockDeviceRows.set(deviceId, {
        id: deviceId,
        name: 'ESP32-C3 (COM3)',
        model: 'ESP32-C3',
        status: 'offline',
        serial_port: 'COM3',
        firmware_version: null,
        ip_address: null,
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      // Simulate USB reconnection on COM3
      const mockDevice = createMockDetectedDevice({
        path: 'COM3',
        chipModel: 'ESP32-C3',
        hasFirmware: false,
      });
      capturedOnDeviceFoundCallback!(mockDevice);

      // Should emit 'discovered' (not 'online') since no ip_address
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('discovered');
      expect(events[0].deviceId).toBe(deviceId);

      // DB should be updated to 'discovered'
      const device = mockDeviceRows.get(deviceId);
      expect(device.status).toBe('discovered');
    });
  });

  // =========================================================================
  // Test 7: Device removal
  // =========================================================================

  describe('Device removal', () => {
    it('should remove device from DB and emit "removed" event', async () => {
      const registerHandler = capturedProviders['hw.device.register'];
      const removeHandler = capturedProviders['hw.device.remove'];
      expect(removeHandler).toBeDefined();

      // Register a device first
      const registerResult = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });
      const deviceId = registerResult.deviceId;
      expect(mockDeviceRows.size).toBe(1);
      emittedEvents.length = 0;

      // Remove the device
      const removeResult = await removeHandler({ deviceId });
      expect(removeResult.success).toBe(true);

      // DB should be empty
      expect(mockDeviceRows.size).toBe(0);
      expect(mockDeviceRows.has(deviceId)).toBe(false);

      // Should emit 'removed' event
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].type).toBe('removed');
      expect(events[0].deviceId).toBe(deviceId);
    });
  });

  // =========================================================================
  // Test 8: Multiple devices scenario
  // =========================================================================

  describe('Multiple devices scenario', () => {
    it('should handle multiple devices independently without cross-contamination', async () => {
      const registerHandler = capturedProviders['hw.device.register'];

      // Register two devices on different ports
      const result1 = await registerHandler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });
      const result2 = await registerHandler({
        port: 'COM3',
        chipModel: 'ESP32-C3',
      });

      expect(result1.success).toBe(true);
      expect(result2.success).toBe(true);
      expect(result1.deviceId).not.toBe(result2.deviceId);

      // DB should have 2 devices
      expect(mockDeviceRows.size).toBe(2);

      // Simulate USB unplug for COM15 only
      emittedEvents.length = 0;
      capturedOnDeviceLostCallback!('COM15');

      // Only COM15 device should go offline
      const device1 = mockDeviceRows.get(result1.deviceId);
      const device2 = mockDeviceRows.get(result2.deviceId);
      expect(device1.status).toBe('offline');
      expect(device2.status).toBe('discovered'); // unchanged

      // Only one disconnected event should be emitted (for COM15)
      const events = getDeviceEvents();
      expect(events.length).toBe(1);
      expect(events[0].port).toBe('COM15');
    });
  });
});
