/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SerialLockManager Service
 *
 * 串口锁管理器：管理串口资源的互斥访问，防止 DeviceDetector 固件检测、
 * 串口监视器、配网操作等同时操作同一串口造成冲突。
 *
 * 工作原理：
 * 1. 任何需要操作串口的模块，在操作前调用 acquire() 获取锁
 * 2. 操作完成后调用 release() 释放锁
 * 3. 其他模块通过 isLocked() 检查串口是否被占用
 *
 * 使用场景：
 * - DeviceDetector 在固件检测前 acquire，检测后 release
 * - 串口监视器在连接时 acquire，断开时 release
 * - 配网过程在开始时 acquire，结束时 release
 *
 * 依赖：无（纯内存状态管理）
 */

// ---------------------------------------------------------------------------
// Exported Types
// ---------------------------------------------------------------------------

/**
 * 串口锁持有者标识
 *
 * 标识哪个模块当前持有串口锁：
 * - `device-detector`：设备检测器（固件版本检测）
 * - `serial-monitor`：串口监视器（用户调试连接）
 * - `provisioning`：设备配网（WiFi 凭证发送）
 */
export type SerialLockOwner = 'device-detector' | 'serial-monitor' | 'provisioning';

/**
 * 串口锁信息
 *
 * 记录锁的持有者、获取时间和用途，用于调试和冲突排查。
 */
export interface SerialLockInfo {
  /** 持有者标识 */
  owner: SerialLockOwner;
  /** 获取锁的时间戳（毫秒） */
  acquiredAt: number;
  /** 锁的用途描述（用于日志和调试） */
  purpose: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** 日志前缀 */
const LOG_PREFIX = '[SerialLockManager]';

// ---------------------------------------------------------------------------
// SerialLockManager
// ---------------------------------------------------------------------------

/**
 * 串口锁管理器
 *
 * 提供 acquire/release/isLocked API，统一管理串口资源的互斥访问。
 * 每个串口路径同一时刻只能被一个持有者锁定。
 *
 * 线程安全说明：Node.js 单线程模型下无需额外同步机制，
 * acquire/release 操作均为同步调用，不存在竞态条件。
 */
export class SerialLockManager {
  /** 锁映射表：串口路径 -> 锁信息 */
  private locks: Map<string, SerialLockInfo> = new Map();

  /**
   * 尝试获取指定串口的锁
   *
   * 如果串口未被锁定，则立即获取锁并返回 true。
   * 如果串口已被锁定（无论持有者是谁），则返回 false。
   *
   * @param portPath - 串口路径（如 "COM15" 或 "/dev/ttyUSB0"）
   * @param owner - 锁的持有者标识
   * @param purpose - 锁的用途描述（用于日志）
   * @returns 获取成功返回 true，串口已被锁定返回 false
   */
  acquire(portPath: string, owner: SerialLockOwner, purpose: string): boolean {
    const existingLock = this.locks.get(portPath);

    if (existingLock) {
      console.log(`${LOG_PREFIX} Failed to acquire lock on ${portPath} for "${owner}" (${purpose}): ` + `already locked by "${existingLock.owner}" (${existingLock.purpose}) ` + `since ${new Date(existingLock.acquiredAt).toISOString()}`);
      return false;
    }

    const lockInfo: SerialLockInfo = {
      owner,
      acquiredAt: Date.now(),
      purpose,
    };

    this.locks.set(portPath, lockInfo);
    console.log(`${LOG_PREFIX} Lock acquired on ${portPath} by "${owner}" (${purpose})`);

    return true;
  }

  /**
   * 释放指定串口的锁
   *
   * 只有锁的持有者才能释放自己的锁。如果当前持有者与传入的 owner 不匹配，
   * 释放操作将被忽略并输出警告日志。
   *
   * @param portPath - 串口路径
   * @param owner - 请求释放锁的持有者标识（必须与获取锁时的 owner 一致）
   */
  release(portPath: string, owner: SerialLockOwner): void {
    const existingLock = this.locks.get(portPath);

    if (!existingLock) {
      console.log(`${LOG_PREFIX} No lock to release on ${portPath} for "${owner}"`);
      return;
    }

    if (existingLock.owner !== owner) {
      console.warn(`${LOG_PREFIX} Cannot release lock on ${portPath}: ` + `requested by "${owner}" but held by "${existingLock.owner}"`);
      return;
    }

    this.locks.delete(portPath);
    console.log(`${LOG_PREFIX} Lock released on ${portPath} by "${owner}"`);
  }

  /**
   * 检查串口是否已被锁定
   *
   * @param portPath - 串口路径
   * @returns 串口已被锁定返回 true，否则返回 false
   */
  isLocked(portPath: string): boolean {
    return this.locks.has(portPath);
  }

  /**
   * 获取锁的持有者信息
   *
   * 用于查看某个串口当前被谁锁定以及锁定的用途。
   *
   * @param portPath - 串口路径
   * @returns 锁信息，未锁定时返回 null
   */
  getLockInfo(portPath: string): SerialLockInfo | null {
    return this.locks.get(portPath) ?? null;
  }

  /**
   * 释放指定持有者的所有锁
   *
   * 用于模块关闭或异常退出时批量清理该模块持有的所有锁。
   * 例如串口监视器关闭时调用 `releaseAll('serial-monitor')` 清理所有锁。
   *
   * @param owner - 要释放锁的持有者标识
   */
  releaseAll(owner: SerialLockOwner): void {
    const portsToRelease: string[] = [];

    for (const [portPath, lockInfo] of this.locks) {
      if (lockInfo.owner === owner) {
        portsToRelease.push(portPath);
      }
    }

    if (portsToRelease.length === 0) {
      console.log(`${LOG_PREFIX} No locks to release for "${owner}"`);
      return;
    }

    for (const portPath of portsToRelease) {
      this.locks.delete(portPath);
    }

    console.log(`${LOG_PREFIX} Released all locks for "${owner}": ${portsToRelease.join(', ')} ` + `(${portsToRelease.length} lock(s))`);
  }
}

// ---------------------------------------------------------------------------
// Global Singleton
// ---------------------------------------------------------------------------

/**
 * 全局串口锁管理器单例
 *
 * 所有需要串口互斥访问的模块（DeviceDetector、hwSerialBridge、配网处理器）
 * 均通过此单例进行锁的获取和释放。
 */
export const serialLockManager = new SerialLockManager();
