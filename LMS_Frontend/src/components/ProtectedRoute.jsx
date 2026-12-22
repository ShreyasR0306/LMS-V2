import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import PropTypes from 'prop-types';

const ProtectedRoute = ({ children, allowedRoles }) => {
  useEffect(() => {
    const enforceSession = () => {
      if (!localStorage.getItem('token')) window.location.replace('/signin');
    };
    window.addEventListener('pageshow', enforceSession);
    window.addEventListener('popstate', enforceSession);
    return () => {
      window.removeEventListener('pageshow', enforceSession);
      window.removeEventListener('popstate', enforceSession);
    };
  }, []);
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('user'));
  } catch {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
  }
  const token = localStorage.getItem('token');

  if (!token || !user) {
    return <Navigate to="/signin" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children;
};

ProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired,
  allowedRoles: PropTypes.arrayOf(PropTypes.string),
};

export default ProtectedRoute;