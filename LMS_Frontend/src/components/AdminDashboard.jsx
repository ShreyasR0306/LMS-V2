import { useEffect, useState } from 'react';
import { Card, Col, DatePicker, Empty, message, Row, Space, Spin, Statistic, Typography } from 'antd';
import { AppstoreOutlined, KeyOutlined, UserOutlined, WarningOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Layout from './Layout';

const { RangePicker } = DatePicker;
const { Title, Text } = Typography;
const statusColors = { active: '#2878e8', aboutToExpire: '#ef8a17', expired: '#d9363e' };
const requestReport = (range) => {
  const params = {};
  if (range?.[0]) params.startDate = range[0].startOf('day').toISOString();
  if (range?.[1]) params.endDate = range[1].endOf('day').toISOString();
  return axios.get('/api/analytics/report', { params, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
};

const AdminDashboard = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState(null);

  useEffect(() => {
    let isMounted = true;
    requestReport().then(({ data }) => { if (isMounted) setReport(data); })
      .catch((error) => message.error(error.response?.data?.message || 'Failed to load dashboard data'))
      .finally(() => { if (isMounted) setLoading(false); });
    return () => { isMounted = false; };
  }, []);

  const changeDateRange = (range) => {
    setDateRange(range);
    setLoading(true);
    requestReport(range).then(({ data }) => setReport(data))
      .catch((error) => message.error(error.response?.data?.message || 'Failed to load dashboard data'))
      .finally(() => setLoading(false));
  };

  const totals = report?.totals || {};
  const health = report?.licenseHealth || { active: 0, aboutToExpire: 0, expired: 0 };
  const activityItems = Object.entries(report?.activityByDay || {}).sort(([first], [second]) => first.localeCompare(second));
  const maxActivity = Math.max(...activityItems.map(([, value]) => value), 1);
  const totalHealth = health.active + health.aboutToExpire + health.expired;

  return (
    <Layout>
      <Space direction="vertical" size={24} style={{ width: '100%' }} className="dashboard-stack">
        <div className="dashboard-heading">
          <div><Text className="dashboard-kicker">OPERATIONS</Text><Title level={2}>Dashboard</Title><Text type="secondary">A current view of your license estate.</Text></div>
          <RangePicker value={dateRange} onChange={changeDateRange} allowClear />
        </div>
        <Spin spinning={loading}>
          {report && <Space direction="vertical" size={24} style={{ width: '100%' }}>
            <Row gutter={[16, 16]}>
              <Col xs={12} lg={6}><Card className="dashboard-stat dashboard-stat-blue"><Statistic title="Customers" value={totals.users || 0} prefix={<UserOutlined />} /></Card></Col>
              <Col xs={12} lg={6}><Link to="/admin/products"><Card className="dashboard-stat dashboard-stat-teal"><Statistic title="Projects" value={totals.products || 0} prefix={<AppstoreOutlined />} /></Card></Link></Col>
              <Col xs={12} lg={6}><Link to="/admin/licenses"><Card className="dashboard-stat dashboard-stat-green"><Statistic title="Active licenses" value={health.active || 0} prefix={<KeyOutlined />} suffix={<Text type="secondary">/ {totalHealth}</Text>} /></Card></Link></Col>
              <Col xs={12} lg={6}><Link to="/admin/licenses"><Card className="dashboard-stat dashboard-stat-orange"><Statistic title="Expiring soon" value={health.aboutToExpire || 0} prefix={<WarningOutlined />} /></Card></Link></Col>
            </Row>
            <Row gutter={[16, 16]}>
              <Col xs={24} lg={15}>
                <Card className="dashboard-panel" title={<div><Text strong>Activity</Text><div><Text type="secondary">Events recorded per day</Text></div></div>}>
                  {activityItems.length ? <div className="activity-chart">{activityItems.map(([day, count]) => <div key={day} className="activity-column">
                    <Text className="activity-value">{count}</Text>
                    <div className="activity-track"><div className="activity-bar" style={{ height: `${Math.max((count / maxActivity) * 100, 4)}%` }} /></div>
                    <Text type="secondary" className="activity-date">{new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text>
                  </div>)}</div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No activity recorded" />}
                </Card>
              </Col>
              <Col xs={24} lg={9}>
                <Card className="dashboard-panel" title={<div><Text strong>License health</Text><div><Text type="secondary">Status distribution</Text></div></div>}>
                  {totalHealth ? <>
                    <div className="status-distribution" aria-label={`${health.active} active, ${health.aboutToExpire} expiring soon, ${health.expired} expired`}>
                      <i style={{ width: `${health.active / totalHealth * 100}%`, background: statusColors.active }} />
                      <i style={{ width: `${health.aboutToExpire / totalHealth * 100}%`, background: statusColors.aboutToExpire }} />
                      <i style={{ width: `${health.expired / totalHealth * 100}%`, background: statusColors.expired }} />
                    </div>
                    <div className="health-list">
                      {[
                        ['Active', health.active, statusColors.active],
                        ['About to expire', health.aboutToExpire, statusColors.aboutToExpire],
                        ['Expired', health.expired, statusColors.expired],
                      ].map(([label, value, color]) => <div className="health-row" key={label}><span><i style={{ background: color }} />{label}</span><Text strong>{value}</Text></div>)}
                    </div>
                  </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No licenses to report" />}
                </Card>
              </Col>
            </Row>
          </Space>}
        </Spin>
      </Space>
    </Layout>
  );
};

export default AdminDashboard;
