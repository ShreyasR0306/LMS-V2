import { useState, useEffect } from 'react';
import { Button, Card, Col, Empty, Modal, Form, Input, InputNumber, message, Row, Typography, Space } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, PlusCircleOutlined, MinusCircleOutlined, ShoppingOutlined } from '@ant-design/icons';
import Layout from './Layout';
import axios from 'axios';

const { Title } = Typography;
const { Text, Paragraph } = Typography;
const { TextArea } = Input;
const projectIdOf = (project) => project?._id || project?.id;

const AdminProducts = () => {
  const [products, setProducts] = useState([]);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [form] = Form.useForm();
  const [editingProductId, setEditingProductId] = useState(null);
  const [editingProject, setEditingProject] = useState(null);

  useEffect(() => {
    fetchProducts();
  }, []);

  const fetchProducts = async () => {
    try {
      const response = await axios.get('api/products', {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      setProducts(response.data);
    } catch {
      message.error('Failed to fetch products');
    }
  };

  const showModal = (product = null) => {
    if (product) {
      form.setFieldsValue({ ...product, features: Array.isArray(product.features) ? product.features.join(', ') : product.features });
      setEditingProductId(projectIdOf(product));
      setEditingProject(product);
    } else {
      form.resetFields();
      setEditingProductId(null);
      setEditingProject(null);
    }
    setIsModalVisible(true);
  };

  const handleCancel = () => {
    setIsModalVisible(false);
    form.resetFields();
    setEditingProductId(null);
    setEditingProject(null);
  };

  const handleSubmit = async (values) => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        message.error('You are not authenticated. Please log in.');
        return;
      }

      const config = {
        headers: { Authorization: `Bearer ${token}` }
      };

      // Ensure licenseTypes is an array of objects
      const formattedValues = {
        ...values,
        licenseTypes: values.licenseTypes || []
      };

      if (editingProductId) {
        const { data } = await axios.put(`api/products/${editingProductId}`, formattedValues, config);
        message.success(data.versionCopyCreated ? 'New project version created; the original project was kept' : 'Project updated successfully');
      } else {
        await axios.post('api/products', formattedValues, config);
        message.success('Project created successfully');
      }
      setIsModalVisible(false);
      fetchProducts();
    } catch (error) {
      console.error('Error details:', error.response);
      if (error.response && error.response.status === 403) {
        message.error('You do not have permission to perform this action.');
      } else {
        message.error(error.response?.data?.message || error.message || 'Failed to save project');
      }
    }
  };

  const handleDelete = async (id) => {
    if (!id) {
      message.error('This project has no ID. Refresh the project list and try again.');
      return;
    }
    try {
      await axios.delete(`api/products/${id}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      message.success('Project deleted successfully');
      fetchProducts();
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to delete project');
    }
  };

  return (
    <Layout>
      <div className="products-heading">
        <div><Title level={2}>Projects</Title><Text type="secondary">Manage project names, versions, and license offerings</Text></div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => showModal()}>Add project</Button>
      </div>
      {products.length ? <Row gutter={[18, 18]} className="product-grid">{products.map((product) => <Col xs={24} sm={12} xl={8} key={projectIdOf(product)}>
        <Card className="product-card" hoverable>
          <div className="product-card-top"><span className="product-mark"><ShoppingOutlined /></span><Text type="secondary">v{product.version || '1.0'}</Text></div>
          <Title level={4}>{product.name}</Title>
          <Paragraph className="product-description" type="secondary">{product.description || 'No description provided.'}</Paragraph>
          <div className="product-card-bottom"><Space>
            <Button aria-label={`Edit ${product.name}`} icon={<EditOutlined />} onClick={() => showModal(product)} />
            <Button aria-label={`Delete ${product.name}`} icon={<DeleteOutlined />} onClick={() => handleDelete(projectIdOf(product))} danger />
          </Space></div>
        </Card>
      </Col>)}</Row> : <Card><Empty description="No projects yet"><Button type="primary" icon={<PlusOutlined />} onClick={() => showModal()}>Add project</Button></Empty></Card>}
      <Modal
        title={editingProductId ? `Edit Project${editingProject?.version ? ` v${editingProject.version}` : ''}` : "Add New Project"}
        visible={isModalVisible}
        onCancel={handleCancel}
        footer={null}
        width={800}
      >
        <Form form={form} onFinish={handleSubmit} layout="vertical">
          <Form.Item name="name" label="Name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="description" label="Description" rules={[{ required: true }]}>
            <TextArea rows={4} />
          </Form.Item>
          <Form.Item name="version" label="Version" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          {editingProductId && <Text type="secondary">Changing only the version creates a separate project version. Other edits update this project.</Text>}
          <Form.Item name="features" label="Features (comma-separated)">
            <TextArea rows={2} />
          </Form.Item>
          <Form.Item name="systemRequirements" label="System Requirements">
            <TextArea rows={2} />
          </Form.Item>
          <Form.Item name="downloadUrl" label="Download URL">
            <Input />
          </Form.Item>
          <Form.Item name="documentationUrl" label="Documentation URL">
            <Input />
          </Form.Item>
          <Form.List name="licenseTypes">
            {(fields, { add, remove }) => (
              <>
                {fields.map(({ key, name, ...restField }) => (
                  <Space key={key} style={{ display: 'flex', marginBottom: 8 }} align="baseline">
                    <Form.Item
                      {...restField}
                      name={[name, 'type']}
                      rules={[{ required: true, message: 'Missing type' }]}
                    >
                      <Input placeholder="License Type" />
                    </Form.Item>
                    <Form.Item
                      {...restField}
                      name={[name, 'duration']}
                      rules={[{ required: true, message: 'Missing duration' }]}
                    >
                      <InputNumber placeholder="Duration (days)" min={0} />
                    </Form.Item>
                    <MinusCircleOutlined onClick={() => remove(name)} />
                  </Space>
                ))}
                <Form.Item>
                  <Button 
                    type="dashed" 
                    onClick={() => add()} 
                    block 
                    icon={<PlusCircleOutlined />}
                    disabled={fields.length >= 5} // Limit to 5 license types
                  >
                    Add License Type
                  </Button>
                </Form.Item>
              </>
            )}
          </Form.List>
          <Form.Item name="licenseAgreement" label="License Agreement" rules={[{ required: true }]}>
            <TextArea rows={4} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">
              {editingProductId ? "Save Project" : "Add Project"}
            </Button>
          </Form.Item>
        </Form>
      </Modal>
    </Layout>
  );
}

export default AdminProducts;