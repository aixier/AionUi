/**
 * @module HW Studio - Service Types
 * @mda CIM: UC-01~UC-12 → PIM: AS-01~AS-12 → PSM: EA-04/EA-05/EA-06 → CODE: 本文件
 *
 * IService 接口定义和 ServiceRegistry 服务注册表。
 * 所有 HW Studio 硬件服务（串口、设备检测、固件烧录等）都实现 IService 接口，
 * 通过 ServiceRegistry 统一管理生命周期（按依赖拓扑排序初始化、反序关闭）。
 */

/**
 * HW Studio 服务接口
 *
 * 所有硬件服务必须实现此接口，以便 ServiceRegistry 统一管理生命周期。
 * - name: 服务唯一标识（如 'serial-bridge'、'device-detector'）
 * - dependencies: 依赖的其他服务名称列表，ServiceRegistry 按拓扑排序决定启动顺序
 * - initialize(): 服务启动逻辑
 * - shutdown(): 服务关闭/清理逻辑
 */
export interface IService {
  readonly name: string;
  readonly dependencies: readonly string[];
  initialize(): Promise<void>;
  shutdown(): Promise<void>;
}

/**
 * 服务注册表（单例）
 *
 * 管理所有 HW Studio 服务的注册、初始化和关闭。
 * - register(): 注册服务实例
 * - get(): 按名称获取服务实例（带类型断言）
 * - getAll(): 获取所有已注册服务
 * - initializeAll(): 按依赖拓扑排序初始化所有服务
 * - shutdownAll(): 按初始化的反序关闭所有服务
 */
export class ServiceRegistry {
  private services = new Map<string, IService>();
  private initOrder: string[] = [];

  /**
   * 注册一个服务实例
   * @param service - 实现 IService 接口的服务实例
   * @throws 如果同名服务已注册
   */
  register(service: IService): void {
    if (this.services.has(service.name)) {
      throw new Error(`[ServiceRegistry] Service '${service.name}' is already registered`);
    }
    this.services.set(service.name, service);
  }

  /**
   * 按名称获取服务实例
   * @param name - 服务名称
   * @returns 服务实例（类型断言为 T）
   * @throws 如果服务未注册
   */
  get<T extends IService>(name: string): T {
    const service = this.services.get(name);
    if (!service) {
      throw new Error(`[ServiceRegistry] Service '${name}' not found`);
    }
    return service as T;
  }

  /**
   * 获取所有已注册的服务实例
   */
  getAll(): IService[] {
    return Array.from(this.services.values());
  }

  /**
   * 按依赖拓扑排序初始化所有已注册服务
   *
   * 使用 Kahn 算法进行拓扑排序，确保每个服务在其依赖服务之后初始化。
   * 初始化顺序会被记录，以便 shutdownAll() 按反序关闭。
   *
   * @throws 如果存在循环依赖或缺少依赖服务
   */
  async initializeAll(): Promise<void> {
    const sorted = this.topologicalSort();
    this.initOrder = [];

    for (const name of sorted) {
      const service = this.services.get(name)!;
      console.log(`[ServiceRegistry] Initializing service: ${name}`);
      try {
        await service.initialize();
        this.initOrder.push(name);
        console.log(`[ServiceRegistry] Service initialized: ${name}`);
      } catch (error) {
        console.error(`[ServiceRegistry] Failed to initialize service '${name}':`, error);
        throw error;
      }
    }
  }

  /**
   * 按初始化的反序关闭所有已初始化的服务
   *
   * 即使某个服务关闭失败，也会继续关闭其余服务，避免资源泄漏。
   */
  async shutdownAll(): Promise<void> {
    // 按初始化的反序关闭
    const reversed = [...this.initOrder].reverse();

    for (const name of reversed) {
      const service = this.services.get(name);
      if (!service) continue;

      console.log(`[ServiceRegistry] Shutting down service: ${name}`);
      try {
        await service.shutdown();
        console.log(`[ServiceRegistry] Service shut down: ${name}`);
      } catch (error) {
        // 单个服务关闭失败不应阻止其他服务关闭
        console.error(`[ServiceRegistry] Failed to shut down service '${name}':`, error);
      }
    }

    this.initOrder = [];
  }

  /**
   * 拓扑排序（Kahn 算法）
   *
   * 将所有已注册服务按依赖关系排序，确保被依赖的服务排在前面。
   * 注意：仅排序已注册服务之间的依赖关系，外部依赖（如 'database'）
   * 由 AionUi 在服务注册前已初始化，不参与排序。
   *
   * @returns 按依赖顺序排列的服务名称数组
   * @throws 如果存在循环依赖
   */
  private topologicalSort(): string[] {
    const registeredNames = new Set(this.services.keys());

    // 构建邻接表和入度表（仅考虑已注册服务之间的依赖）
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    for (const name of registeredNames) {
      inDegree.set(name, 0);
      adjacency.set(name, []);
    }

    for (const [name, service] of this.services) {
      for (const dep of service.dependencies) {
        // 仅处理已注册服务之间的依赖，外部依赖（如 database）跳过
        if (registeredNames.has(dep)) {
          adjacency.get(dep)!.push(name);
          inDegree.set(name, (inDegree.get(name) ?? 0) + 1);
        }
      }
    }

    // Kahn 算法：从入度为 0 的节点开始
    const queue: string[] = [];
    for (const [name, degree] of inDegree) {
      if (degree === 0) {
        queue.push(name);
      }
    }

    const sorted: string[] = [];
    while (queue.length > 0) {
      const current = queue.shift()!;
      sorted.push(current);

      for (const neighbor of adjacency.get(current) ?? []) {
        const newDegree = (inDegree.get(neighbor) ?? 1) - 1;
        inDegree.set(neighbor, newDegree);
        if (newDegree === 0) {
          queue.push(neighbor);
        }
      }
    }

    if (sorted.length !== registeredNames.size) {
      const unsorted = [...registeredNames].filter((n) => !sorted.includes(n));
      throw new Error(`[ServiceRegistry] Circular dependency detected among services: ${unsorted.join(', ')}`);
    }

    return sorted;
  }
}

/**
 * 全局服务注册表单例
 *
 * 在整个应用生命周期中使用同一个注册表实例。
 * 服务在 initHwServices() 中注册，在 shutdownHwServices() 中关闭。
 */
export const serviceRegistry = new ServiceRegistry();
