import { Button, Layout as AntLayout, Menu, Tooltip } from 'antd';
import PropTypes from 'prop-types';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import {
  DashboardOutlined,
  ShoppingOutlined,
  KeyOutlined,
  LogoutOutlined,
  BarChartOutlined
  ,BulbOutlined
  ,MoonOutlined
} from '@ant-design/icons';

const { Sider, Content } = AntLayout;

const Layout = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { darkMode, toggleTheme } = useTheme();

  const adminMenuItems = [
    { key: '/admin/dashboard', icon: <DashboardOutlined />, label: 'Dashboard' },
    { key: '/admin/products', icon: <ShoppingOutlined />, label: 'Projects' },
    { key: '/admin/licenses', icon: <KeyOutlined />, label: 'Licenses' },
    { key: '/admin/analytics', icon: <BarChartOutlined />, label: 'Analytics' },
  ];

  return (
    <AntLayout className="app-layout min-h-screen">
      <Sider theme={darkMode ? 'dark' : 'light'} breakpoint="md" collapsedWidth={72} className="app-sider shadow-md" style={{ position: 'fixed', inset: '0 auto 0 0', height: '100vh', overflowY: 'auto', zIndex: 10 }}>
        <div className="logo p-4">
          <h2 className="text-xl font-bold text-blue-600">LMS</h2>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          items={adminMenuItems.map(item => ({
            ...item,
            label: <Link to={item.key}>{item.label}</Link>
          }))}
        />
        <Tooltip title={`Switch to ${darkMode ? 'light' : 'dark'} theme`} placement="right">
          <Button className="theme-toggle" aria-label="Toggle color theme" icon={darkMode ? <BulbOutlined /> : <MoonOutlined />} onClick={toggleTheme} />
        </Tooltip>
        <Menu
          mode="inline"
          selectable={false}
          items={[
            {
              key: 'logout',
              icon: <LogoutOutlined />,
              label: 'Logout',
              onClick: () => {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                navigate('/signin', { replace: true });
              },
            },
          ]}
          className="absolute bottom-0 w-full"
        />
      </Sider>
      <AntLayout className="app-main">
        <Content className="app-content p-6 bg-gray-100">
          {children}
        </Content>
      </AntLayout>
    </AntLayout>
  );
}

Layout.propTypes = { children: PropTypes.node.isRequired };

export default Layout;