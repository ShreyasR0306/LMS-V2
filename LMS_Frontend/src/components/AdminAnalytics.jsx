import { useEffect, useState } from 'react';
import { Card, Col, Empty, message, Row, Spin, Table, Tag, Typography } from 'antd';
import axios from 'axios';
import Layout from './Layout';

const { Title, Text } = Typography;
const colors = { active: '#1677ff', aboutToExpire: '#fa8c16', expired: '#cf1322' };

const AdminAnalytics = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    axios.get('/api/analytics/report', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
      .then(({ data }) => setReport(data))
      .catch((error) => message.error(error.response?.data?.message || 'Failed to load analytics'))
      .finally(() => setLoading(false));
  }, []);

  const health = report?.licenseHealth || { active: 0, aboutToExpire: 0, expired: 0 };
  const total = health.active + health.aboutToExpire + health.expired;
  const activeDegrees = total ? health.active / total * 360 : 0;
  const expiringDegrees = total ? health.aboutToExpire / total * 360 : 0;
  const expiredStart = activeDegrees + expiringDegrees;
  const chartBackground = total
    ? `conic-gradient(${colors.active} 0deg ${activeDegrees}deg, ${colors.aboutToExpire} ${activeDegrees}deg ${expiredStart}deg, ${colors.expired} ${expiredStart}deg 360deg)`
    : '#e5e7eb';
  let nextAngle = 0;
  const sliceLabels = [
    { label: 'Active', value: health.active, color: colors.active },
    { label: 'About to expire', value: health.aboutToExpire, color: colors.aboutToExpire },
    { label: 'Expired', value: health.expired, color: colors.expired },
  ].flatMap((slice) => {
    const degrees = total ? slice.value / total * 360 : 0;
    const midpoint = nextAngle + degrees / 2;
    nextAngle += degrees;
    if (!slice.value || degrees < 18) return [];
    const radians = midpoint * Math.PI / 180;
    return [{
      ...slice,
      percent: Math.round(slice.value / total * 100),
      left: `${50 + Math.sin(radians) * 32}%`,
      top: `${50 - Math.cos(radians) * 32}%`,
    }];
  });
  const activityRows = Object.entries(report?.activityByDay || {}).map(([day, count]) => ({ day, count }));

  return (
    <Layout>
      <Spin spinning={loading}>
        <Title level={2}>License analytics</Title>
        <Text type="secondary">Current license health and recent system activity</Text>
        <Row gutter={[16, 16]} style={{ marginTop: 24 }}>
          <Col span={24}>
            <Card title="License status">
              {!loading && total === 0 ? <Empty description="No licenses to report" /> : <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 56, flexWrap: 'wrap', padding: '24px 0' }}>
                <div role="img" aria-label={`License status chart: ${health.active} active, ${health.aboutToExpire} expiring soon, ${health.expired} expired`} style={{ width: 300, height: 300, borderRadius: '50%', background: chartBackground, position: 'relative', flex: '0 0 auto' }}>
                  {sliceLabels.map((slice) => <div key={slice.label} style={{ position: 'absolute', left: slice.left, top: slice.top, transform: 'translate(-50%, -50%)', color: '#fff', textAlign: 'center', fontSize: 18, lineHeight: 1.15, textShadow: '0 1px 3px rgba(0, 0, 0, 0.35)', pointerEvents: 'none' }}>
                    <div>{slice.value}</div>
                  </div>)}
                </div>
                <div style={{ minWidth: 240, display: 'grid', gap: 20 }}>
                  {[
                    ['Active', health.active, colors.active],
                    ['About to expire (30 days)', health.aboutToExpire, colors.aboutToExpire],
                    ['Expired', health.expired, colors.expired],
                  ].map(([label, value, color]) => <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 24, alignItems: 'center', borderBottom: '1px solid #f0f0f0', paddingBottom: 12 }}><span style={{ display: 'flex', alignItems: 'center', color }}><i style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 2, background: color, marginRight: 10 }} />{label}</span><Text strong style={{ color, fontSize: 22 }}>{value}</Text></div>)}
                </div>
              </div>}
            </Card>
          </Col>
          <Col span={24}>
            <Card title="Activity by day"><Table size="small" rowKey="day" pagination={false} dataSource={activityRows} columns={[
              { title: 'Day', dataIndex: 'day', key: 'day' },
              { title: 'Recorded activity', dataIndex: 'count', key: 'count' },
              { title: 'Volume', dataIndex: 'count', key: 'volume', render: (count) => <Tag color={count ? 'blue' : 'default'}>{count}</Tag> },
            ]} /></Card>
          </Col>
        </Row>
      </Spin>
    </Layout>
  );
};

export default AdminAnalytics;
