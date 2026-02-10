/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Alert Bridge
 * @mda CIM: UC-06 告警通知 → PIM: DS-06/DE-06 → PSM: IPC-25~26 → CODE: 本文件
 *
 * 告警 IPC 桥接：连接渲染进程的告警查询请求到主进程的数据库，
 * 并提供事件发射器供其他服务（如 AlertEvaluator）转发告警事件到渲染进程。
 *
 * Provider 通道（请求-响应）：
 * - IPC-25 hw.alert.history — 查询 alert_history 表，支持设备/时间范围/分页过滤
 *
 * Emitter 通道（事件推送）：
 * - IPC-26 hw.alert.event  — 由其他服务调用 emitAlertEvent() 推送实时告警到渲染进程
 */

import { ipcBridge } from '../../common';
import type { AlertHistoryResponse, AlertEvent } from '../../common/hwTypes';
import { getDatabase } from '../database';
import type { IAlertHistoryRow } from '../database/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[HwAlertBridge]';

/** 默认查询条数上限 */
const DEFAULT_ALERT_LIMIT = 100;

// ---------------------------------------------------------------------------
// Alert Event Emitter (供外部服务调用)
// ---------------------------------------------------------------------------

/**
 * 发送告警事件到渲染进程
 *
 * 供 AlertEvaluator（NS-05）等服务在检测到告警条件触发时调用，
 * 将告警事件通过 IPC-26 hw.alert.event 推送到渲染进程的 DeviceNotification (RC-10)。
 *
 * @param event - 告警事件数据（设备ID、规则、触发值、执行动作等）
 *
 * @example
 * ```typescript
 * import { emitAlertEvent } from '../bridge/hwAlertBridge';
 *
 * emitAlertEvent({
 *   deviceId: 'device-001',
 *   ruleId: 'rule-temp-high',
 *   condition: '温度 > 35°C',
 *   triggerValue: 37.2,
 *   actions: ['notify:telegram', 'smarthome:curtain:close'],
 *   timestamp: Date.now(),
 * });
 * ```
 */
export function emitAlertEvent(event: AlertEvent): void {
  try {
    ipcBridge.hwAlert.event.emit(event);
    console.log(`${LOG_PREFIX} emitted alert event: device=${event.deviceId}, rule=${event.ruleId}`);
  } catch (error) {
    console.error(`${LOG_PREFIX} failed to emit alert event:`, error);
  }
}

// ---------------------------------------------------------------------------
// Bridge Initialization
// ---------------------------------------------------------------------------

/**
 * 初始化告警 IPC 桥接
 *
 * 注册 IPC 通道处理函数：
 * - history (Provider 模式) — 查询告警历史
 *
 * Emitter 通道 (hw.alert.event) 无需注册 provider，
 * 通过导出的 emitAlertEvent() 函数由其他服务主动调用。
 *
 * 数据库访问使用 `(db as any).db` 访问底层 better-sqlite3 实例，
 * 这是 HW Studio Bridge 的既定模式（参见 hwDeviceBridge.ts）。
 */
export function initHwAlertBridge(): void {
  // -------------------------------------------------------------------------
  // IPC-25: hw.alert.history — 查询告警历史
  // -------------------------------------------------------------------------
  ipcBridge.hwAlert.history.provider(async (req): Promise<AlertHistoryResponse> => {
    console.log(`${LOG_PREFIX} history called`, req);

    try {
      const db = getDatabase();

      // 构建动态查询，支持可选的 deviceId 和时间范围过滤
      const conditions: string[] = [];
      const params: (string | number)[] = [];

      if (req.deviceId) {
        conditions.push('device_id = ?');
        params.push(req.deviceId);
      }

      if (req.startTime != null) {
        conditions.push('created_at >= ?');
        params.push(req.startTime);
      }

      if (req.endTime != null) {
        conditions.push('created_at <= ?');
        params.push(req.endTime);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const limit = req.limit ?? DEFAULT_ALERT_LIMIT;

      // 查询总数（用于分页信息）
      const countQuery = `SELECT COUNT(*) as count FROM alert_history ${whereClause}`;
      const countResult = (db as any).db.prepare(countQuery).get(...params) as { count: number };

      // 查询告警记录（按时间倒序，最新的在前）
      const dataQuery = `
        SELECT * FROM alert_history
        ${whereClause}
        ORDER BY created_at DESC
        LIMIT ?
      `;
      const rows = (db as any).db.prepare(dataQuery).all(...params, limit) as IAlertHistoryRow[];

      // 将数据库行类型映射为 IPC 响应类型
      // actions/results 字段存储为 JSON 字符串，需要解析
      const alerts: AlertHistoryResponse['alerts'] = rows.map((row) => {
        // 解析 actions JSON 数组
        let actions: string[] = [];
        try {
          actions = JSON.parse(row.actions);
        } catch {
          // actions 解析失败使用空数组
          console.warn(`${LOG_PREFIX} history: failed to parse actions for alert id=${row.id}`);
        }

        return {
          id: String(row.id),
          deviceId: row.device_id,
          ruleId: row.rule_id ?? '',
          condition: row.condition,
          triggerValue: row.trigger_value ?? 0,
          actions,
          timestamp: row.created_at,
        };
      });

      return {
        alerts,
        total: countResult.count,
      };
    } catch (error) {
      console.error(`${LOG_PREFIX} history failed:`, error);
      return { alerts: [], total: 0 };
    }
  });
}
