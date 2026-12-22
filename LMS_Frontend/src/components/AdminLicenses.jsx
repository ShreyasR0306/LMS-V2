import { useEffect, useRef, useState } from 'react';
import { Button, Card, Col, Descriptions, Form, Input, InputNumber, message, Modal, Row, Select, Space, Spin, Table, Tag, Tooltip, Typography, Upload } from 'antd';
import { CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, KeyOutlined, PlusOutlined, SaveOutlined, UploadOutlined } from '@ant-design/icons';
import axios from 'axios';
import Layout from './Layout';
import { readLicenseInputFile } from '../utils/licenseInputImport';
import { formatLicenseText } from '../utils/licenseDocument';

const { Title, Text } = Typography;
const periods = [
  { value: '1', label: 'Demo (24 hours)' },
  { value: '90', label: '3 months' },
  { value: '180', label: '6 months' },
  { value: '365', label: '1 year' },
  { value: '730', label: '2 years' },
  { value: '0', label: 'Lifetime' },
  { value: 'custom', label: 'Custom days' },
];
const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}` });
const formatDate = (value) => value ? new Date(value).toLocaleDateString() : 'Lifetime';
const macRule = { pattern: /^(?:[0-9a-fA-F]{12}|(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2})$/, message: 'Enter a valid MAC address, e.g. 0068EBBCA085 or 00:68:EB:BC:A0:85' };
const emptyMachineRequest = () => ({ macAddress: '', systemUuid: '', motherboardSerial: '', biosSerial: '', diskSerial: '' });

const AdminLicenses = () => {
  const [licenses, setLicenses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [generatingMachineKey, setGeneratingMachineKey] = useState(null);
  const [, setFormRevision] = useState(0);
  const [generatedLicenses, setGeneratedLicenses] = useState([]);
  const generationLock = useRef(new Set());
  const [form] = Form.useForm();
  const [detailsForm] = Form.useForm();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsSaving, setDetailsSaving] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [selectedLicense, setSelectedLicense] = useState(null);
  const selectedPeriod = Form.useWatch('licensePeriod', form);
  const machineRequests = Form.useWatch('machineRequests', form) || [emptyMachineRequest()];
  const projectIdOf = (project) => project?._id || project?.id;

  const fetchLicenses = async () => {
    try {
      const { data } = await axios.get('/api/licenses/table', { headers: authHeaders() });
      setLicenses(data);
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to load licenses');
    }
  };

  const fetchProjects = async () => {
    setProjectsLoading(true);
    try {
      const { data } = await axios.get('/api/products', { headers: authHeaders() });
      setProjects(data);
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to load projects');
    } finally {
      setProjectsLoading(false);
    }
  };

  useEffect(() => {
    fetchLicenses();
    fetchProjects();
    const refreshId = window.setInterval(fetchLicenses, 60000);
    return () => window.clearInterval(refreshId);
  }, []);

  const currentSnapshot = (machineIndex, values = form.getFieldsValue(true)) => {
    return {
      companyName: String(values.companyName || '').trim(),
      customerName: String(values.customerName || '').trim(),
      projectId: values.projectId || '',
      licensePeriod: values.licensePeriod,
      licenseDays: values.licensePeriod === 'custom' ? Number(values.customLicenseDays) : Number(values.licensePeriod),
      machineRequest: { ...(values.machineRequests?.[machineIndex] || {}) },
    };
  };
  const licenseHasChanges = (license, machineIndex) => (
    JSON.stringify(currentSnapshot(machineIndex)) !== JSON.stringify(license.formSnapshot)
  );

  const renderArtifact = (label, value) => {
    const copyValue = typeof value === 'string' ? value : JSON.stringify(value ?? {});
    return <Col xs={24} lg={8} key={label}>
      <Card size="small" className="license-artifact-box">
        <Text type="secondary" className="license-artifact-label">{label}</Text>
        <div className="license-artifact-line">
          <Tooltip title={copyValue} placement="topLeft"><Text code className="license-artifact-value">{copyValue || 'Not available'}</Text></Tooltip>
          <Button
            size="small"
            type="text"
            aria-label={`Copy ${label.toLowerCase()}`}
            title={`Copy ${label.toLowerCase()}`}
            icon={<CopyOutlined />}
            disabled={!copyValue}
            onClick={() => navigator.clipboard.writeText(copyValue).then(() => message.success(`${label} copied`)).catch(() => message.error('Could not copy to clipboard'))}
          />
        </div>
      </Card>
    </Col>;
  };

  const openGenerator = () => {
    setGeneratedLicenses([]);
    setGeneratingMachineKey(null);
    generationLock.current.clear();
    form.resetFields();
    form.setFieldsValue({ licensePeriod: '365', machineRequests: [emptyMachineRequest()], projectId: undefined });
    setModalOpen(true);
  };

  const downloadLicenseText = (license) => {
    if (!license.downloadJson) {
      message.error('License text download is unavailable for this license.');
      return;
    }
    const content = formatLicenseText(license.downloadJson);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `license_${license.id || license.licenseRecordId || 'generated'}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportInputs = async (file) => {
    try {
      const imported = await readLicenseInputFile(file, projects);
      const currentValues = form.getFieldsValue(true);
      const currentMachines = currentValues.machineRequests?.length ? currentValues.machineRequests : [emptyMachineRequest()];
      const machineFields = ['macAddress', 'systemUuid', 'motherboardSerial', 'biosSerial', 'diskSerial'];
      const machineUpdates = Object.fromEntries(machineFields
        .filter((field) => imported.fields[field] !== undefined)
        .map((field) => [field, imported.fields[field]]));
      const fields = { ...imported.fields };
      machineFields.forEach((field) => delete fields[field]);
      const updatedMachines = currentMachines.map((machine, index) => (
        index === 0 ? { ...machine, ...machineUpdates } : machine
      ));
      form.setFieldsValue({ ...fields, machineRequests: updatedMachines });
      const finalValues = { ...currentValues, ...fields, machineRequests: updatedMachines };
      const missingFields = [
        ['customerName', 'customer name'],
        ['companyName', 'company name'],
        ['projectId', 'project'],
        ['licensePeriod', 'license period'],
        ['macAddress', 'MAC address'],
        ['systemUuid', 'system UUID'],
        ['motherboardSerial', 'motherboard serial'],
        ['biosSerial', 'BIOS serial'],
        ['diskSerial', 'disk serial'],
      ].filter(([field]) => {
        if (machineFields.includes(field)) return !finalValues.machineRequests[0]?.[field];
        return !finalValues[field];
      }).map(([, label]) => label);
      if (finalValues.licensePeriod === 'custom' && !finalValues.customLicenseDays) missingFields.push('custom duration in days');
      const loadedCount = imported.loadedLabels.length;
      if (!loadedCount) {
        message.warning('No supported generator inputs were found in that file.');
      } else {
        message.success(`Loaded ${loadedCount} generator input${loadedCount === 1 ? '' : 's'}; review the fields before generating.`);
      }
      if (imported.projectNotFound) message.warning('The project in the file did not match an available project.');
      if (missingFields.length) message.warning(`Still needed: ${missingFields.join(', ')}. The file may not contain these inputs.`);
    } catch (error) {
      message.error(error.message || 'Could not read the selected file.');
    }
    return false;
  };

  const handleGenerateMachine = async (machineIndex, machineKey) => {
    const existingLicense = generatedLicenses.find((license) => license.machineFormKey === machineKey);
    if (generationLock.current.has(machineKey) || (existingLicense && !licenseHasChanges(existingLicense, machineIndex))) return;
    generationLock.current.add(machineKey);
    setGeneratingMachineKey(machineKey);
    try {
      const fieldNames = [
        'customerName', 'companyName', 'projectId', 'licensePeriod',
        ['machineRequests', machineIndex, 'macAddress'],
        ['machineRequests', machineIndex, 'systemUuid'],
        ['machineRequests', machineIndex, 'motherboardSerial'],
        ['machineRequests', machineIndex, 'biosSerial'],
        ['machineRequests', machineIndex, 'diskSerial'],
      ];
      if (form.getFieldValue('licensePeriod') === 'custom') fieldNames.push('customLicenseDays');
      await form.validateFields(fieldNames);
      const values = form.getFieldsValue(true);
      const days = values.licensePeriod === 'custom' ? Number(values.customLicenseDays) : Number(values.licensePeriod);
      const machine = values.machineRequests[machineIndex];
      const machineRequest = { ...machine };
      const formSnapshot = currentSnapshot(machineIndex, values);
      const request = {
        companyName: values.companyName,
        customerName: values.customerName,
        licenseDays: days,
        licensePeriod: values.licensePeriod,
        projectId: values.projectId,
        machineRequest,
      };
      const { data } = existingLicense
        ? await axios.put(`/api/licenses/generated/${existingLicense.id}/regenerate`, request, { headers: authHeaders() })
        : await axios.post('/api/licenses/generate-encoded', { ...request, machineRequests: [machineRequest] }, { headers: authHeaders() });
      const generatedLicense = existingLicense ? data : data.licenses?.[0];
      if (!generatedLicense?.id || !generatedLicense.licenseKey || !generatedLicense.downloadJson) {
        throw new Error('The server response is missing the generated license key or download file. Check the backend response and try again.');
      }
      const license = {
        ...generatedLicense,
        machineFormKey: machineKey,
        formSnapshot,
      };
      setGeneratedLicenses((current) => existingLicense
        ? current.map((item) => item.machineFormKey === machineKey ? license : item)
        : [...current, license]);
      message.success(existingLicense ? 'License regenerated; the previous key was replaced' : 'License key generated');
      await fetchLicenses();
    } catch (error) {
      if (error.errorFields) return;
      message.error(error.response?.data?.error || error.response?.data?.message || error.message || 'Unable to generate license');
    } finally {
      generationLock.current.delete(machineKey);
      setGeneratingMachineKey(null);
    }
  };

  const openLicenseDetails = async (record) => {
    setDetailsOpen(true);
    setDetailsLoading(true);
    setEditingDetails(false);
    setSelectedLicense(null);
    try {
      const { data } = await axios.get(`/api/licenses/generated/${record._id}/details`, { headers: authHeaders() });
      setSelectedLicense(data);
      detailsForm.setFieldsValue({ companyName: data.companyName || '', customerName: data.customerName || '' });
    } catch (error) {
      setDetailsOpen(false);
      message.error(error.response?.data?.message || 'Failed to load license details');
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleSaveDetails = async (values) => {
    try {
      setDetailsSaving(true);
      const { data } = await axios.put(`/api/licenses/generated/${selectedLicense.id}/details`, values, { headers: authHeaders() });
      setSelectedLicense((current) => ({ ...current, ...data }));
      setEditingDetails(false);
      await fetchLicenses();
      message.success('Names saved and the signed license regenerated');
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to update license details');
    } finally {
      setDetailsSaving(false);
    }
  };

  const columns = [
    { title: 'Customer', dataIndex: 'customerName', key: 'customerName' },
    { title: 'Company', dataIndex: 'companyName', key: 'companyName' },
    { title: 'Project', dataIndex: 'projectName', key: 'projectName', render: (value, record) => value ? `${value}${record.projectVersion ? ` v${record.projectVersion}` : ''}` : '—' },
    {
      title: 'Status', dataIndex: 'status', key: 'status',
      render: (status, record) => {
        const expiring = status === 'active' && record.daysUntilExpiry !== null && record.daysUntilExpiry <= 30;
        const color = status === 'expired' ? 'red' : status === 'revoked' ? 'default' : expiring ? 'orange' : 'blue';
        const label = status === 'expired' ? 'Expired' : status === 'revoked' ? 'Revoked' : expiring ? `Expires in ${Math.max(record.daysUntilExpiry, 0)} days` : 'Active';
        return <Tag color={color}>{label}</Tag>;
      },
    },
    { title: 'MAC address', dataIndex: 'macAddress', key: 'macAddress' },
    { title: 'Period', dataIndex: 'licensePeriod', key: 'licensePeriod', render: (value, record) => record.licenseDays ? `${record.licenseDays} days` : value === '0' || value === 'lifetime' ? 'Lifetime' : value },
    { title: 'Expires', dataIndex: 'expiryDate', key: 'expiryDate', render: formatDate },
  ];

  return (
    <Layout>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
          <div><Title level={2} style={{ margin: 0 }}>Licenses</Title><Text type="secondary">One signed key for each customer machine</Text></div>
          <Button type="primary" icon={<PlusOutlined />} onClick={openGenerator}>Generate licenses</Button>
        </Space>
        <Card bodyStyle={{ padding: 0 }}><Table columns={columns} dataSource={licenses} rowKey="_id" pagination={{ pageSize: 10 }} scroll={{ x: 900 }} onRow={(record) => ({ onClick: () => openLicenseDetails(record), style: { cursor: 'pointer' } })} /></Card>
      </Space>
      <Modal title="Generate machine licenses" open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={760} destroyOnClose>
        <Form form={form} layout="vertical" initialValues={{ licensePeriod: '365', machineRequests: [emptyMachineRequest()] }} onValuesChange={() => setFormRevision((revision) => revision + 1)}>
          <Row gutter={16}>
            <Col xs={24} sm={12}><Form.Item name="customerName" label="Customer name" rules={[{ required: true, whitespace: true }]}><Input placeholder="Customer name" /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item name="companyName" label="Company name" rules={[{ required: true, whitespace: true }]}><Input placeholder="Company name" /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item name="projectId" label="Project" rules={[{ required: true, message: 'Select the project for this license' }]}><Select loading={projectsLoading} disabled={projectsLoading || !projects.length} showSearch optionFilterProp="label" placeholder={projectsLoading ? 'Loading projects...' : projects.length ? 'Select a project' : 'No projects available'} options={projects.map((project) => ({ value: projectIdOf(project), label: `${project.name} (v${project.version})` }))} /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item name="licensePeriod" label="License period" rules={[{ required: true }]}><Select options={periods} /></Form.Item></Col>
          </Row>
          {selectedPeriod === 'custom' && <Form.Item name="customLicenseDays" label="Custom duration (days)" rules={[{ required: true, type: 'number', min: 1, max: 36500 }]}><InputNumber min={1} max={36500} precision={0} style={{ width: '100%' }} /></Form.Item>}
          <Form.List name="machineRequests">
            {(fields, { add, remove }) => <Space direction="vertical" size="small" style={{ width: '100%', marginBottom: 16 }}>
              <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
                <Text strong>Client machine parameters ({machineRequests.length})</Text>
                <Space wrap>
                  <Upload accept="*/*" showUploadList={false} beforeUpload={handleImportInputs} disabled={generatingMachineKey !== null}>
                    <Button icon={<UploadOutlined />} disabled={generatingMachineKey !== null}>Import inputs</Button>
                  </Upload>
                  <Button icon={<PlusOutlined />} disabled={generatingMachineKey !== null} onClick={() => add(emptyMachineRequest())}>Add machine</Button>
                </Space>
              </Space>
              <Text type="secondary">Import any file. TXT, PDF, CSV/TSV, JSON, DOCX, XLSX/XLSM, XML, YAML, HTML, and RTF are supported; other files are best-effort text scanned. Scanned PDFs require OCR.</Text>
              {fields.map(({ key, name }, index) => {
                const generatedLicense = generatedLicenses.find((license) => license.machineFormKey === key);
                const changed = generatedLicense && licenseHasChanges(generatedLicense, name);
                return <Card key={key} size="small" title={`Machine ${index + 1}`} extra={generatedLicense
                  ? <Tag color={changed ? 'orange' : 'green'}>{changed ? 'Changes need regeneration' : 'Generated'}</Tag>
                  : fields.length > 1 && <Button aria-label={`Remove machine ${index + 1}`} icon={<DeleteOutlined />} danger disabled={generatingMachineKey !== null} onClick={() => remove(name)} />}>
                <Row gutter={12}>
                  <Col xs={24} sm={12}><Form.Item name={[name, 'macAddress']} label="MAC address" rules={[{ required: true, whitespace: true }, macRule]}><Input placeholder="00:68:EB:BC:A0:85" /></Form.Item></Col>
                  <Col xs={24} sm={12}><Form.Item name={[name, 'systemUuid']} label="System UUID" rules={[{ required: true, whitespace: true }]}><Input placeholder="System UUID from client" /></Form.Item></Col>
                  <Col xs={24} sm={12}><Form.Item name={[name, 'motherboardSerial']} label="Motherboard serial" rules={[{ required: true, whitespace: true }]}><Input placeholder="Motherboard serial from client" /></Form.Item></Col>
                  <Col xs={24} sm={12}><Form.Item name={[name, 'biosSerial']} label="BIOS serial" rules={[{ required: true, whitespace: true }]}><Input placeholder="BIOS serial from client" /></Form.Item></Col>
                  <Col xs={24}><Form.Item name={[name, 'diskSerial']} label="Disk serial(s)" rules={[{ required: true, whitespace: true }]}><Input placeholder="Disk serial(s) from client" /></Form.Item></Col>
                </Row>
                <Button type="primary" icon={<KeyOutlined />} loading={generatingMachineKey === key} disabled={generatingMachineKey !== null || (generatedLicense && !changed)} onClick={() => handleGenerateMachine(name, key)}>{generatedLicense ? 'Regenerate license key' : 'Generate license key'}</Button>
                {generatedLicense && <Card size="small" title="Generated license" style={{ marginTop: 16 }}>
                  <Space direction="vertical" size="small" style={{ width: '100%' }}>
                    <Text strong>Fingerprint</Text>
                    <Input value={generatedLicense.machineInfo?.fingerprint || generatedLicense.payload?.fingerprint || ''} readOnly />
                    <Text strong>License key</Text>
                    <Input.TextArea value={generatedLicense.licenseKey || ''} readOnly autoSize={{ minRows: 2, maxRows: 5 }} />
                    <Space wrap>
                      <Button icon={<CopyOutlined />} disabled={!generatedLicense.licenseKey || Boolean(changed)} onClick={() => navigator.clipboard.writeText(generatedLicense.licenseKey).then(() => message.success('License key copied')).catch(() => message.error('Could not copy license key'))}>Copy key</Button>
                      <Button icon={<DownloadOutlined />} disabled={!generatedLicense.downloadJson || Boolean(changed)} onClick={() => downloadLicenseText(generatedLicense)}>Download TXT</Button>
                    </Space>
                  </Space>
                </Card>}
              </Card>;
              })}
              <Text type="secondary">The server recomputes the fingerprint from all five hardware values and rejects a client fingerprint that does not match.</Text>
            </Space>}
          </Form.List>
        </Form>
      </Modal>
      <Modal
        title="License details"
        open={detailsOpen}
        onCancel={() => { setDetailsOpen(false); setEditingDetails(false); }}
        footer={null}
        width={820}
        destroyOnClose
      >
        {detailsLoading ? <Spin /> : selectedLicense && <Form form={detailsForm} layout="vertical" onFinish={handleSaveDetails}>
          <Space style={{ width: '100%', justifyContent: 'flex-end', marginBottom: 12 }}>
            {editingDetails ? <>
              <Button onClick={() => { setEditingDetails(false); detailsForm.setFieldsValue({ companyName: selectedLicense.companyName, customerName: selectedLicense.customerName }); }}>Cancel</Button>
              <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={detailsSaving}>Save and regenerate license</Button>
            </> : selectedLicense.canRegenerate && <Button icon={<EditOutlined />} onClick={() => setEditingDetails(true)}>Edit names</Button>}
          </Space>
          {editingDetails ? <Row gutter={16}>
            <Col xs={24} sm={12}><Form.Item name="customerName" label="Customer name" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item name="companyName" label="Company name" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item></Col>
          </Row> : <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} style={{ marginBottom: 16 }}>
            <Descriptions.Item label="Customer">{selectedLicense.customerName || '—'}</Descriptions.Item>
            <Descriptions.Item label="Company">{selectedLicense.companyName || '—'}</Descriptions.Item>
          </Descriptions>}
          {editingDetails && <Text type="secondary">Saving names creates a new signed license and replaces the previous key.</Text>}
          <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} style={{ marginTop: 16 }}>
            <Descriptions.Item label="Generated license ID">{selectedLicense.id || '—'}</Descriptions.Item>
            <Descriptions.Item label="License record ID">{selectedLicense.licenseRecordId || '—'}</Descriptions.Item>
            <Descriptions.Item label="Project ID">{selectedLicense.projectId || '—'}</Descriptions.Item>
            <Descriptions.Item label="Generated by">{selectedLicense.generatedBy || '—'}</Descriptions.Item>
            <Descriptions.Item label="Number of licenses">{selectedLicense.numberOfLicenses ?? selectedLicense.maxActivations ?? 1}</Descriptions.Item>
            <Descriptions.Item label="Project">{selectedLicense.projectName ? `${selectedLicense.projectName}${selectedLicense.projectVersion ? ` v${selectedLicense.projectVersion}` : ''}` : '—'}</Descriptions.Item>
            <Descriptions.Item label="MAC address">{selectedLicense.macAddress || '—'}</Descriptions.Item>
            <Descriptions.Item label="License period">{selectedLicense.licenseDays ? `${selectedLicense.licenseDays} days` : selectedLicense.licensePeriod || selectedLicense.type || 'Lifetime'}</Descriptions.Item>
            <Descriptions.Item label="Status">{selectedLicense.licenseStatus || selectedLicense.status || '—'}</Descriptions.Item>
            <Descriptions.Item label="Starts">{formatDate(selectedLicense.startDate)}</Descriptions.Item>
            <Descriptions.Item label="Expires">{formatDate(selectedLicense.expiryDate)}</Descriptions.Item>
          </Descriptions>
          <Descriptions title="Client machine identity" bordered size="small" column={{ xs: 1, sm: 2 }} style={{ marginTop: 16, marginBottom: 16 }}>
            <Descriptions.Item label="MAC address">{selectedLicense.machineInfo?.macAddress || selectedLicense.macAddress || selectedLicense.payload?.mac_address || '—'}</Descriptions.Item>
            <Descriptions.Item label="System UUID">{selectedLicense.machineInfo?.systemUuid || selectedLicense.payload?.system_uuid || '—'}</Descriptions.Item>
            <Descriptions.Item label="Motherboard serial">{selectedLicense.machineInfo?.motherboardSerial || selectedLicense.payload?.motherboard_serial || '—'}</Descriptions.Item>
            <Descriptions.Item label="BIOS serial">{selectedLicense.machineInfo?.biosSerial || selectedLicense.payload?.bios_serial || '—'}</Descriptions.Item>
            <Descriptions.Item label="Disk serial(s)">{selectedLicense.machineInfo?.diskSerial || selectedLicense.payload?.disk_serial || '—'}</Descriptions.Item>
            <Descriptions.Item label="Fingerprint">{selectedLicense.machineInfo?.fingerprint || selectedLicense.payload?.fingerprint || '—'}</Descriptions.Item>
          </Descriptions>
          <Space style={{ marginBottom: 12 }}>
            <Button icon={<DownloadOutlined />} disabled={!selectedLicense.downloadJson} onClick={() => downloadLicenseText(selectedLicense)}>Download TXT</Button>
          </Space>
          <Row gutter={[10, 10]} className="license-artifact-grid">
            {renderArtifact('License text fields', selectedLicense.downloadJson ? formatLicenseText(selectedLicense.downloadJson) : '')}
            {renderArtifact('Signature', selectedLicense.signature)}
            {renderArtifact('Payload', selectedLicense.payload ? JSON.stringify(selectedLicense.payload) : '')}
          </Row>
        </Form>}
      </Modal>
    </Layout>
  );
};

export default AdminLicenses;
