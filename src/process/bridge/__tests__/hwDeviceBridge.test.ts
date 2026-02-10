/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - hwDeviceBridge Unit Tests (register / remove)
 *
 * Tests for the device registration and removal IPC handlers in hwDeviceBridge.
 * Since better-sqlite3 native module is compiled for Electron's Node version and
 * cannot run directly in the Jest environment, we mock the database layer.
 *
 * Test strategy:
 * - Mock ipcBridge to capture `.provider()` handler callbacks and `.emit()` calls
 * - Mock getDatabase() to return a mock DB object with `.prepare().get/.run` methods
 * - Mock serviceRegistry so DeviceDetector event subscriptions do not error
 * - Import and call `initHwDeviceBridge()` to register handlers
 * - Invoke the captured provider handlers directly and verify behavior
 *
 * Covered test cases:
 *
 * register:
 * - Register new device: writes to DB, returns deviceId
 * - Update existing device (same serial_port): UPDATE instead of INSERT
 * - Generated name format is correct (e.g. "ESP32-S3 (COM15)")
 * - Emits 'registered' event on success
 *
 * remove:
 * - Remove existing device: deletes from DB, returns success
 * - Remove non-existent device: returns success (idempotent)
 * - Emits 'removed' event on success
 */

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

// ---------------------------------------------------------------------------
// Type definitions for captured handlers
// ---------------------------------------------------------------------------

type ProviderHandler = (req: any) => Promise<any>;

// ---------------------------------------------------------------------------
// Mock state — tracks captured provider handlers and emitted events
// ---------------------------------------------------------------------------

/** Captured IPC provider handler callbacks, keyed by channel name */
const capturedProviders: Record<string, ProviderHandler> = {};

/** Array of emitted device events, captured from ipcBridge.hwDevice.event.emit */
const emittedEvents: any[] = [];

/** Mock database state — simulates the `devices` table rows */
let mockDeviceRows: Map<string, any>;

/** Result of the most recent `DELETE` statement (tracks `changes` count) */
let lastDeleteChanges: number;

// ---------------------------------------------------------------------------
// Mock: ../../common (ipcBridge)
// ---------------------------------------------------------------------------

jest.mock('../../common', () => {
  /**
   * Creates a mock IPC provider channel.
   * When `.provider(handler)` is called, the handler is stored in `capturedProviders`.
   */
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
    },
  };
});

// ---------------------------------------------------------------------------
// Mock: ../database (getDatabase)
// ---------------------------------------------------------------------------

/**
 * Creates a mock prepared statement that delegates to mockDeviceRows.
 * Supports `.get()` for SELECT queries and `.run()` for INSERT/UPDATE/DELETE.
 */
function createMockPrepare() {
  return (sql: string) => {
    const sqlLower = sql.toLowerCase().trim();

    return {
      /**
       * Simulates `SELECT id FROM devices WHERE serial_port = ?`
       * or `SELECT id, status, ip_address FROM devices WHERE serial_port = ?`
       */
      get: (...args: any[]) => {
        // Return the row matching the serial_port (first bind parameter)
        const portArg = args[0];
        for (const [, row] of mockDeviceRows) {
          if (row.serial_port === portArg) {
            return row;
          }
        }
        return undefined;
      },

      /**
       * Simulates INSERT, UPDATE, DELETE statements.
       * Inspects the SQL to decide what to do.
       */
      run: (...args: any[]) => {
        if (sqlLower.includes('insert into devices')) {
          // INSERT INTO devices (id, name, model, status, serial_port, firmware_version, connection_type, created_at, updated_at)
          // VALUES (?, ?, ?, 'discovered', ?, ?, 'usb_serial', ?, ?)
          const [id, name, model, serialPort, firmwareVersion, createdAt, updatedAt] = args;
          mockDeviceRows.set(id, {
            id,
            name,
            model,
            status: 'discovered',
            serial_port: serialPort,
            firmware_version: firmwareVersion,
            connection_type: 'usb_serial',
            created_at: createdAt,
            updated_at: updatedAt,
          });
          return { changes: 1 };
        }

        if (sqlLower.includes('update devices') && sqlLower.includes('where serial_port')) {
          // UPDATE devices SET name=?, model=?, firmware_version=?, status='discovered', updated_at=? WHERE serial_port=?
          const serialPort = args[args.length - 1];
          for (const [id, row] of mockDeviceRows) {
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

        if (sqlLower.includes('delete from devices')) {
          // DELETE FROM devices WHERE id = ?
          const idToDelete = args[0];
          const existed = mockDeviceRows.has(idToDelete);
          mockDeviceRows.delete(idToDelete);
          const changes = existed ? 1 : 0;
          lastDeleteChanges = changes;
          return { changes };
        }

        // For other UPDATE/INSERT statements (e.g., status updates in event forwarding)
        return { changes: 0 };
      },

      /**
       * Simulates SELECT * FROM devices ORDER BY ...
       */
      all: () => {
        return Array.from(mockDeviceRows.values());
      },
    };
  };
}

jest.mock('../database', () => ({
  getDatabase: () => ({
    db: {
      prepare: createMockPrepare(),
    },
  }),
}));

// ---------------------------------------------------------------------------
// Mock: ../../services/types (serviceRegistry)
// ---------------------------------------------------------------------------

jest.mock('../../services/types', () => ({
  serviceRegistry: {
    get: () => {
      // Return a mock DeviceDetector that does nothing
      return {
        scanNow: jest.fn<() => Promise<any[]>>().mockResolvedValue([]),
        onDeviceFound: jest.fn().mockReturnValue({ dispose: jest.fn() }),
        onDeviceLost: jest.fn().mockReturnValue({ dispose: jest.fn() }),
      };
    },
  },
}));

// ---------------------------------------------------------------------------
// Import SUT (System Under Test) — must come AFTER jest.mock() calls
// ---------------------------------------------------------------------------

import { initHwDeviceBridge } from '../hwDeviceBridge';

// ---------------------------------------------------------------------------
// Test Suite
// ---------------------------------------------------------------------------

describe('hwDeviceBridge — register / remove handlers', () => {
  /**
   * Before each test:
   * 1. Reset mock device rows (empty DB)
   * 2. Clear captured events
   * 3. Re-initialize the bridge to register fresh handlers
   */
  beforeEach(() => {
    mockDeviceRows = new Map();
    emittedEvents.length = 0;
    lastDeleteChanges = 0;

    // Clear previously captured providers so we get fresh registrations
    Object.keys(capturedProviders).forEach((key) => delete capturedProviders[key]);

    // Initialize the bridge — this calls `.provider()` on each channel,
    // which stores the handler callbacks in `capturedProviders`
    initHwDeviceBridge();
  });

  // =========================================================================
  // register handler tests
  // =========================================================================

  describe('hw.device.register', () => {
    it('should register a new device and return deviceId', async () => {
      const handler = capturedProviders['hw.device.register'];
      expect(handler).toBeDefined();

      const result = await handler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });

      // Should succeed
      expect(result.success).toBe(true);
      expect(result.deviceId).toBeDefined();
      expect(typeof result.deviceId).toBe('string');
      // UUID format: 8-4-4-4-12 hex characters
      expect(result.deviceId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

      // Device should be in the mock DB
      expect(mockDeviceRows.size).toBe(1);
      const insertedDevice = mockDeviceRows.get(result.deviceId);
      expect(insertedDevice).toBeDefined();
      expect(insertedDevice.serial_port).toBe('COM15');
      expect(insertedDevice.model).toBe('ESP32-S3');
      expect(insertedDevice.status).toBe('discovered');
      expect(insertedDevice.firmware_version).toBe('HW-OS v1.2.0');
    });

    it('should update existing device when same serial_port already exists in DB', async () => {
      const handler = capturedProviders['hw.device.register'];

      // Pre-seed an existing device with the same serial_port
      const existingId = 'existing-device-id-001';
      mockDeviceRows.set(existingId, {
        id: existingId,
        name: 'ESP32-S3 (COM15)',
        model: 'ESP32-S3',
        status: 'online',
        serial_port: 'COM15',
        firmware_version: 'HW-OS v1.0.0',
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      const result = await handler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v2.0.0',
      });

      // Should succeed and return the EXISTING device ID (not a new UUID)
      expect(result.success).toBe(true);
      expect(result.deviceId).toBe(existingId);

      // DB should still have exactly 1 row (UPDATE, not INSERT)
      expect(mockDeviceRows.size).toBe(1);

      // The existing row should have been updated
      const updatedDevice = mockDeviceRows.get(existingId);
      expect(updatedDevice).toBeDefined();
      expect(updatedDevice.model).toBe('ESP32-S3');
      expect(updatedDevice.status).toBe('discovered');
      expect(updatedDevice.updated_at).toBeGreaterThan(1000000);
    });

    it('should generate name in the format "{chipModel} ({port})"', async () => {
      const handler = capturedProviders['hw.device.register'];

      const result = await handler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });

      expect(result.success).toBe(true);

      const device = mockDeviceRows.get(result.deviceId);
      expect(device).toBeDefined();
      expect(device.name).toBe('ESP32-S3 (COM15)');
    });

    it('should generate name correctly for macOS-style port paths', async () => {
      const handler = capturedProviders['hw.device.register'];

      const result = await handler({
        port: '/dev/ttyUSB0',
        chipModel: 'ESP32-C3',
      });

      expect(result.success).toBe(true);

      const device = mockDeviceRows.get(result.deviceId);
      expect(device).toBeDefined();
      expect(device.name).toBe('ESP32-C3 (/dev/ttyUSB0)');
    });

    it('should emit a "registered" event after successful registration', async () => {
      const handler = capturedProviders['hw.device.register'];

      const result = await handler({
        port: 'COM15',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.2.0',
      });

      expect(result.success).toBe(true);

      // Should have emitted exactly one event on the hw.device.event channel
      const deviceEvents = emittedEvents.filter((e) => e.channel === 'hw.device.event');
      expect(deviceEvents.length).toBe(1);

      const emitted = deviceEvents[0].event;
      expect(emitted.type).toBe('registered');
      expect(emitted.deviceId).toBe(result.deviceId);
      expect(emitted.port).toBe('COM15');
      expect(emitted.data.chipModel).toBe('ESP32-S3');
      expect(emitted.data.firmwareVersion).toBe('HW-OS v1.2.0');
      expect(typeof emitted.timestamp).toBe('number');
    });

    it('should emit "registered" event with existing deviceId when updating an existing device', async () => {
      const handler = capturedProviders['hw.device.register'];

      // Pre-seed an existing device
      const existingId = 'existing-device-id-002';
      mockDeviceRows.set(existingId, {
        id: existingId,
        name: 'ESP32-S3 (COM3)',
        model: 'ESP32-S3',
        status: 'offline',
        serial_port: 'COM3',
        firmware_version: 'HW-OS v1.0.0',
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      const result = await handler({
        port: 'COM3',
        chipModel: 'ESP32-S3',
        firmwareVersion: 'HW-OS v1.5.0',
      });

      expect(result.success).toBe(true);

      const deviceEvents = emittedEvents.filter((e) => e.channel === 'hw.device.event');
      expect(deviceEvents.length).toBe(1);
      expect(deviceEvents[0].event.type).toBe('registered');
      expect(deviceEvents[0].event.deviceId).toBe(existingId);
    });

    it('should handle firmware_version being undefined (no HW-OS)', async () => {
      const handler = capturedProviders['hw.device.register'];

      const result = await handler({
        port: 'COM8',
        chipModel: 'ESP32-C3',
        // firmwareVersion is omitted
      });

      expect(result.success).toBe(true);

      const device = mockDeviceRows.get(result.deviceId);
      expect(device).toBeDefined();
      expect(device.firmware_version).toBeNull();
    });
  });

  // =========================================================================
  // remove handler tests
  // =========================================================================

  describe('hw.device.remove', () => {
    it('should remove an existing device and return success', async () => {
      const handler = capturedProviders['hw.device.remove'];
      expect(handler).toBeDefined();

      // Pre-seed a device to remove
      const deviceId = 'device-to-remove-001';
      mockDeviceRows.set(deviceId, {
        id: deviceId,
        name: 'ESP32-S3 (COM15)',
        model: 'ESP32-S3',
        status: 'online',
        serial_port: 'COM15',
        firmware_version: 'HW-OS v1.2.0',
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      const result = await handler({ deviceId });

      expect(result.success).toBe(true);
      expect(result.error).toBeUndefined();

      // Device should have been removed from mock DB
      expect(mockDeviceRows.has(deviceId)).toBe(false);
      expect(mockDeviceRows.size).toBe(0);
    });

    it('should return success when removing a non-existent device (idempotent)', async () => {
      const handler = capturedProviders['hw.device.remove'];

      const result = await handler({ deviceId: 'non-existent-device-id' });

      // Should still succeed (idempotent behavior per design)
      expect(result.success).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it('should emit a "removed" event after successful removal', async () => {
      const handler = capturedProviders['hw.device.remove'];

      // Pre-seed a device to remove
      const deviceId = 'device-to-remove-002';
      mockDeviceRows.set(deviceId, {
        id: deviceId,
        name: 'ESP32-C3 (COM3)',
        model: 'ESP32-C3',
        status: 'discovered',
        serial_port: 'COM3',
        firmware_version: null,
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      const result = await handler({ deviceId });
      expect(result.success).toBe(true);

      // Should have emitted a 'removed' event
      const deviceEvents = emittedEvents.filter((e) => e.channel === 'hw.device.event');
      expect(deviceEvents.length).toBe(1);

      const emitted = deviceEvents[0].event;
      expect(emitted.type).toBe('removed');
      expect(emitted.deviceId).toBe(deviceId);
      expect(emitted.data).toEqual({});
      expect(typeof emitted.timestamp).toBe('number');
    });

    it('should emit "removed" event even when device did not exist (idempotent notification)', async () => {
      const handler = capturedProviders['hw.device.remove'];

      const result = await handler({ deviceId: 'ghost-device-id' });

      expect(result.success).toBe(true);

      // Event should still be emitted for consistency
      const deviceEvents = emittedEvents.filter((e) => e.channel === 'hw.device.event');
      expect(deviceEvents.length).toBe(1);
      expect(deviceEvents[0].event.type).toBe('removed');
      expect(deviceEvents[0].event.deviceId).toBe('ghost-device-id');
    });

    it('should not affect other devices when removing a specific one', async () => {
      const handler = capturedProviders['hw.device.remove'];

      // Pre-seed two devices
      const deviceId1 = 'device-keep';
      const deviceId2 = 'device-delete';
      mockDeviceRows.set(deviceId1, {
        id: deviceId1,
        name: 'ESP32-S3 (COM15)',
        model: 'ESP32-S3',
        status: 'online',
        serial_port: 'COM15',
        firmware_version: 'HW-OS v1.2.0',
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });
      mockDeviceRows.set(deviceId2, {
        id: deviceId2,
        name: 'ESP32-C3 (COM3)',
        model: 'ESP32-C3',
        status: 'discovered',
        serial_port: 'COM3',
        firmware_version: null,
        connection_type: 'usb_serial',
        created_at: 1000000,
        updated_at: 1000000,
      });

      const result = await handler({ deviceId: deviceId2 });
      expect(result.success).toBe(true);

      // Only device2 should be removed
      expect(mockDeviceRows.has(deviceId1)).toBe(true);
      expect(mockDeviceRows.has(deviceId2)).toBe(false);
      expect(mockDeviceRows.size).toBe(1);
    });
  });
});
