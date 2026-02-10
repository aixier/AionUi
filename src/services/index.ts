/**
 * @module HW Studio - Service Initialization
 * @mda CIM: UC-01~UC-12 → PIM: AS-01~AS-12 → PSM: EA-01 → CODE: 本文件
 *
 * HW 服务初始化入口。
 * 按 PSM-01 文档定义的依赖顺序注册并启动所有硬件服务：
 *
 * 启动顺序（基于依赖关系拓扑排序）：
 *   1. DriverInstaller      ← 无依赖
 *   2. SerialBridge          ← Database（外部，已由 AionUi 初始化）
 *   3. DeviceDetector        ← SerialBridge
 *   4. FirmwareFlasher       ← SerialBridge
 *   5. McpEmbedded           ← Database（外部）
 *   6. LanDiscovery          ← Database（外部）
 *   7. NotifyCenter          ← Database（外部）
 *   8. SmartHomeBridge       ← LanDiscovery, Database
 */

import { serviceRegistry } from './types';

// --- HW 服务类导入 ---
// 服务文件尚未创建，待各服务实现后取消注释：
import { DriverInstaller } from './driver-installer';
import { SerialBridge } from './serial-bridge';
import { DeviceDetector } from './device-detector';
import { FirmwareFlasher } from './firmware-flasher';
import { McpEmbedded } from './mcp-embedded';
import { LanDiscovery } from './lan-discovery';
import { NotifyCenter } from './notify-center';
import { SmartHomeBridge } from './smarthome-bridge';
import { DataCleaner } from './data-cleaner';

/**
 * 注册所有 HW Studio 硬件服务到全局注册表
 *
 * 按 PSM-01 定义的启动顺序注册。注册顺序不影响实际初始化顺序，
 * ServiceRegistry.initializeAll() 会通过拓扑排序决定初始化顺序。
 */
function registerAllServices(): void {
  // 待各服务文件实现后，取消以下注释：
  serviceRegistry.register(new DriverInstaller());
  serviceRegistry.register(new SerialBridge());
  serviceRegistry.register(new DeviceDetector());
  serviceRegistry.register(new FirmwareFlasher());
  serviceRegistry.register(new McpEmbedded());
  serviceRegistry.register(new LanDiscovery());
  serviceRegistry.register(new NotifyCenter());
  serviceRegistry.register(new SmartHomeBridge());
  serviceRegistry.register(new DataCleaner());
}

/**
 * 初始化所有 HW Studio 硬件服务
 *
 * 在 initializeProcess() 中调用（ChannelManager 初始化之后）。
 * ServiceRegistry 会按依赖拓扑排序自动决定初始化顺序。
 *
 * @throws 不会抛出异常 — 内部捕获错误并记录日志，不阻止应用启动
 */
export async function initHwServices(): Promise<void> {
  console.log('[HwServices] Initializing HW Studio services...');

  try {
    registerAllServices();
    await serviceRegistry.initializeAll();
    console.log('[HwServices] All HW Studio services initialized successfully');
  } catch (error) {
    console.error('[HwServices] Failed to initialize HW Studio services:', error);
    // 不抛出异常 — HW 服务初始化失败不应阻止应用启动
  }
}

/**
 * 关闭所有 HW Studio 硬件服务
 *
 * 在应用退出前调用（app 'before-quit' 事件处理中）。
 * ServiceRegistry 会按初始化的反序关闭所有服务。
 */
export async function shutdownHwServices(): Promise<void> {
  console.log('[HwServices] Shutting down HW Studio services...');

  try {
    await serviceRegistry.shutdownAll();
    console.log('[HwServices] All HW Studio services shut down successfully');
  } catch (error) {
    console.error('[HwServices] Error during HW Studio services shutdown:', error);
  }
}

// Re-export types for convenience
export { serviceRegistry } from './types';
export type { IService } from './types';
