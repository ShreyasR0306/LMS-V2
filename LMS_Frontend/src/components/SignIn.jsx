import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { App as AntApp, Button, Form, Input, Tooltip } from 'antd';
import { BulbOutlined, LockOutlined, MailOutlined, MoonOutlined, UserOutlined } from '@ant-design/icons';
import { useTheme } from '../context/ThemeContext';
import GradientAsciiBackground from './GradientAsciiBackground';

const SignIn = () => {
  const navigate = useNavigate();
  const { darkMode, toggleTheme } = useTheme();
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const [isRegistering, setIsRegistering] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const startSession = (data) => {
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    navigate('/admin/dashboard');
  };

  const onFinish = async (values) => {
    setIsSubmitting(true);
    try {
      if (isRegistering) {
        const account = { ...values };
        delete account.confirmPassword;
        const response = await axios.post('/api/auth/register', account);
        startSession(response.data);
        message.success('Account created. You are now signed in.');
      } else {
        const response = await axios.post('/api/auth/login', values);
        if (response.data.user.role !== 'admin') {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          message.error('This portal is available to administrators only.');
          return;
        }
        startSession(response.data);
        message.success('Sign in successful.');
      }
    } catch (error) {
      const fallback = isRegistering ? 'Unable to create an account. Check your connection and try again.' : 'Unable to reach the server. Check your connection and try again.';
      message.error(error.response?.data?.message || fallback);
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchMode = () => {
    setIsRegistering((current) => !current);
    form.resetFields();
  };

  return (
    <div className="signin-page min-h-screen flex flex-col justify-center items-center p-4">
      <GradientAsciiBackground />
      <Tooltip title={`Switch to ${darkMode ? 'light' : 'dark'} theme`}>
        <Button className="signin-theme-toggle" aria-label="Toggle color theme" icon={darkMode ? <BulbOutlined /> : <MoonOutlined />} onClick={toggleTheme} />
      </Tooltip>
      <div className="signin-card bg-white p-8 rounded-lg shadow-md w-full max-w-md">
        <h2 className="text-2xl font-bold text-center mb-2">{isRegistering ? 'Create your account' : 'Sign In'}</h2>
        <p className="text-center text-gray-600 mb-6">
          {isRegistering ? 'Register to access License Management System.' : 'Sign in to your License Management System account.'}
        </p>
        <Form
          form={form}
          name="signin"
          onFinish={onFinish}
          layout="vertical"
          requiredMark={false}
        >
          {isRegistering && (
            <Form.Item
              name="name"
              rules={[
                { required: true, whitespace: true, message: 'Please enter your name.' },
                { max: 120, message: 'Name must be 120 characters or fewer.' },
              ]}
            >
              <Input prefix={<UserOutlined />} placeholder="Full name" autoComplete="name" maxLength={120} />
            </Form.Item>
          )}
          <Form.Item
            name="email"
            rules={[
              { required: true, message: 'Please enter your email.' },
              { type: 'email', message: 'Please enter a valid email.' },
              { max: 254, message: 'Email must be 254 characters or fewer.' },
            ]}
          >
            <Input prefix={<MailOutlined />} placeholder="Email" autoComplete="email" maxLength={254} />
          </Form.Item>
          <Form.Item
            name="password"
            rules={[
              { required: true, message: 'Please enter your password.' },
              ...(isRegistering ? [
                { min: 8, message: 'Use at least 8 characters.' },
                { max: 72, message: 'Password must be no more than 72 characters.' },
              ] : []),
            ]}
          >
            <Input.Password prefix={<LockOutlined />} placeholder="Password" autoComplete={isRegistering ? 'new-password' : 'current-password'} maxLength={isRegistering ? 72 : undefined} />
          </Form.Item>
          {isRegistering && (
            <Form.Item
              name="confirmPassword"
              dependencies={['password']}
              rules={[
                { required: true, message: 'Please confirm your password.' },
                ({ getFieldValue }) => ({
                  validator(_, value) {
                    if (!value || getFieldValue('password') === value) return Promise.resolve();
                    return Promise.reject(new Error('The passwords do not match.'));
                  },
                }),
              ]}
            >
              <Input.Password prefix={<LockOutlined />} placeholder="Confirm password" autoComplete="new-password" maxLength={72} />
            </Form.Item>
          )}
          <Form.Item>
            <Button type="primary" htmlType="submit" className="w-full" loading={isSubmitting}>
              {isRegistering ? 'Create account' : 'Sign In'}
            </Button>
          </Form.Item>
        </Form>
        <div className="text-center">
          <span>{isRegistering ? 'Already have an account? ' : 'New to LMS? '}</span>
          <Button type="link" onClick={switchMode} disabled={isSubmitting} className="p-0">
            {isRegistering ? 'Sign in' : 'Create an account'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default SignIn;