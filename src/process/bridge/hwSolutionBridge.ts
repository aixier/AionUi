/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Solution Bridge
 * @mda CIM: UC-03 创建方案 → PIM: DS-04/DS-05 → PSM: IPC-20~22 → CODE: 本文件
 *
 * 方案管理 IPC 桥接：连接渲染进程的方案操作请求到主进程的数据库和 SerialBridge 服务。
 *
 * Provider 通道（请求-响应）：
 * - IPC-20 hw.solution.list       — 从数据库查询方案列表，支持设备/状态过滤
 * - IPC-21 hw.solution.push       — 通过 SerialBridge 推送方案脚本到设备
 * - IPC-22 hw.solution.get-script — 读取方案脚本内容（Python 源码 + 元数据）
 */

import { ipcBridge } from '../../common';
import type { SolutionListResponse, PushResponse, ScriptResponse } from '../../common/hwTypes';
import { serviceRegistry } from '../../services/types';
import type { IService } from '../../services/types';
import { getDatabase } from '../database';
import type { ISolutionRow } from '../database/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[HwSolutionBridge]';

// ---------------------------------------------------------------------------
// Service interface for SerialBridge (NS-01 / NS-05)
// ---------------------------------------------------------------------------

/**
 * SerialBridge 服务的推送方法接口
 *
 * 实际的 SerialBridge 服务（src/services/serial-bridge.ts）需要实现此接口。
 * 推送流程：打开串口 → 发送脚本 → 发送配置 → 确认响应 → 关闭串口
 */
interface ISerialBridgeService extends IService {
  pushScript(
    deviceId: string,
    script: string,
    config: string
  ): Promise<{
    success: boolean;
    configVersion: number;
    scriptVersion: number;
    error?: string;
  }>;
}

// ---------------------------------------------------------------------------
// Bridge Initialization
// ---------------------------------------------------------------------------

/**
 * 初始化方案管理 IPC 桥接
 *
 * 注册 3 个 IPC 通道的处理函数：
 * - list / push / getScript (Provider 模式)
 *
 * 数据库访问使用 `(db as any).db` 访问底层 better-sqlite3 实例，
 * 这是 HW Studio Bridge 的既定模式（参见 hwDeviceBridge.ts）。
 */
export function initHwSolutionBridge(): void {
  // -------------------------------------------------------------------------
  // IPC-20: hw.solution.list — 查询方案列表
  // -------------------------------------------------------------------------
  ipcBridge.hwSolution.list.provider(async (req): Promise<SolutionListResponse> => {
    console.log(`${LOG_PREFIX} list called`, req);

    try {
      const db = getDatabase();

      // 构建动态查询，支持可选的 deviceId 和 status 过滤
      const conditions: string[] = [];
      const params: (string | number)[] = [];

      if (req.deviceId) {
        conditions.push('device_id = ?');
        params.push(req.deviceId);
      }

      if (req.status) {
        conditions.push('status = ?');
        params.push(req.status);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const query = `
        SELECT * FROM solutions
        ${whereClause}
        ORDER BY updated_at DESC
      `;

      const rows = (db as any).db.prepare(query).all(...params) as ISolutionRow[];

      // 将数据库行类型映射为 IPC 响应类型
      // created_by: 'ai'/'manual' → 'AI_GENERATED'/'MANUAL'
      const solutions: SolutionListResponse['solutions'] = rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description ?? '',
        status: row.status,
        targetDevice: row.device_id,
        createdBy: row.created_by === 'ai' ? ('AI_GENERATED' as const) : ('MANUAL' as const),
        createdAt: row.created_at,
      }));

      return { solutions };
    } catch (error) {
      console.error(`${LOG_PREFIX} list failed:`, error);
      return { solutions: [] };
    }
  });

  // -------------------------------------------------------------------------
  // IPC-21: hw.solution.push — 推送方案到设备
  // -------------------------------------------------------------------------
  ipcBridge.hwSolution.push.provider(async (req): Promise<PushResponse> => {
    console.log(`${LOG_PREFIX} push called for solutionId=${req.solutionId}, deviceId=${req.deviceId}`);

    try {
      const db = getDatabase();

      // 1. 从数据库读取方案数据（script + config）
      const row = (db as any).db.prepare('SELECT * FROM solutions WHERE id = ?').get(req.solutionId) as ISolutionRow | undefined;

      if (!row) {
        return {
          success: false,
          configVersion: 0,
          scriptVersion: 0,
          error: `Solution '${req.solutionId}' not found`,
        };
      }

      // 2. 通过 ServiceRegistry 获取 SerialBridge 服务
      let serialBridge: ISerialBridgeService;
      try {
        serialBridge = serviceRegistry.get<ISerialBridgeService>('serial-bridge');
      } catch {
        return {
          success: false,
          configVersion: row.version,
          scriptVersion: row.version,
          error: 'SerialBridge service not available. Ensure the service is registered and initialized.',
        };
      }

      // 3. 调用 pushScript() 将脚本和配置推送到目标设备
      const result = await serialBridge.pushScript(req.deviceId, row.script, row.config);

      if (!result.success) {
        return {
          success: false,
          configVersion: row.version,
          scriptVersion: row.version,
          error: result.error ?? 'Push failed',
        };
      }

      // 4. 推送成功后更新方案状态为 'pushed' 并关联设备
      const now = Date.now();
      (db as any).db
        .prepare(
          `UPDATE solutions
           SET status = 'pushed', device_id = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(req.deviceId, now, req.solutionId);

      console.log(`${LOG_PREFIX} push succeeded for solution=${req.solutionId} → device=${req.deviceId}`);

      return {
        success: true,
        configVersion: result.configVersion,
        scriptVersion: result.scriptVersion,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} push failed:`, message);
      return {
        success: false,
        configVersion: 0,
        scriptVersion: 0,
        error: `Push failed: ${message}`,
      };
    }
  });

  // -------------------------------------------------------------------------
  // IPC-22: hw.solution.get-script — 获取方案脚本内容
  // -------------------------------------------------------------------------
  ipcBridge.hwSolution.getScript.provider(async (req): Promise<ScriptResponse> => {
    console.log(`${LOG_PREFIX} getScript called for solutionId=${req.solutionId}`);

    try {
      const db = getDatabase();

      const row = (db as any).db.prepare('SELECT * FROM solutions WHERE id = ?').get(req.solutionId) as ISolutionRow | undefined;

      if (!row) {
        console.warn(`${LOG_PREFIX} getScript: solution '${req.solutionId}' not found`);
        return {
          source: '',
          entryFunction: '',
          version: 0,
          dependencies: [],
        };
      }

      // 解析 config JSON 获取 entryFunction 和 dependencies
      // config 存储格式示例: {"entryFunction":"main","dependencies":["hwos.sensor","hwos.wifi"]}
      let entryFunction = 'main';
      let dependencies: string[] = [];
      try {
        const config = JSON.parse(row.config);
        entryFunction = config.entryFunction ?? 'main';
        dependencies = Array.isArray(config.dependencies) ? config.dependencies : [];
      } catch {
        // config 解析失败不影响脚本返回，使用默认值
        console.warn(`${LOG_PREFIX} getScript: failed to parse config for solution '${req.solutionId}'`);
      }

      return {
        source: row.script,
        entryFunction,
        version: row.version,
        dependencies,
      };
    } catch (error) {
      console.error(`${LOG_PREFIX} getScript failed:`, error);
      return {
        source: '',
        entryFunction: '',
        version: 0,
        dependencies: [],
      };
    }
  });
}
