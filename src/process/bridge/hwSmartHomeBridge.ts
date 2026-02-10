/**
 * @module HW Studio - Smart Home Bridge
 * @mda CIM: UC-08 智能家居 → PIM: DS-07 → PSM: IPC-15~19 → CODE: 本文件
 *
 * 智能家居 IPC 桥接：scan / list / register / control (Provider) + event (Emitter)
 * Stub 实现 — 待 LanDiscovery 和 SmartHomeBridge 服务完成后替换为真实逻辑
 */

import { ipcBridge } from '../../common';

export function initHwSmartHomeBridge(): void {
  ipcBridge.hwSmartHome.scan.provider(async (req) => {
    console.log('[HwSmartHomeBridge] scan called — stub', req);
    return { devices: [] };
  });

  ipcBridge.hwSmartHome.list.provider(async () => {
    console.log('[HwSmartHomeBridge] list called — stub');
    return { devices: [] };
  });

  ipcBridge.hwSmartHome.register.provider(async (req) => {
    console.log('[HwSmartHomeBridge] register called — stub', req);
    return { success: false, error: 'Service not implemented' };
  });

  ipcBridge.hwSmartHome.control.provider(async (req) => {
    console.log('[HwSmartHomeBridge] control called — stub', req);
    return { success: false, error: 'Service not implemented', latency: 0 };
  });
}
