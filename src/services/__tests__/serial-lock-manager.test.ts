/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SerialLockManager Unit Tests
 *
 * Tests for the serial port lock manager, covering:
 * - Lock acquisition and release lifecycle
 * - Ownership validation on release
 * - Lock status querying (isLocked / getLockInfo)
 * - Cross-owner conflict prevention
 * - Bulk release (releaseAll) scoped by owner
 */

import { describe, it, expect, beforeEach } from '@jest/globals';
import { SerialLockManager } from '../serial-lock-manager';
import type { SerialLockOwner } from '../serial-lock-manager';

describe('SerialLockManager', () => {
  let manager: SerialLockManager;

  beforeEach(() => {
    // Create a fresh instance for each test to ensure isolation
    manager = new SerialLockManager();
  });

  // ---------------------------------------------------------------------------
  // acquire
  // ---------------------------------------------------------------------------

  describe('acquire', () => {
    it('should successfully acquire a lock on an unlocked port', () => {
      const result = manager.acquire('COM15', 'serial-monitor', 'Serial monitor connection');

      expect(result).toBe(true);
      expect(manager.isLocked('COM15')).toBe(true);
    });

    it('should fail to acquire a lock on a port already locked by the same owner', () => {
      manager.acquire('COM15', 'serial-monitor', 'First connection');

      const result = manager.acquire('COM15', 'serial-monitor', 'Second connection');

      expect(result).toBe(false);
    });

    it('should fail to acquire a lock on a port already locked by a different owner', () => {
      manager.acquire('COM15', 'device-detector', 'Firmware detection');

      const result = manager.acquire('COM15', 'serial-monitor', 'Serial monitor connection');

      expect(result).toBe(false);
    });

    it('should allow acquiring locks on different ports independently', () => {
      const result1 = manager.acquire('COM15', 'serial-monitor', 'Monitor on COM15');
      const result2 = manager.acquire('COM3', 'device-detector', 'Detect on COM3');

      expect(result1).toBe(true);
      expect(result2).toBe(true);
      expect(manager.isLocked('COM15')).toBe(true);
      expect(manager.isLocked('COM3')).toBe(true);
    });

    it('should store correct lock info including owner, purpose, and timestamp', () => {
      const beforeAcquire = Date.now();
      manager.acquire('/dev/ttyUSB0', 'provisioning', 'WiFi provisioning');
      const afterAcquire = Date.now();

      const lockInfo = manager.getLockInfo('/dev/ttyUSB0');

      expect(lockInfo).not.toBeNull();
      expect(lockInfo!.owner).toBe('provisioning');
      expect(lockInfo!.purpose).toBe('WiFi provisioning');
      expect(lockInfo!.acquiredAt).toBeGreaterThanOrEqual(beforeAcquire);
      expect(lockInfo!.acquiredAt).toBeLessThanOrEqual(afterAcquire);
    });
  });

  // ---------------------------------------------------------------------------
  // release
  // ---------------------------------------------------------------------------

  describe('release', () => {
    it('should successfully release a lock held by the requesting owner', () => {
      manager.acquire('COM15', 'serial-monitor', 'Monitor connection');

      manager.release('COM15', 'serial-monitor');

      expect(manager.isLocked('COM15')).toBe(false);
      expect(manager.getLockInfo('COM15')).toBeNull();
    });

    it('should allow re-acquiring a port after release', () => {
      manager.acquire('COM15', 'serial-monitor', 'First connection');
      manager.release('COM15', 'serial-monitor');

      const result = manager.acquire('COM15', 'device-detector', 'Firmware detection');

      expect(result).toBe(true);
      expect(manager.isLocked('COM15')).toBe(true);
      expect(manager.getLockInfo('COM15')!.owner).toBe('device-detector');
    });

    it('should not release a lock when the requester is not the owner', () => {
      manager.acquire('COM15', 'device-detector', 'Firmware detection');

      manager.release('COM15', 'serial-monitor');

      // Lock should still be held by device-detector
      expect(manager.isLocked('COM15')).toBe(true);
      const lockInfo = manager.getLockInfo('COM15');
      expect(lockInfo).not.toBeNull();
      expect(lockInfo!.owner).toBe('device-detector');
    });

    it('should handle releasing a non-existent lock gracefully', () => {
      // Should not throw
      expect(() => {
        manager.release('COM99', 'serial-monitor');
      }).not.toThrow();

      expect(manager.isLocked('COM99')).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // isLocked
  // ---------------------------------------------------------------------------

  describe('isLocked', () => {
    it('should return false for a port that has never been locked', () => {
      expect(manager.isLocked('COM15')).toBe(false);
    });

    it('should return true for a locked port', () => {
      manager.acquire('COM15', 'serial-monitor', 'Test');

      expect(manager.isLocked('COM15')).toBe(true);
    });

    it('should return false after a lock has been released', () => {
      manager.acquire('COM15', 'serial-monitor', 'Test');
      manager.release('COM15', 'serial-monitor');

      expect(manager.isLocked('COM15')).toBe(false);
    });

    it('should correctly distinguish locked and unlocked ports', () => {
      manager.acquire('COM15', 'serial-monitor', 'Monitor');

      expect(manager.isLocked('COM15')).toBe(true);
      expect(manager.isLocked('COM3')).toBe(false);
      expect(manager.isLocked('/dev/ttyUSB0')).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // getLockInfo
  // ---------------------------------------------------------------------------

  describe('getLockInfo', () => {
    it('should return null for an unlocked port', () => {
      const info = manager.getLockInfo('COM15');

      expect(info).toBeNull();
    });

    it('should return correct lock info for a locked port', () => {
      manager.acquire('COM15', 'device-detector', 'Firmware version check');

      const info = manager.getLockInfo('COM15');

      expect(info).not.toBeNull();
      expect(info).toEqual(
        expect.objectContaining({
          owner: 'device-detector',
          purpose: 'Firmware version check',
        })
      );
      expect(typeof info!.acquiredAt).toBe('number');
    });

    it('should return null after the lock has been released', () => {
      manager.acquire('COM15', 'provisioning', 'WiFi setup');
      manager.release('COM15', 'provisioning');

      const info = manager.getLockInfo('COM15');

      expect(info).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // Cross-owner lock conflicts
  // ---------------------------------------------------------------------------

  describe('cross-owner lock conflicts', () => {
    it('should prevent serial-monitor from acquiring a port locked by device-detector', () => {
      manager.acquire('COM15', 'device-detector', 'Firmware detection');

      const result = manager.acquire('COM15', 'serial-monitor', 'User monitor session');

      expect(result).toBe(false);
      expect(manager.getLockInfo('COM15')!.owner).toBe('device-detector');
    });

    it('should prevent device-detector from acquiring a port locked by serial-monitor', () => {
      manager.acquire('COM15', 'serial-monitor', 'User monitor session');

      const result = manager.acquire('COM15', 'device-detector', 'Firmware detection');

      expect(result).toBe(false);
      expect(manager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
    });

    it('should prevent provisioning from acquiring a port locked by serial-monitor', () => {
      manager.acquire('COM15', 'serial-monitor', 'User monitor session');

      const result = manager.acquire('COM15', 'provisioning', 'WiFi provisioning');

      expect(result).toBe(false);
      expect(manager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
    });

    it('should allow different owners to lock different ports simultaneously', () => {
      const r1 = manager.acquire('COM15', 'serial-monitor', 'Monitor on COM15');
      const r2 = manager.acquire('COM3', 'device-detector', 'Detect on COM3');
      const r3 = manager.acquire('/dev/ttyUSB0', 'provisioning', 'Provision on ttyUSB0');

      expect(r1).toBe(true);
      expect(r2).toBe(true);
      expect(r3).toBe(true);

      expect(manager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
      expect(manager.getLockInfo('COM3')!.owner).toBe('device-detector');
      expect(manager.getLockInfo('/dev/ttyUSB0')!.owner).toBe('provisioning');
    });

    it('should allow owner A to acquire a port after owner B releases it', () => {
      manager.acquire('COM15', 'device-detector', 'Firmware detection');
      manager.release('COM15', 'device-detector');

      const result = manager.acquire('COM15', 'serial-monitor', 'Monitor session');

      expect(result).toBe(true);
      expect(manager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
    });
  });

  // ---------------------------------------------------------------------------
  // releaseAll
  // ---------------------------------------------------------------------------

  describe('releaseAll', () => {
    it('should release all locks held by a specific owner', () => {
      manager.acquire('COM15', 'serial-monitor', 'Monitor COM15');
      manager.acquire('COM3', 'serial-monitor', 'Monitor COM3');
      manager.acquire('/dev/ttyUSB0', 'serial-monitor', 'Monitor ttyUSB0');

      manager.releaseAll('serial-monitor');

      expect(manager.isLocked('COM15')).toBe(false);
      expect(manager.isLocked('COM3')).toBe(false);
      expect(manager.isLocked('/dev/ttyUSB0')).toBe(false);
    });

    it('should not affect locks held by other owners', () => {
      manager.acquire('COM15', 'serial-monitor', 'Monitor COM15');
      manager.acquire('COM3', 'device-detector', 'Detect COM3');
      manager.acquire('/dev/ttyUSB0', 'provisioning', 'Provision ttyUSB0');

      manager.releaseAll('serial-monitor');

      // serial-monitor's lock is released
      expect(manager.isLocked('COM15')).toBe(false);
      // Other owners' locks remain intact
      expect(manager.isLocked('COM3')).toBe(true);
      expect(manager.getLockInfo('COM3')!.owner).toBe('device-detector');
      expect(manager.isLocked('/dev/ttyUSB0')).toBe(true);
      expect(manager.getLockInfo('/dev/ttyUSB0')!.owner).toBe('provisioning');
    });

    it('should handle releaseAll when the owner has no locks gracefully', () => {
      manager.acquire('COM15', 'device-detector', 'Detect COM15');

      expect(() => {
        manager.releaseAll('serial-monitor');
      }).not.toThrow();

      // Existing lock should remain unaffected
      expect(manager.isLocked('COM15')).toBe(true);
      expect(manager.getLockInfo('COM15')!.owner).toBe('device-detector');
    });

    it('should handle releaseAll on an empty manager gracefully', () => {
      expect(() => {
        manager.releaseAll('serial-monitor');
      }).not.toThrow();
    });

    it('should allow ports to be re-acquired after releaseAll', () => {
      manager.acquire('COM15', 'device-detector', 'Detect COM15');
      manager.acquire('COM3', 'device-detector', 'Detect COM3');

      manager.releaseAll('device-detector');

      const r1 = manager.acquire('COM15', 'serial-monitor', 'Monitor COM15');
      const r2 = manager.acquire('COM3', 'provisioning', 'Provision COM3');

      expect(r1).toBe(true);
      expect(r2).toBe(true);
      expect(manager.getLockInfo('COM15')!.owner).toBe('serial-monitor');
      expect(manager.getLockInfo('COM3')!.owner).toBe('provisioning');
    });

    it('should release multiple locks for a given owner while preserving others', () => {
      // Setup: device-detector holds 2 ports, serial-monitor holds 1
      manager.acquire('COM15', 'device-detector', 'Detect COM15');
      manager.acquire('COM3', 'device-detector', 'Detect COM3');
      manager.acquire('/dev/ttyUSB0', 'serial-monitor', 'Monitor ttyUSB0');

      manager.releaseAll('device-detector');

      expect(manager.isLocked('COM15')).toBe(false);
      expect(manager.isLocked('COM3')).toBe(false);
      expect(manager.isLocked('/dev/ttyUSB0')).toBe(true);
      expect(manager.getLockInfo('/dev/ttyUSB0')!.owner).toBe('serial-monitor');
    });
  });
});
