/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Serial Conflict Integration Tests
 *
 * Integration tests for serial port mutual exclusion between:
 * - Serial Monitor (hw.serial.open/close via hwSerialBridge)
 * - DeviceDetector (firmware version detection via detectFirmwareVersion)
 * - Provisioning (WiFi credential delivery)
 *
 * These tests verify that the SerialLockManager correctly mediates access
 * to shared serial port resources across different subsystems.
 *
 * Test scenarios:
 * 1. Serial monitor open -> DeviceDetector firmware detection is rejected (isLocked returns true)
 * 2. DeviceDetector is detecting -> Serial monitor open returns lock conflict error
 * 3. Provisioning in progress -> Serial monitor open returns lock conflict error
 * 4. Device unplug -> Serial monitor activeMonitorPorts auto-cleanup, lock auto-release
 * 5. After lock release -> Other owners can acquire the lock normally
 *
 * Requirement coverage: 5.11, 5.12, 5.13
 */

import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

// ---------------------------------------------------------------------------
// Type definitions for captured handlers
// ---------------------------------------------------------------------------

type ProviderHandler = (req: any) => Promise<any>;

// ---------------------------------------------------------------------------
// Mock state -- tracks captured provider handlers and emitted events
// ---------------------------------------------------------------------------

/** Captured IPC provider handler callbacks, keyed by channel name */
const capturedProviders: Record<string, ProviderHandler> = {};

/** Array of emitted serial data events, captured from ipcBridge.hwSerial.data.emit */
const emittedDataEvents: any[] = [];

// ---------------------------------------------------------------------------
// Mock: SerialBridge instance
// ---------------------------------------------------------------------------

/** Mock disposable returned by serialBridge.onData() */
const mockDataDisposable = { dispose: jest.fn() };

/** Captured onData callback so tests can simulate incoming serial data */
let capturedOnDataCallback: ((data: Buffer) => void) | null = null;

/** Captured onDeviceChange callback so tests can simulate USB unplug events */
let capturedOnDeviceChangeCallback: ((event: any) => void) | null = null;

const mockSerialBridge = {
  open: jest.fn<() => Promise<any>>().mockResolvedValue({
    port: 'COM15',
    isOpen: true,
    baudRate: 115200,
  }),
  close: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
  write: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
  read: jest.fn<() => Promise<Buffer>>().mockResolvedValue(Buffer.from('')),
  listPorts: jest.fn<() => Promise<any[]>>().mockResolvedValue([]),
  onData: jest.fn().mockImplementation((_port: string, callback: (data: Buffer) => void) => {
    capturedOnDataCallback = callback;
    return mockDataDisposable;
  }),
  onDeviceChange: jest.fn().mockImplementation((callback: (event: any) => void) => {
    capturedOnDeviceChangeCallback = callback;
    return { dispose: jest.fn() };
  }),
};

// ---------------------------------------------------------------------------
// Shared SerialLockManager (real instance, NOT mocked)
//
// Integration tests use a real SerialLockManager to verify end-to-end
// lock behavior across subsystems.
// ---------------------------------------------------------------------------

import { SerialLockManager } from '../services/serial-lock-manager';

/**
 * A fresh SerialLockManager instance is created per test in beforeEach.
 * This is the single source of truth for lock state in each test.
 */
let realLockManager: SerialLockManager;

// ---------------------------------------------------------------------------
// Mock: ../../common (ipcBridge) -- used by hwSerialBridge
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
      emittedDataEvents.push({ channel: channelName, event });
    },
    on: jest.fn(),
  });

  return {
    ipcBridge: {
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
// Mock: ../../services/serial-lock-manager
//
// Instead of fully mocking, we redirect to a real SerialLockManager instance
// so that both hwSerialBridge and DeviceDetector share the same lock state.
// ---------------------------------------------------------------------------

jest.mock('../services/serial-lock-manager', () => ({
  get serialLockManager() {
    return realLockManager;
  },
}));

// ---------------------------------------------------------------------------
// Mock: ../../services/types (serviceRegistry)
// ---------------------------------------------------------------------------

jest.mock('../services/types', () => ({
  serviceRegistry: {
    get: () => mockSerialBridge,
  },
}));

// ---------------------------------------------------------------------------
// Import SUT -- must come AFTER jest.mock() calls
// ---------------------------------------------------------------------------

import { initHwSerialBridge } from '../process/bridge/hwSerialBridge';
import { DeviceDetector } from '../services/device-detector';

// ---------------------------------------------------------------------------
// Test Suite
// ---------------------------------------------------------------------------

describe('Serial conflict integration tests -- mutual exclusion between subsystems', () => {
  /** DeviceDetector instance for testing firmware detection lock behavior */
  let detector: DeviceDetector;

  beforeEach(async () => {
    // 1. Create fresh lock manager for isolation
    realLockManager = new SerialLockManager();

    // 2. Reset mock states
    emittedDataEvents.length = 0;
    capturedOnDataCallback = null;
    capturedOnDeviceChangeCallback = null;

    mockSerialBridge.open.mockClear();
    mockSerialBridge.close.mockClear();
    mockSerialBridge.write.mockClear();
    mockSerialBridge.read.mockClear();
    mockSerialBridge.listPorts.mockClear();
    mockSerialBridge.onData.mockClear();
    mockSerialBridge.onDeviceChange.mockClear();
    mockDataDisposable.dispose.mockClear();

    // Reset default mock behaviors
    mockSerialBridge.open.mockResolvedValue({
      port: 'COM15',
      isOpen: true,
      baudRate: 115200,
    });
    mockSerialBridge.close.mockResolvedValue(undefined);
    mockSerialBridge.write.mockResolvedValue(undefined);
    mockSerialBridge.read.mockResolvedValue(Buffer.from(''));
    mockSerialBridge.onData.mockImplementation((_port: string, callback: (data: Buffer) => void) => {
      capturedOnDataCallback = callback;
      return mockDataDisposable;
    });
    mockSerialBridge.onDeviceChange.mockImplementation((callback: (event: any) => void) => {
      capturedOnDeviceChangeCallback = callback;
      return { dispose: jest.fn() };
    });

    // 3. Clear captured providers
    Object.keys(capturedProviders).forEach((key) => delete capturedProviders[key]);

    // 4. Initialize hwSerialBridge (registers IPC handlers)
    initHwSerialBridge();

    // 5. Initialize DeviceDetector (shares the same real lock manager via mock)
    detector = new DeviceDetector();
    await detector.initialize();
  });

  afterEach(async () => {
    await detector.shutdown();
  });

  // =========================================================================
  // Scenario 1: Serial monitor is open -> DeviceDetector firmware detection
  // should be rejected because isLocked returns true
  // =========================================================================

  describe('Scenario 1: Serial monitor open blocks DeviceDetector firmware detection', () => {
    it('should reject firmware detection when serial monitor holds the lock', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Step 1: Open serial monitor on COM15
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(openResult.success).toBe(true);

      // Verify the lock is held by serial-monitor
      expect(realLockManager.isLocked('COM15')).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('serial-monitor');

      // Step 2: DeviceDetector tries to identify a device on the same port
      // The identify() method calls detectFirmwareVersion() internally,
      // which checks isLocked() before attempting serial communication.
      const identity = await detector.identify({
        path: 'COM15',
        vendorId: '303A',
        productId: '1001',
        manufacturer: 'Espressif',
        serialNumber: '',
      });

      // Firmware detection should return null (skipped due to lock)
      // and the identity should have chipModel but no firmwareVersion
      expect(identity).not.toBeNull();
      expect(identity!.chipModel).toBe('ESP32-S3');
      expect(identity!.firmwareVersion).toBeUndefined();

      // SerialBridge.open should only have been called once (by the monitor),
      // NOT a second time by the detector
      // Note: The first call is from the serial monitor open; the detector
      // should not have called open at all because isLocked() returned true.
      expect(mockSerialBridge.open).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // Scenario 2: DeviceDetector is detecting firmware -> Serial monitor
  // open should return lock conflict error
  // =========================================================================

  describe('Scenario 2: DeviceDetector detecting blocks serial monitor open', () => {
    it('should reject serial monitor open when DeviceDetector holds the lock', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Step 1: Simulate DeviceDetector acquiring the lock (as it would during
      // firmware detection). We call acquire directly because detectFirmwareVersion
      // is a private method and we need to control timing precisely.
      const acquired = realLockManager.acquire('COM15', 'device-detector', '固件版本检测');
      expect(acquired).toBe(true);

      // Step 2: Serial monitor tries to open the same port
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });

      // Should fail with a lock conflict error mentioning the current holder
      expect(openResult.success).toBe(false);
      expect(openResult.error).toContain('device-detector');

      // SerialBridge.open should NOT have been called
      expect(mockSerialBridge.open).not.toHaveBeenCalled();

      // Lock should still be held by device-detector
      expect(realLockManager.isLocked('COM15')).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('device-detector');
    });
  });

  // =========================================================================
  // Scenario 3: Provisioning in progress -> Serial monitor open should
  // return lock conflict error
  // =========================================================================

  describe('Scenario 3: Provisioning in progress blocks serial monitor open', () => {
    it('should reject serial monitor open when provisioning holds the lock', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Step 1: Simulate provisioning acquiring the lock
      const acquired = realLockManager.acquire('COM15', 'provisioning', 'WiFi 配网');
      expect(acquired).toBe(true);

      // Step 2: Serial monitor tries to open the same port
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });

      // Should fail with a lock conflict error mentioning provisioning
      expect(openResult.success).toBe(false);
      expect(openResult.error).toContain('provisioning');

      // SerialBridge.open should NOT have been called
      expect(mockSerialBridge.open).not.toHaveBeenCalled();

      // Lock should still be held by provisioning
      expect(realLockManager.isLocked('COM15')).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('provisioning');
    });

    it('should also reject DeviceDetector when provisioning holds the lock', async () => {
      // Step 1: Provisioning acquires the lock
      realLockManager.acquire('COM15', 'provisioning', 'WiFi 配网');

      // Step 2: DeviceDetector tries to identify a device
      const identity = await detector.identify({
        path: 'COM15',
        vendorId: '303A',
        productId: '1001',
        manufacturer: 'Espressif',
        serialNumber: '',
      });

      // Firmware version should be null (skipped due to lock)
      expect(identity).not.toBeNull();
      expect(identity!.firmwareVersion).toBeUndefined();

      // Lock should still be held by provisioning
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('provisioning');
    });
  });

  // =========================================================================
  // Scenario 4: Device unplug -> Serial monitor activeMonitorPorts
  // auto-cleanup, lock auto-release
  // =========================================================================

  describe('Scenario 4: Device unplug triggers cascade cleanup', () => {
    it('should auto-cleanup activeMonitorPorts and release lock when device is unplugged', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Step 1: Open serial monitor
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(openResult.success).toBe(true);
      expect(realLockManager.isLocked('COM15')).toBe(true);

      // Step 2: Simulate USB device removal
      expect(capturedOnDeviceChangeCallback).not.toBeNull();
      capturedOnDeviceChangeCallback!({
        type: 'remove',
        port: { path: 'COM15', vendorId: '303A', productId: '1001' },
      });

      // Step 3: Verify cascade cleanup
      // 3a. Lock should be released
      expect(realLockManager.isLocked('COM15')).toBe(false);
      expect(realLockManager.getLockInfo('COM15')).toBeNull();

      // 3b. onData listener should be disposed
      expect(mockDataDisposable.dispose).toHaveBeenCalled();

      // 3c. System disconnect message should be emitted
      const systemMsg = emittedDataEvents.find((e) => e.channel === 'hw.serial.data' && e.event.data.includes('[SYSTEM]'));
      expect(systemMsg).toBeDefined();
      expect(systemMsg!.event.port).toBe('COM15');
    });

    it('should allow re-opening the port after unplug cleanup', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Open, then unplug
      await openHandler({ port: 'COM15', baudRate: 115200 });
      capturedOnDeviceChangeCallback!({
        type: 'remove',
        port: { path: 'COM15', vendorId: '303A', productId: '1001' },
      });

      // Reset mock for re-open attempt
      mockSerialBridge.open.mockResolvedValue({
        port: 'COM15',
        isOpen: true,
        baudRate: 115200,
      });

      // Re-open should succeed (both activeMonitorPorts and lock are cleared)
      const reopenResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(reopenResult.success).toBe(true);
    });

    it('should allow DeviceDetector to detect firmware after unplug cleanup', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Open serial monitor
      await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(realLockManager.isLocked('COM15')).toBe(true);

      // Unplug device
      capturedOnDeviceChangeCallback!({
        type: 'remove',
        port: { path: 'COM15', vendorId: '303A', productId: '1001' },
      });

      // Lock should be released
      expect(realLockManager.isLocked('COM15')).toBe(false);

      // Now DeviceDetector should be able to acquire the lock
      const acquired = realLockManager.acquire('COM15', 'device-detector', '固件版本检测');
      expect(acquired).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('device-detector');
    });
  });

  // =========================================================================
  // Scenario 5: After lock release, other owners should be able to
  // acquire the lock normally
  // =========================================================================

  describe('Scenario 5: Lock handoff between owners after release', () => {
    it('should allow serial monitor to open after DeviceDetector releases lock', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Step 1: DeviceDetector acquires and releases lock
      realLockManager.acquire('COM15', 'device-detector', '固件版本检测');
      realLockManager.release('COM15', 'device-detector');

      // Step 2: Serial monitor should now be able to open
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(openResult.success).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
    });

    it('should allow DeviceDetector to detect after serial monitor closes', async () => {
      const openHandler = capturedProviders['hw.serial.open'];
      const closeHandler = capturedProviders['hw.serial.close'];

      // Step 1: Serial monitor opens and closes
      await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(realLockManager.isLocked('COM15')).toBe(true);

      await closeHandler({ port: 'COM15' });
      expect(realLockManager.isLocked('COM15')).toBe(false);

      // Step 2: DeviceDetector should be able to acquire the lock
      const acquired = realLockManager.acquire('COM15', 'device-detector', '固件版本检测');
      expect(acquired).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('device-detector');
    });

    it('should allow provisioning after serial monitor closes', async () => {
      const openHandler = capturedProviders['hw.serial.open'];
      const closeHandler = capturedProviders['hw.serial.close'];

      // Step 1: Serial monitor opens and closes
      await openHandler({ port: 'COM15', baudRate: 115200 });
      await closeHandler({ port: 'COM15' });

      // Step 2: Provisioning should be able to acquire the lock
      const acquired = realLockManager.acquire('COM15', 'provisioning', 'WiFi 配网');
      expect(acquired).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('provisioning');
    });

    it('should allow serial monitor after provisioning releases', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Step 1: Provisioning acquires and releases lock
      realLockManager.acquire('COM15', 'provisioning', 'WiFi 配网');
      realLockManager.release('COM15', 'provisioning');

      // Step 2: Serial monitor should be able to open
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(openResult.success).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
    });

    it('should support sequential lock handoff: detector -> monitor -> provisioning', async () => {
      const openHandler = capturedProviders['hw.serial.open'];
      const closeHandler = capturedProviders['hw.serial.close'];

      // Round 1: DeviceDetector
      realLockManager.acquire('COM15', 'device-detector', '固件版本检测');
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('device-detector');
      realLockManager.release('COM15', 'device-detector');
      expect(realLockManager.isLocked('COM15')).toBe(false);

      // Round 2: Serial monitor
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(openResult.success).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
      await closeHandler({ port: 'COM15' });
      expect(realLockManager.isLocked('COM15')).toBe(false);

      // Round 3: Provisioning
      const acquired = realLockManager.acquire('COM15', 'provisioning', 'WiFi 配网');
      expect(acquired).toBe(true);
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('provisioning');
      realLockManager.release('COM15', 'provisioning');
      expect(realLockManager.isLocked('COM15')).toBe(false);
    });
  });

  // =========================================================================
  // Additional edge cases for completeness
  // =========================================================================

  describe('Edge cases: concurrent operations on different ports', () => {
    it('should allow serial monitor and DeviceDetector on different ports simultaneously', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Serial monitor opens COM15
      const openResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(openResult.success).toBe(true);

      // DeviceDetector acquires lock on COM3 (different port)
      const acquired = realLockManager.acquire('COM3', 'device-detector', '固件版本检测');
      expect(acquired).toBe(true);

      // Both ports should be independently locked by their respective owners
      expect(realLockManager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
      expect(realLockManager.getLockInfo('COM3')!.owner).toBe('device-detector');
    });

    it('should only clean up the unplugged port, leaving other ports unaffected', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Open monitor on COM15
      await openHandler({ port: 'COM15', baudRate: 115200 });

      // Also lock COM3 for device-detector
      realLockManager.acquire('COM3', 'device-detector', '固件版本检测');

      // Unplug COM15 only
      capturedOnDeviceChangeCallback!({
        type: 'remove',
        port: { path: 'COM15', vendorId: '303A', productId: '1001' },
      });

      // COM15 lock should be released
      expect(realLockManager.isLocked('COM15')).toBe(false);

      // COM3 lock should remain unaffected
      expect(realLockManager.isLocked('COM3')).toBe(true);
      expect(realLockManager.getLockInfo('COM3')!.owner).toBe('device-detector');
    });
  });
});
