/**
 * @module HW Studio - HwNavigationMenu
 * @mda CIM: UC-04,UC-05,UC-06,UC-07 -> PIM: AS-04~AS-07 -> PSM: RC-02~RC-06 -> CODE: 本文件
 *
 * 硬件功能侧边栏导航菜单
 * 提供设备管理、仪表盘、智能家居、通知设置、脚本编辑器的快捷导航入口。
 * 使用 Arco Design Menu 组件，集成 react-router-dom 实现路由导航和当前项高亮。
 */

import { Menu, Typography } from '@arco-design/web-react';
import { Computer, DashboardOne, Home, Attention, Code } from '@icon-park/react';
import React, { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { iconColors } from '../theme/colors';

const { Text } = Typography;

/** HW Studio 导航项定义 */
interface HwNavItem {
  /** 路由路径 */
  path: string;
  /** 显示标签 */
  label: string;
  /** 图标组件渲染函数 */
  icon: React.ReactNode;
}

/**
 * 硬件工具导航项列表
 * 对应 PSM-02 中定义的 5 个 HW Studio 新增页面路由
 */
const HW_NAV_ITEMS: HwNavItem[] = [
  {
    path: '/device',
    label: '设备管理',
    icon: <Computer theme='outline' size='18' fill='currentColor' />,
  },
  {
    path: '/dashboard',
    label: '仪表盘',
    icon: <DashboardOne theme='outline' size='18' fill='currentColor' />,
  },
  {
    path: '/smarthome',
    label: '智能家居',
    icon: <Home theme='outline' size='18' fill='currentColor' />,
  },
  {
    path: '/notify-settings',
    label: '通知设置',
    icon: <Attention theme='outline' size='18' fill='currentColor' />,
  },
  {
    path: '/editor',
    label: '脚本编辑',
    icon: <Code theme='outline' size='18' fill='currentColor' />,
  },
];

interface HwNavigationMenuProps {
  /** 侧边栏是否折叠 */
  collapsed?: boolean;
}

const HwNavigationMenu: React.FC<HwNavigationMenuProps> = ({ collapsed = false }) => {
  const location = useLocation();
  const navigate = useNavigate();

  // 计算当前选中的菜单项
  const selectedKeys = useMemo(() => {
    const currentItem = HW_NAV_ITEMS.find((item) => location.pathname === item.path);
    return currentItem ? [currentItem.path] : [];
  }, [location.pathname]);

  // 菜单项点击处理
  const handleMenuClick = useCallback(
    (key: string) => {
      Promise.resolve(navigate(key)).catch((error) => {
        console.error('HW navigation failed:', error);
      });
    },
    [navigate]
  );

  return (
    <div className='hw-navigation-menu'>
      {/* 分隔线标题 */}
      <div className='flex items-center gap-8px px-12px py-6px mt-8px'>
        <div className='flex-1 h-1px bg-[var(--color-border-2)]' />
        {!collapsed && (
          <Text type='secondary' style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
            硬件工具
          </Text>
        )}
        <div className='flex-1 h-1px bg-[var(--color-border-2)]' />
      </div>

      {/* 导航菜单 */}
      <Menu selectedKeys={selectedKeys} onClickMenuItem={handleMenuClick} collapse={collapsed} style={{ width: '100%', border: 'none', background: 'transparent' }}>
        {HW_NAV_ITEMS.map((item) => (
          <Menu.Item key={item.path}>
            <div className='flex items-center gap-10px'>
              {item.icon}
              {!collapsed && <span>{item.label}</span>}
            </div>
          </Menu.Item>
        ))}
      </Menu>
    </div>
  );
};

export default HwNavigationMenu;
