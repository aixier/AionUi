/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - hwSerialBridge Unit Tests
 *
 * Tests for the serial monitor IPC handlers in hwSerialBridge.
 *
 * Test strategy:
 * - Mock ipcBridge to capture `.provider()` handler callbacks and `.emit()` calls
 * - Mock serialLockManager to control lock behavior per test case
 * - Mock serviceRegistry to return a mock SerialBridge with controllable behavior
 * - Import and call `initHwSerialBridge()` to register handlers
 * - Invoke the captured provider handlers directly and verify behavior
 *
 * Covered test cases:
 *
 * hw.serial.open:
 * - Open success: acquires lock, calls SerialBridge.open, registers onData listener
 * - Lock conflict: port locked by another owner returns { success: false }
 * - Port already monitored: duplicate open on same port returns { success: false }
 * - Open failure: SerialBridge.open throws, lock is released
 *
 * hw.serial.data:
 * - Data forwarding: onData callback pushes data via hw.serial.data emitter
 *
 * hw.serial.close:
 * - Close cleanup: disposes listener, calls SerialBridge.close, releases lock, removes from activeMonitorPorts
 *
 * hw.serial.write:
 * - Write success: delegates to SerialBridge.write
 * - Write on unconnected port: returns { success: false }
 *
 * Device disconnect:
 * - USB removal auto-cleanup: releases lock, disposes listener, emits system message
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
  open: jest.fn<(port: string, opts: any) => Promise<any>>().mockResolvedValue({
    port: 'COM15',
    isOpen: true,
    baudRate: 115200,
  }),
  close: jest.fn<(port: string) => Promise<void>>().mockResolvedValue(undefined),
  write: jest.fn<(port: string, data: string) => Promise<void>>().mockResolvedValue(undefined),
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
// Mock: SerialLockManager
// ---------------------------------------------------------------------------

const mockSerialLockManager = {
  isLocked: jest.fn().mockReturnValue(false),
  getLockInfo: jest.fn().mockReturnValue(null),
  acquire: jest.fn().mockReturnValue(true),
  release: jest.fn(),
  releaseAll: jest.fn(),
};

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
// Mock: ../../services/serial-bridge (partial — provide SerialErrorCode value)
// ---------------------------------------------------------------------------

jest.mock('../../services/serial-bridge', () => ({
  SerialErrorCode: {
    SERIAL_PORT_NOT_FOUND: 'SERIAL_PORT_NOT_FOUND',
    SERIAL_PORT_BUSY: 'SERIAL_PORT_BUSY',
    SERIAL_WRITE_FAILED: 'SERIAL_WRITE_FAILED',
    SERIAL_READ_TIMEOUT: 'SERIAL_READ_TIMEOUT',
    SERIAL_DEVICE_DISCONNECTED: 'SERIAL_DEVICE_DISCONNECTED',
  },
}));

// ---------------------------------------------------------------------------
// Mock: ../../services/serial-lock-manager
// ---------------------------------------------------------------------------

jest.mock('../../services/serial-lock-manager', () => ({
  serialLockManager: mockSerialLockManager,
}));

// ---------------------------------------------------------------------------
// Mock: ../../services/types (serviceRegistry)
// ---------------------------------------------------------------------------

jest.mock('../../services/types', () => ({
  serviceRegistry: {
    get: () => mockSerialBridge,
  },
}));

// ---------------------------------------------------------------------------
// Import SUT (System Under Test) — must come AFTER jest.mock() calls
// ---------------------------------------------------------------------------

import { initHwSerialBridge, mapSerialError } from '../hwSerialBridge';

// ---------------------------------------------------------------------------
// Test Suite
// ---------------------------------------------------------------------------

describe('hwSerialBridge — serial monitor IPC handlers', () => {
  /**
   * Before each test:
   * 1. Reset all mock states
   * 2. Clear captured events and providers
   * 3. Re-initialize the bridge to register fresh handlers
   */
  beforeEach(() => {
    emittedDataEvents.length = 0;
    capturedOnDataCallback = null;
    capturedOnDeviceChangeCallback = null;

    // Reset mock functions
    mockSerialBridge.open.mockClear();
    mockSerialBridge.close.mockClear();
    mockSerialBridge.write.mockClear();
    mockSerialBridge.onData.mockClear();
    mockSerialBridge.onDeviceChange.mockClear();
    mockDataDisposable.dispose.mockClear();

    mockSerialLockManager.isLocked.mockReset();
    mockSerialLockManager.isLocked.mockReturnValue(false);
    mockSerialLockManager.getLockInfo.mockReset();
    mockSerialLockManager.getLockInfo.mockReturnValue(null);
    mockSerialLockManager.acquire.mockReset();
    mockSerialLockManager.acquire.mockReturnValue(true);
    mockSerialLockManager.release.mockClear();

    // Reset open mock to succeed by default
    mockSerialBridge.open.mockResolvedValue({
      port: 'COM15',
      isOpen: true,
      baudRate: 115200,
    });
    mockSerialBridge.close.mockResolvedValue(undefined);
    mockSerialBridge.write.mockResolvedValue(undefined);
    mockSerialBridge.onData.mockImplementation((_port: string, callback: (data: Buffer) => void) => {
      capturedOnDataCallback = callback;
      return mockDataDisposable;
    });
    mockSerialBridge.onDeviceChange.mockImplementation((callback: (event: any) => void) => {
      capturedOnDeviceChangeCallback = callback;
      return { dispose: jest.fn() };
    });

    // Clear previously captured providers so we get fresh registrations
    Object.keys(capturedProviders).forEach((key) => delete capturedProviders[key]);

    // Initialize the bridge — this calls `.provider()` on each channel,
    // which stores the handler callbacks in `capturedProviders`
    initHwSerialBridge();
  });

  // =========================================================================
  // hw.serial.open handler tests
  // =========================================================================

  describe('hw.serial.open', () => {
    it('should open serial port successfully: acquire lock, call SerialBridge.open, register onData listener', async () => {
      const handler = capturedProviders['hw.serial.open'];
      expect(handler).toBeDefined();

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      // Should succeed
      expect(result.success).toBe(true);
      expect(result.error).toBeUndefined();

      // Should have checked lock and acquired it
      expect(mockSerialLockManager.isLocked).toHaveBeenCalledWith('COM15');
      expect(mockSerialLockManager.acquire).toHaveBeenCalledWith('COM15', 'serial-monitor', '串口监视器连接');

      // Should have called SerialBridge.open with correct params
      expect(mockSerialBridge.open).toHaveBeenCalledWith('COM15', { baudRate: 115200 });

      // Should have registered onData listener
      expect(mockSerialBridge.onData).toHaveBeenCalledWith('COM15', expect.any(Function));
    });

    it('should return structured error when port is locked by another owner (lock conflict)', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate port locked by device-detector
      mockSerialLockManager.isLocked.mockReturnValue(true);
      mockSerialLockManager.getLockInfo.mockReturnValue({
        owner: 'device-detector',
        acquiredAt: Date.now(),
        purpose: '固件检测',
      });

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      // Should fail with structured lock conflict message
      expect(result.success).toBe(false);
      expect(result.error).toBe('串口被 device-detector 占用，请稍后重试');

      // Should NOT have tried to acquire or open
      expect(mockSerialLockManager.acquire).not.toHaveBeenCalled();
      expect(mockSerialBridge.open).not.toHaveBeenCalled();
    });

    it('should return structured error when port is locked by provisioning', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate port locked by provisioning
      mockSerialLockManager.isLocked.mockReturnValue(true);
      mockSerialLockManager.getLockInfo.mockReturnValue({
        owner: 'provisioning',
        acquiredAt: Date.now(),
        purpose: '配网操作',
      });

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('串口被 provisioning 占用，请稍后重试');
    });

    it('should return error when port already has an active monitor connection', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // First open should succeed
      const result1 = await handler({ port: 'COM15', baudRate: 115200 });
      expect(result1.success).toBe(true);

      // Reset lock mock for second attempt — isLocked should still return false
      // because the lock check happens after the activeMonitorPorts check
      mockSerialLockManager.isLocked.mockReturnValue(false);

      // Second open on same port should fail (already in activeMonitorPorts)
      const result2 = await handler({ port: 'COM15', baudRate: 115200 });
      expect(result2.success).toBe(false);
      expect(result2.error).toContain('COM15');
      expect(result2.error).toContain('已打开');
    });

    it('should return "设备未找到" when SerialBridge.open throws port not found error', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate SERIAL_PORT_NOT_FOUND error from SerialBridge
      const error = new Error('Port COM15 not found');
      (error as any).code = 'SERIAL_PORT_NOT_FOUND';
      mockSerialBridge.open.mockRejectedValue(error);

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('设备未找到，请检查 USB 连接');

      // Lock should have been acquired then released on failure
      expect(mockSerialLockManager.acquire).toHaveBeenCalledWith('COM15', 'serial-monitor', '串口监视器连接');
      expect(mockSerialLockManager.release).toHaveBeenCalledWith('COM15', 'serial-monitor');
    });

    it('should return "被其他程序占用" when SerialBridge.open throws port busy error', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate SERIAL_PORT_BUSY error from SerialBridge
      const error = new Error('Port COM15 is busy: Access denied');
      (error as any).code = 'SERIAL_PORT_BUSY';
      mockSerialBridge.open.mockRejectedValue(error);

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('COM15 被其他程序占用');

      expect(mockSerialLockManager.release).toHaveBeenCalledWith('COM15', 'serial-monitor');
    });

    it('should return "被其他程序占用" when error message contains "Access denied"', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate a generic Error with "Access denied" in the message (EACCES on Windows)
      mockSerialBridge.open.mockRejectedValue(new Error('Access denied on COM15'));

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('COM15 被其他程序占用');
    });

    it('should return "设备无响应" when error indicates read timeout with millisecond value', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate timeout error with ms value in message
      const error = new Error('Read timeout on port COM15 after 15000ms');
      (error as any).code = 'SERIAL_READ_TIMEOUT';
      mockSerialBridge.open.mockRejectedValue(error);

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('设备无响应（超时 15 秒）');
    });

    it('should return default "设备无响应（超时 5 秒）" when timeout error has no ms value', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate timeout error without ms value
      const error = new Error('Connection timeout');
      (error as any).code = 'SERIAL_READ_TIMEOUT';
      mockSerialBridge.open.mockRejectedValue(error);

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('设备无响应（超时 5 秒）');
    });

    it('should return "设备未找到" when error message contains "No such file" (ENOENT)', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate ENOENT error from OS
      mockSerialBridge.open.mockRejectedValue(new Error('No such file or directory: /dev/ttyUSB0'));

      const result = await handler({ port: '/dev/ttyUSB0', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('设备未找到，请检查 USB 连接');
    });

    it('should return generic message for unrecognized errors', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Simulate an unknown error
      mockSerialBridge.open.mockRejectedValue(new Error('Unknown hardware failure'));

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      expect(result.success).toBe(false);
      expect(result.error).toBe('打开串口失败: Unknown hardware failure');
    });

    it('should return error when lock acquire fails', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // isLocked returns false but acquire fails (race condition edge case)
      mockSerialLockManager.acquire.mockReturnValue(false);

      const result = await handler({ port: 'COM15', baudRate: 115200 });

      // Should fail
      expect(result.success).toBe(false);
      expect(result.error).toContain('无法获取');

      // Should NOT have called SerialBridge.open
      expect(mockSerialBridge.open).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // hw.serial.data forwarding tests
  // =========================================================================

  describe('hw.serial.data (data forwarding)', () => {
    it('should forward onData events through hw.serial.data emitter', async () => {
      const handler = capturedProviders['hw.serial.open'];

      // Open port first
      await handler({ port: 'COM15', baudRate: 115200 });

      // Simulate incoming serial data via the captured onData callback
      expect(capturedOnDataCallback).not.toBeNull();
      capturedOnDataCallback!(Buffer.from('Hello ESP32'));

      // Should have emitted data event through IPC
      const dataEvents = emittedDataEvents.filter((e) => e.channel === 'hw.serial.data');
      expect(dataEvents.length).toBe(1);

      const emitted = dataEvents[0].event;
      expect(emitted.port).toBe('COM15');
      expect(emitted.data).toBe('Hello ESP32');
      expect(typeof emitted.timestamp).toBe('number');
    });

    it('should forward multiple data chunks as separate events', async () => {
      const handler = capturedProviders['hw.serial.open'];
      await handler({ port: 'COM15', baudRate: 115200 });

      // Simulate multiple data chunks
      capturedOnDataCallback!(Buffer.from('chunk1'));
      capturedOnDataCallback!(Buffer.from('chunk2'));
      capturedOnDataCallback!(Buffer.from('chunk3'));

      const dataEvents = emittedDataEvents.filter((e) => e.channel === 'hw.serial.data');
      expect(dataEvents.length).toBe(3);
      expect(dataEvents[0].event.data).toBe('chunk1');
      expect(dataEvents[1].event.data).toBe('chunk2');
      expect(dataEvents[2].event.data).toBe('chunk3');
    });
  });

  // =========================================================================
  // hw.serial.close handler tests
  // =========================================================================

  describe('hw.serial.close', () => {
    it('should close: dispose listener, call SerialBridge.close, release lock, remove from activeMonitorPorts', async () => {
      const openHandler = capturedProviders['hw.serial.open'];
      const closeHandler = capturedProviders['hw.serial.close'];
      expect(closeHandler).toBeDefined();

      // Open port first
      await openHandler({ port: 'COM15', baudRate: 115200 });

      // Close port
      const result = await closeHandler({ port: 'COM15' });
      expect(result.success).toBe(true);

      // Should have disposed the onData listener
      expect(mockDataDisposable.dispose).toHaveBeenCalled();

      // Should have called SerialBridge.close
      expect(mockSerialBridge.close).toHaveBeenCalledWith('COM15');

      // Should have released the lock
      expect(mockSerialLockManager.release).toHaveBeenCalledWith('COM15', 'serial-monitor');

      // Port should no longer be in activeMonitorPorts — verify by trying to open again
      // Reset mocks for the re-open attempt
      mockSerialLockManager.isLocked.mockReturnValue(false);
      mockSerialLockManager.acquire.mockReturnValue(true);
      mockSerialBridge.open.mockResolvedValue({ port: 'COM15', isOpen: true, baudRate: 115200 });

      const reopenResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(reopenResult.success).toBe(true);
    });

    it('should release lock even when SerialBridge.close throws', async () => {
      const openHandler = capturedProviders['hw.serial.open'];
      const closeHandler = capturedProviders['hw.serial.close'];

      // Open port first
      await openHandler({ port: 'COM15', baudRate: 115200 });

      // Make SerialBridge.close throw (simulating already disconnected device)
      mockSerialBridge.close.mockRejectedValue(new Error('Port already closed'));

      const result = await closeHandler({ port: 'COM15' });

      // Should still succeed (graceful close)
      expect(result.success).toBe(true);

      // Lock should still be released
      expect(mockSerialLockManager.release).toHaveBeenCalledWith('COM15', 'serial-monitor');
    });

    it('should handle closing a port that has no active monitor', async () => {
      const closeHandler = capturedProviders['hw.serial.close'];

      // Close a port that was never opened — should still succeed without error
      const result = await closeHandler({ port: 'COM99' });
      expect(result.success).toBe(true);

      // Release should still be called (idempotent behavior)
      expect(mockSerialLockManager.release).toHaveBeenCalledWith('COM99', 'serial-monitor');
    });
  });

  // =========================================================================
  // hw.serial.write handler tests
  // =========================================================================

  describe('hw.serial.write', () => {
    it('should write data to an open port', async () => {
      const openHandler = capturedProviders['hw.serial.open'];
      const writeHandler = capturedProviders['hw.serial.write'];
      expect(writeHandler).toBeDefined();

      // Open port first
      await openHandler({ port: 'COM15', baudRate: 115200 });

      const result = await writeHandler({ port: 'COM15', data: 'AT+VERSION\r\n' });
      expect(result.success).toBe(true);
      expect(mockSerialBridge.write).toHaveBeenCalledWith('COM15', 'AT+VERSION\r\n');
    });

    it('should return error when writing to a port with no active monitor', async () => {
      const writeHandler = capturedProviders['hw.serial.write'];

      const result = await writeHandler({ port: 'COM99', data: 'test' });
      expect(result.success).toBe(false);
      expect(result.error).toContain('COM99');
    });

    it('should return error when SerialBridge.write throws', async () => {
      const openHandler = capturedProviders['hw.serial.open'];
      const writeHandler = capturedProviders['hw.serial.write'];

      // Open port first
      await openHandler({ port: 'COM15', baudRate: 115200 });

      // Make write fail
      mockSerialBridge.write.mockRejectedValue(new Error('Write timeout'));

      const result = await writeHandler({ port: 'COM15', data: 'test' });
      expect(result.success).toBe(false);
      expect(result.error).toContain('Write timeout');
    });
  });

  // =========================================================================
  // Device disconnect auto-cleanup tests
  // =========================================================================

  describe('device disconnect auto-cleanup', () => {
    it('should auto-cleanup when USB device is removed: emit system message, dispose listener, release lock', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Open port first
      await openHandler({ port: 'COM15', baudRate: 115200 });

      // Simulate USB device removal
      expect(capturedOnDeviceChangeCallback).not.toBeNull();
      capturedOnDeviceChangeCallback!({
        type: 'remove',
        port: { path: 'COM15', vendorId: '303A', productId: '1001' },
      });

      // Should have emitted a system disconnect message
      const dataEvents = emittedDataEvents.filter((e) => e.channel === 'hw.serial.data' && e.event.port === 'COM15');
      // First event is from any data forwarding; the system message is emitted on disconnect
      const disconnectMsg = dataEvents.find((e) => e.event.data.includes('[SYSTEM]'));
      expect(disconnectMsg).toBeDefined();
      expect(disconnectMsg!.event.data).toContain('断开');

      // Should have disposed the onData listener
      expect(mockDataDisposable.dispose).toHaveBeenCalled();

      // Should have released the lock
      expect(mockSerialLockManager.release).toHaveBeenCalledWith('COM15', 'serial-monitor');

      // Port should be removed from activeMonitorPorts — re-opening should succeed
      mockSerialLockManager.isLocked.mockReturnValue(false);
      mockSerialLockManager.acquire.mockReturnValue(true);
      mockSerialBridge.open.mockResolvedValue({ port: 'COM15', isOpen: true, baudRate: 115200 });

      const reopenResult = await openHandler({ port: 'COM15', baudRate: 115200 });
      expect(reopenResult.success).toBe(true);
    });

    it('should ignore device removal events for ports without active monitors', async () => {
      // Trigger a remove event for a port that has no active monitor
      expect(capturedOnDeviceChangeCallback).not.toBeNull();
      capturedOnDeviceChangeCallback!({
        type: 'remove',
        port: { path: 'COM99', vendorId: '303A', productId: '1001' },
      });

      // Should NOT have emitted any data events
      expect(emittedDataEvents.length).toBe(0);

      // Should NOT have called release
      expect(mockSerialLockManager.release).not.toHaveBeenCalled();
    });

    it('should ignore non-remove device change events', async () => {
      const openHandler = capturedProviders['hw.serial.open'];

      // Open port first
      await openHandler({ port: 'COM15', baudRate: 115200 });

      // Clear events from open
      emittedDataEvents.length = 0;
      mockDataDisposable.dispose.mockClear();
      mockSerialLockManager.release.mockClear();

      // Simulate a device 'add' event (not 'remove')
      capturedOnDeviceChangeCallback!({
        type: 'add',
        port: { path: 'COM15', vendorId: '303A', productId: '1001' },
      });

      // Should NOT have cleaned up anything
      expect(mockDataDisposable.dispose).not.toHaveBeenCalled();
      expect(mockSerialLockManager.release).not.toHaveBeenCalled();
      expect(emittedDataEvents.length).toBe(0);
    });
  });
});

// ===========================================================================
// mapSerialError unit tests (standalone, no IPC initialization needed)
// ===========================================================================

describe('mapSerialError — structured error message mapping', () => {
  it('should map SERIAL_PORT_BUSY code to "[port] 被其他程序占用"', () => {
    const error = new Error('Port COM15 is busy');
    (error as any).code = 'SERIAL_PORT_BUSY';
    expect(mapSerialError(error, 'COM15')).toBe('COM15 被其他程序占用');
  });

  it('should map EACCES code to "[port] 被其他程序占用"', () => {
    const error = new Error('EACCES: permission denied, open COM15');
    (error as any).code = 'EACCES';
    expect(mapSerialError(error, 'COM15')).toBe('COM15 被其他程序占用');
  });

  it('should map "Access denied" message to "[port] 被其他程序占用"', () => {
    const error = new Error('Access denied on COM3');
    expect(mapSerialError(error, 'COM3')).toBe('COM3 被其他程序占用');
  });

  it('should map "busy" in message to "[port] 被其他程序占用"', () => {
    const error = new Error('Resource busy');
    expect(mapSerialError(error, '/dev/ttyUSB0')).toBe('/dev/ttyUSB0 被其他程序占用');
  });

  it('should map SERIAL_PORT_NOT_FOUND code to "设备未找到，请检查 USB 连接"', () => {
    const error = new Error('Port COM15 not found');
    (error as any).code = 'SERIAL_PORT_NOT_FOUND';
    expect(mapSerialError(error, 'COM15')).toBe('设备未找到，请检查 USB 连接');
  });

  it('should map ENOENT code to "设备未找到，请检查 USB 连接"', () => {
    const error = new Error('ENOENT: no such file or directory');
    (error as any).code = 'ENOENT';
    expect(mapSerialError(error, '/dev/ttyUSB0')).toBe('设备未找到，请检查 USB 连接');
  });

  it('should map "not found" in message to "设备未找到，请检查 USB 连接"', () => {
    const error = new Error('Port not found');
    expect(mapSerialError(error, 'COM15')).toBe('设备未找到，请检查 USB 连接');
  });

  it('should map "No such file" in message to "设备未找到，请检查 USB 连接"', () => {
    const error = new Error('No such file or directory: /dev/ttyACM0');
    expect(mapSerialError(error, '/dev/ttyACM0')).toBe('设备未找到，请检查 USB 连接');
  });

  it('should map SERIAL_READ_TIMEOUT code with 15000ms to "设备无响应（超时 15 秒）"', () => {
    const error = new Error('Read timeout on port COM15 after 15000ms');
    (error as any).code = 'SERIAL_READ_TIMEOUT';
    expect(mapSerialError(error, 'COM15')).toBe('设备无响应（超时 15 秒）');
  });

  it('should map SERIAL_READ_TIMEOUT code with 5000ms to "设备无响应（超时 5 秒）"', () => {
    const error = new Error('Read timeout on port COM3 after 5000ms');
    (error as any).code = 'SERIAL_READ_TIMEOUT';
    expect(mapSerialError(error, 'COM3')).toBe('设备无响应（超时 5 秒）');
  });

  it('should default to 5 seconds when SERIAL_READ_TIMEOUT has no ms value', () => {
    const error = new Error('Operation timed out');
    (error as any).code = 'SERIAL_READ_TIMEOUT';
    expect(mapSerialError(error, 'COM15')).toBe('设备无响应（超时 5 秒）');
  });

  it('should map "timeout" in message (without code) to "设备无响应"', () => {
    const error = new Error('Connection timeout after 10000ms');
    expect(mapSerialError(error, 'COM15')).toBe('设备无响应（超时 10 秒）');
  });

  it('should return generic message for unrecognized errors', () => {
    const error = new Error('Something went wrong');
    expect(mapSerialError(error, 'COM15')).toBe('打开串口失败: Something went wrong');
  });

  it('should handle non-Error objects gracefully', () => {
    expect(mapSerialError('string error', 'COM15')).toBe('打开串口失败: string error');
  });

  it('should handle null/undefined errors gracefully', () => {
    expect(mapSerialError(null, 'COM15')).toBe('打开串口失败: null');
    expect(mapSerialError(undefined, 'COM15')).toBe('打开串口失败: undefined');
  });
});
