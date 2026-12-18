import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { useAuth } from './AuthContext';
import { hasMenu, isAdmin } from './accessPolicy';

function FullPageSpinner() {
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <CircularProgress />
    </Box>
  );
}

export function RequireAuth({ children }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'checking') return <FullPageSpinner />;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return children;
}

export function GuestRoute({ children }) {
  const { status } = useAuth();
  if (status === 'checking') return <FullPageSpinner />;
  if (status === 'authenticated') return <Navigate to="/" replace />;
  return children;
}

export function RequireStaff({ children }) {
  const { status, user } = useAuth();
  if (status === 'checking') return <FullPageSpinner />;
  if (!user || user.perfil === 'RESPONSAVEL') return <Navigate to="/" replace />;
  return children;
}

export function RequireAdmin({ children }) {
  return <RequireMenu adminOnly>{children}</RequireMenu>;
}

export function RequireMenu({ menuId, children, adminOnly = false }) {
  const { status, user } = useAuth();
  if (status === 'checking') return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly ? isAdmin(user) : hasMenu(user, ...[].concat(menuId))) return children;
  return <Navigate to="/" replace state={{ acessoNegado: true }} />;
}
