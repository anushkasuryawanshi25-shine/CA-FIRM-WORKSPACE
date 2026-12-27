import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { ROLE_DEFAULT_HOME } from '@/lib/redirects';
import { Button } from '@/components/ui/Button';

export function UnauthorizedPage() {
  const { user } = useAuth();
  const homePath = user ? ROLE_DEFAULT_HOME[user.role] || '/login' : '/login';

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-xl border border-line bg-surface p-8 text-center shadow-card">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-2xl font-bold text-navy">Access Restricted</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-secondary">
          Your current account role does not have permission to view this section.
        </p>
        <div className="mt-6 flex justify-center">
          <Button asChild variant="primary">
            <Link to={homePath}>Return to Workspace</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
