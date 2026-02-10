/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Data Cleaner Service
 * @mda CIM: UC-01~UC-08 → PIM: DM-03/DM-13 → PSM: DB-03/DB-06/DB-08 数据清理策略 → CODE: 本文件
 *
 * 定期数据清理服务：按保留策略删除过期的传感器数据、通知日志和告警历史。
 *
 * 保留策略（来自 PSM-04 数据库设计文档）：
 * | 表               | 保留天数 | 清理频率  |
 * |------------------|---------|----------|
 * | sensor_data      | 7 天    | 每 6 小时 |
 * | notification_logs| 30 天   | 每 6 小时 |
 * | alert_history    | 90 天   | 每 6 小时 |
 *
 * 生命周期：
 * - initialize(): 立即执行一次清理，然后每 6 小时定时执行
 * - shutdown(): 停止定时器
 *
 * 依赖：
 * - database（外部，由 AionUi 在服务注册前已初始化）
 */

import type { IService } from './types';
import { getDatabase } from '@process/database';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[DataCleaner]';

/** 清理间隔：6 小时 (ms) */
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 一天的毫秒数 */
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** sensor_data 保留天数 */
const SENSOR_DATA_RETAIN_DAYS = 7;

/** notification_logs 保留天数 */
const NOTIFICATION_LOGS_RETAIN_DAYS = 30;

/** alert_history 保留天数 */
const ALERT_HISTORY_RETAIN_DAYS = 90;

// ---------------------------------------------------------------------------
// DataCleaner Service
// ---------------------------------------------------------------------------

/**
 * 数据清理服务
 *
 * 实现 IService 接口，由 ServiceRegistry 统一管理生命周期。
 * 在服务启动时立即执行一次清理，随后每 6 小时定时清理过期数据。
 *
 * 清理操作使用 SQLite DELETE + timestamp 范围条件，
 * 利用已有的时间索引（idx_sdata_timestamp, idx_nlog_created, idx_alert_created）
 * 确保清理效率。
 */
export class DataCleaner implements IService {
  readonly name = 'data-cleaner';
  readonly dependencies: readonly string[] = [];

  /** 定时清理定时器 */
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  /** 服务是否已初始化 */
  private initialized = false;

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * 启动数据清理服务
   *
   * 立即执行一次清理，然后设置 6 小时间隔的定时清理。
   * 清理失败不会阻止服务启动。
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.warn(`${LOG_PREFIX} Already initialized, skipping`);
      return;
    }

    console.log(`${LOG_PREFIX} Initializing data cleaner...`);

    // 立即执行一次清理
    try {
      this.runCleanup();
    } catch (error) {
      console.error(`${LOG_PREFIX} Initial cleanup failed (non-fatal):`, error);
    }

    // 设置定时清理
    this.cleanupTimer = setInterval(() => {
      try {
        this.runCleanup();
      } catch (error) {
        console.error(`${LOG_PREFIX} Scheduled cleanup failed:`, error);
      }
    }, CLEANUP_INTERVAL_MS);

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized successfully (cleanup every ${CLEANUP_INTERVAL_MS / 3600000}h)`);
  }

  /**
   * 停止数据清理服务
   *
   * 清除定时器，释放资源。
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down...`);

    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }

    this.initialized = false;
    console.log(`${LOG_PREFIX} Shut down successfully`);
  }

  // -------------------------------------------------------------------------
  // Internal: Cleanup Logic
  // -------------------------------------------------------------------------

  /**
   * 执行一次全量清理
   *
   * 按保留策略删除过期数据，逐表清理以避免长时间锁定数据库。
   * 每张表的清理互相独立——一张表清理失败不影响其他表。
   */
  private runCleanup(): void {
    const now = Date.now();
    console.log(`${LOG_PREFIX} Starting data cleanup...`);

    let totalDeleted = 0;

    // 清理 sensor_data（保留 7 天）
    totalDeleted += this.cleanupTable('sensor_data', 'timestamp', now - SENSOR_DATA_RETAIN_DAYS * ONE_DAY_MS);

    // 清理 notification_logs（保留 30 天）
    totalDeleted += this.cleanupTable('notification_logs', 'created_at', now - NOTIFICATION_LOGS_RETAIN_DAYS * ONE_DAY_MS);

    // 清理 alert_history（保留 90 天）
    totalDeleted += this.cleanupTable('alert_history', 'created_at', now - ALERT_HISTORY_RETAIN_DAYS * ONE_DAY_MS);

    console.log(`${LOG_PREFIX} Cleanup complete, ${totalDeleted} rows deleted total`);
  }

  /**
   * 清理单张表的过期数据
   *
   * @param tableName - 表名
   * @param timestampColumn - 时间戳列名
   * @param cutoffTimestamp - 截止时间戳（此时间之前的数据将被删除）
   * @returns 删除的行数
   */
  private cleanupTable(tableName: string, timestampColumn: string, cutoffTimestamp: number): number {
    try {
      const db = getDatabase();
      // 使用 db 实例的内部方法不可直接访问，
      // 但 AionUIDatabase 未暴露 raw SQL 执行接口。
      // 由于 better-sqlite3 是同步的，我们通过 getDatabase() 获取实例后
      // 使用其 vacuum() 方法可知 db 实例存在 exec/prepare。
      // 实际上需要访问底层 db.db（private），但按照 AionUi 模式，
      // 清理逻辑应该在 database 层添加方法。
      //
      // 为了不修改 AionUIDatabase 类（最小侵入），这里使用
      // better-sqlite3 的 Database 实例。由于 AionUIDatabase.db 是 private 的，
      // 我们通过在 AionUIDatabase 上调用 vacuum() 确认 db 可用，
      // 然后通过类型断言访问内部 db 属性。
      const rawDb = (db as any).db;
      if (!rawDb || typeof rawDb.prepare !== 'function') {
        console.error(`${LOG_PREFIX} Cannot access raw database for cleanup`);
        return 0;
      }

      const stmt = rawDb.prepare(`DELETE FROM ${tableName} WHERE ${timestampColumn} < ?`);
      const result = stmt.run(cutoffTimestamp);
      const deleted = result.changes ?? 0;

      if (deleted > 0) {
        console.log(`${LOG_PREFIX} Cleaned ${deleted} rows from ${tableName} ` + `(cutoff: ${new Date(cutoffTimestamp).toISOString()})`);
      }

      return deleted;
    } catch (error) {
      console.error(`${LOG_PREFIX} Failed to cleanup ${tableName}:`, error);
      return 0;
    }
  }
}
