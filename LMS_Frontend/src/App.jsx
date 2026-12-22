import { useEffect, useState } from 'react';
import { BrowserRouter as Router, Navigate, Route, Routes } from 'react-router-dom';
import { App as AntApp, ConfigProvider, theme } from 'antd';
import axios from 'axios';
import LandingPage from './components/LandingPage';
import SignIn from './components/SignIn';
import AdminDashboard from './components/AdminDashboard';
import AdminProducts from './components/AdminProducts';
import AdminLicenses from './components/AdminLicenses';
import AdminAnalytics from './components/AdminAnalytics';
import ProtectedRoute from './components/ProtectedRoute';
import { ThemeContext } from './context/ThemeContext';

// Set the base URL for all axios requests
axios.defaults.baseURL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:5000';

axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !error.config?.url?.includes('/api/auth/login')) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.assign('/signin');
    }
    return Promise.reject(error);
  }
);

function App() {
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('slm-theme') === 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    localStorage.setItem('slm-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  return (
    <ThemeContext.Provider value={{ darkMode, toggleTheme: () => setDarkMode((current) => !current) }}>
    <ConfigProvider theme={{
      algorithm: darkMode ? theme.darkAlgorithm : theme.defaultAlgorithm,
      token: { colorPrimary: '#2864dc', colorBgLayout: darkMode ? '#111821' : '#f2f5f9', borderRadius: 8 },
    }}>
      <AntApp>
        <Router>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/signin" element={<SignIn />} />
            <Route path="/admin/dashboard" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />
            <Route path="/admin/products" element={<ProtectedRoute allowedRoles={['admin']}><AdminProducts /></ProtectedRoute>} />
            <Route path="/admin/licenses" element={<ProtectedRoute allowedRoles={['admin']}><AdminLicenses /></ProtectedRoute>} />
            <Route path="/admin/analytics" element={<ProtectedRoute allowedRoles={['admin']}><AdminAnalytics /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/signin" replace />} />
          </Routes>
        </Router>
      </AntApp>
    </ConfigProvider>
    </ThemeContext.Provider>
  );
}

export default App;
