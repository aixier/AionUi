/**
 * @module HW Studio - Notify Bridge
 * @mda CIM: UC-06 告警通知 → PIM: DS-06 → PSM: IPC-11~14 → CODE: 本文件
 *
 * 通知管理 IPC 桥接：list / configure / test / toggle (Provider)
 * Stub 实现 — 待 NotifyCenter 服务完成后替换为真实逻辑
 */

import { ipcBridge } from '../../common';

export function initHwNotifyBridge(): void {
  ipcBridge.hwNotify.list.provider(async () => {
    console.log('[HwNotifyBridge] list called — stub');
    return { channels: [] };
  });

  ipcBridge.hwNotify.configure.provider(async (req) => {
    console.log('[HwNotifyBridge] configure called — stub', req);
    return { success: false, error: 'Service not implemented' };
  });

  ipcBridge.hwNotify.test.provider(async (req) => {
    console.log('[HwNotifyBridge] test called — stub', req);
    return { success: false, error: 'Service not implemented' };
  });

  ipcBridge.hwNotify.toggle.provider(async (req) => {
    console.log('[HwNotifyBridge] toggle called — stub', req);
  });
}
