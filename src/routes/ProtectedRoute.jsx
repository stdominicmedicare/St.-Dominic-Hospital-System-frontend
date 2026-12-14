/**
 * Wraps routes that require authentication.
 * Enforces password expiry + MFA (aal2) redirects.
 */
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthContext } from '../auth/AuthContext';

export default function ProtectedRoute({ children }) {
  const { isAuthenticated, loading, profile } = useAuthContext();
  const location = useLocation();
  const onChangePassword = location.pathname === '/change-password';
  const onMfa = location.pathname === '/mfa';

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background-light">
        <p className="text-text-secondary">Loading...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (profile?.password_expired && !onChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  // Soft UX gate: always send MFA-required users to /mfa until profile.mfa_ok.
  // Hard API gate still depends on ENABLE_MFA_ENFORCEMENT on the backend.
  if (profile?.mfa_required && profile?.mfa_ok === false && !onMfa && !onChangePassword) {
    return <Navigate to="/mfa" replace />;
  }

  return children;
}
