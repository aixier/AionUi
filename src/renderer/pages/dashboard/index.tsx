/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DashboardPage Entry
 * @mda CIM: UC-04 传感器监控 → PIM: DS-03 SensorDataService → PSM: RC-03 Dashboard → CODE: 本文件
 *
 * 仪表盘页面入口组件。
 * 包裹 Dashboard 主组件，提供页面级路由入口。
 */

import React from 'react';
import Dashboard from './Dashboard';

/**
 * Dashboard page entry component
 * 仪表盘页面入口 - 由 router.tsx 的 /dashboard 路由加载
 */
const DashboardPage: React.FC = () => {
  return <Dashboard />;
};

export default DashboardPage;
