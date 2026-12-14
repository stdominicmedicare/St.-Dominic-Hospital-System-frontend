/**
 * Admin / flagged-user 2-step verification — Supabase TOTP enroll + challenge.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { supabase } from '../services/supabase';
import { useAuthContext } from '../auth/AuthContext';
import { ROLE_ROUTES } from '../utils/constants';
import { Button, Card, Input } from '../components/common';
import { apiGet } from '../services/api';

export default function MfaChallenge() {
  const { profile, refreshProfile, signOut, user } = useAuthContext();
  const navigate = useNavigate();
  const [phase, setPhase] = useState('loading'); // loading | enroll | challenge | done
  const [factorId, setFactorId] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  const goHome = useCallback(() => {
    const path = ROLE_ROUTES[profile?.role] || '/hms';
    navigate(path, { replace: true });
  }, [navigate, profile?.role]);

  const startChallenge = useCallback(async (fid) => {
    const { data, error: chErr } = await supabase.auth.mfa.challenge({ factorId: fid });
    if (chErr) throw chErr;
    setFactorId(fid);
    setChallengeId(data.id);
    setQr('');
    setSecret('');
    setPhase('challenge');
  }, []);

  const startEnroll = useCallback(async () => {
    const { data: enrolled, error: enErr } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Authenticator',
    });
    if (enErr) throw enErr;
    setFactorId(enrolled.id);
    setQr(enrolled.totp?.qr_code || '');
    setSecret(enrolled.totp?.secret || '');
    const { data: ch, error: chErr } = await supabase.auth.mfa.challenge({
      factorId: enrolled.id,
    });
    if (chErr) throw chErr;
    setChallengeId(ch.id);
    setCode('');
    setPhase('enroll');
  }, []);

  /** Remove existing TOTP factors and show a fresh QR (lost authenticator). */
  const resetAuthenticator = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const { data: factors, error: listErr } = await supabase.auth.mfa.listFactors();
      if (listErr) throw listErr;
      const all = [
        ...(factors?.totp || []),
        ...(factors?.all || []).filter((f) => f.factor_type === 'totp'),
      ];
      const seen = new Set();
      for (const f of all) {
        if (!f?.id || seen.has(f.id)) continue;
        seen.add(f.id);
        const { error: uErr } = await supabase.auth.mfa.unenroll({ factorId: f.id });
        if (uErr) console.warn('[mfa] unenroll', f.id, uErr.message);
      }
      await startEnroll();
    } catch (err) {
      setError(err.message || 'Could not reset authenticator');
    } finally {
      setBusy(false);
    }
  }, [startEnroll]);

  const bootstrap = useCallback(async () => {
    setError('');
    setPhase('loading');
    try {
      const status = await apiGet('/api/auth/mfa/status').catch(() => null);
      setStatusNote(status?.note || '');
      if (status && status.provider_configured === false) {
        setError(
          status.note ||
            'MFA provider not configured. Set ENABLE_SUPABASE_MFA=true after enabling TOTP in Supabase.'
        );
        setPhase('challenge');
        return;
      }
      if (status?.mfa_ok || status?.aal === 'aal2') {
        goHome();
        return;
      }

      const { data: factors, error: listErr } = await supabase.auth.mfa.listFactors();
      if (listErr) throw listErr;
      const verified = (factors?.totp || []).find((f) => f.status === 'verified');
      if (verified) {
        // Already enrolled earlier — challenge only (no QR). Use "Set up again" if lost app.
        await startChallenge(verified.id);
        return;
      }

      await startEnroll();
    } catch (err) {
      setError(err.message || 'Could not start 2-step verification');
      setPhase('challenge');
    }
  }, [goHome, startChallenge, startEnroll]);

  useEffect(() => {
    if (!user) {
      navigate('/login', { replace: true });
      return;
    }
    bootstrap();
  }, [user, bootstrap, navigate]);

  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { data, error: vErr } = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: code.trim(),
      });
      if (vErr) throw vErr;
      if (data?.access_token) {
        await supabase.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });
      }
      await refreshProfile?.();
      setPhase('done');
      goHome();
    } catch (err) {
      setError(err.message || 'Invalid code');
      // New challenge after failed attempt when already enrolled
      if (phase === 'challenge' && factorId) {
        try {
          await startChallenge(factorId);
        } catch {
          /* ignore */
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center p-4"
      style={{
        background: `linear-gradient(to right, var(--color-bg-gradient-start), var(--color-bg-gradient-end))`,
      }}
    >
      <Card className="w-full max-w-md space-y-4">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 rounded-full bg-primary p-3 text-white">
            <ShieldCheck className="h-8 w-8" />
          </div>
          <h1 className="text-xl font-bold text-text-primary">2-step verification</h1>
          <p className="mt-1 text-sm text-text-secondary">
            {phase === 'enroll'
              ? 'Scan this QR code with your authenticator app, then enter the 6-digit code.'
              : 'Enter the 6-digit code from your authenticator app.'}
          </p>
        </div>

        {phase === 'loading' ? (
          <p className="text-center text-sm text-text-secondary">Preparing verification…</p>
        ) : null}

        {phase === 'enroll' && qr ? (
          <div className="flex flex-col items-center gap-2">
            {/* qr_code from Supabase is often an SVG data URI or raw SVG */}
            {String(qr).startsWith('data:') || String(qr).startsWith('<svg') ? (
              <img
                src={String(qr).startsWith('<svg') ? `data:image/svg+xml;utf8,${encodeURIComponent(qr)}` : qr}
                alt="Authenticator QR code"
                className="h-48 w-48 rounded border border-border bg-white p-2"
              />
            ) : (
              <pre className="max-w-full overflow-x-auto rounded bg-background-light p-2 text-xs">{qr}</pre>
            )}
            {secret ? (
              <p className="text-xs text-text-secondary">
                Manual secret: <code className="font-mono">{secret}</code>
              </p>
            ) : null}
          </div>
        ) : null}

        {(phase === 'enroll' || phase === 'challenge') && factorId && challengeId ? (
          <form onSubmit={handleVerify} className="space-y-3">
            <Input
              label="Authentication code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="123456"
              required
            />
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            {statusNote && !error ? (
              <p className="text-xs text-text-secondary">{statusNote}</p>
            ) : null}
            <Button type="submit" className="w-full" disabled={busy || code.length < 6}>
              {busy ? 'Verifying…' : 'Verify and continue'}
            </Button>
          </form>
        ) : null}

        {error && phase !== 'enroll' && !challengeId ? (
          <p className="text-sm text-red-600">{error}</p>
        ) : null}

        {phase === 'challenge' ? (
          <button
            type="button"
            className="w-full text-sm text-primary underline disabled:opacity-50"
            disabled={busy}
            onClick={resetAuthenticator}
          >
            Lost authenticator? Set up again (show QR)
          </button>
        ) : null}

        <button
          type="button"
          className="w-full text-sm text-text-secondary underline"
          onClick={() => signOut?.()}
        >
          Sign out
        </button>
      </Card>
    </div>
  );
}
