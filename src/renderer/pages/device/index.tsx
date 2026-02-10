/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Device Page Entry
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备管理页面入口
 * 由路由器懒加载（React.lazy），包裹 DevicePanel 主组件。
 */

import React from 'react';
import DevicePanel from './DevicePanel';

/**
 * 设备管理页面
 * 作为 /device 路由的入口组件，由 router.tsx 中 React.lazy 加载。
 */
const DevicePage: React.FC = () => {
  return <DevicePanel />;
};

export default DevicePage;
