import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, RefreshCw, Server, CheckCircle2, XCircle, Info } from 'lucide-react';
import { toast } from 'sonner';
import { fetchHealth, fetchReadiness } from '@/api/health.api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/Dialog';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';

export function SystemStatusPage() {
  const [diagOpen, setDiagOpen] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['system', 'health'],
    queryFn: fetchHealth,
    retry: 1,
  });

  const readinessQuery = useQuery({
    queryKey: ['system', 'readiness'],
    queryFn: fetchReadiness,
    retry: 1,
  });

  const handleRefresh = async () => {
    const [h, r] = await Promise.all([healthQuery.refetch(), readinessQuery.refetch()]);
    if (h.isError || r.isError) {
      toast.error('Failed to reach backend API');
      return;
    }
    if (r.data?.ready) {
      toast.success('Backend API and MySQL database are healthy');
    } else {
      toast.warning(`API reachable, database status: ${r.data?.database || 'disconnected'}`);
    }
  };

  const isLoading = healthQuery.isLoading || readinessQuery.isLoading;
  const isFetching = healthQuery.isFetching || readinessQuery.isFetching;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">
            System Readiness &amp; Diagnostics
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Live verification of the Express API server and dedicated MySQL database connection.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Dialog open={diagOpen} onOpenChange={setDiagOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="md">
                <Info className="h-4 w-4 text-slate-500" />
                Database Setup Guide
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Database Connection Configuration</DialogTitle>
                <DialogDescription>
                  Configure a dedicated MySQL 8 database named <code className="font-mono text-navy">ca_firm_workspace</code> in{' '}
                  <code className="font-mono text-navy">server/.env</code>.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-xs text-slate-600">
                <div className="rounded-md border border-line bg-slate-50 p-3 font-mono text-[11px] text-navy">
                  DATABASE_URL=&quot;mysql://USER:PASSWORD@127.0.0.1:3306/ca_firm_workspace&quot;
                </div>
                <p>
                  Run <code className="font-mono text-navy">npm --prefix server run prisma:migrate</code> once MySQL is running and
                  credentials are configured.
                </p>
              </div>
              <DialogFooter>
                <Button variant="primary" onClick={() => setDiagOpen(false)}>
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button variant="primary" size="md" onClick={handleRefresh} loading={isFetching}>
            <RefreshCw className="h-4 w-4" />
            Refresh Status
          </Button>
        </div>
      </div>

      {isLoading ? (
        <LoadingState rows={3} />
      ) : healthQuery.isError ? (
        <ErrorState
          title="Backend API Unreachable"
          message={healthQuery.error?.message || 'Could not reach /api/v1/health'}
          onRetry={handleRefresh}
        />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-primary" aria-hidden="true" />
                    API Liveness
                  </CardTitle>
                  <CardDescription>Endpoint: GET /api/v1/health</CardDescription>
                </div>
                <StatusBadge variant="success" dot>
                  {healthQuery.data?.status?.toUpperCase()}
                </StatusBadge>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Service</span>
                  <span className="font-medium text-navy">{healthQuery.data?.service}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Environment</span>
                  <span className="font-medium text-navy">{healthQuery.data?.environment}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Uptime</span>
                  <span className="font-medium text-navy tabular-nums">{healthQuery.data?.uptimeSeconds}s</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Database className="h-4 w-4 text-teal" aria-hidden="true" />
                    MySQL Readiness
                  </CardTitle>
                  <CardDescription>Endpoint: GET /api/v1/health/ready</CardDescription>
                </div>
                {readinessQuery.data?.ready ? (
                  <StatusBadge variant="success" dot>
                    CONNECTED
                  </StatusBadge>
                ) : (
                  <StatusBadge variant="danger" dot>
                    {(readinessQuery.data?.database || 'DISCONNECTED').toUpperCase()}
                  </StatusBadge>
                )}
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Status</span>
                  <span className="font-medium text-navy">{readinessQuery.data?.status}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Database State</span>
                  <span className="font-medium text-navy">{readinessQuery.data?.database}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">
                    {readinessQuery.data?.ready ? 'Query Latency' : 'Diagnostic'}
                  </span>
                  <span className="font-medium text-navy tabular-nums text-right max-w-xs truncate">
                    {readinessQuery.data?.ready
                      ? `${readinessQuery.data?.latencyMs} ms`
                      : readinessQuery.data?.message || 'Unavailable'}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Live Foundation Checks</CardTitle>
                <CardDescription>Real-time probes executed by this session</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table className="border-0 rounded-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Check</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Observed Timestamp</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="font-medium text-navy">Express API Server</TableCell>
                    <TableCell>/api/v1/health</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 text-success font-medium">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Responding
                      </span>
                    </TableCell>
                    <TableCell>{healthQuery.data?.timestamp}</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-medium text-navy">MySQL Prisma Connection</TableCell>
                    <TableCell>/api/v1/health/ready</TableCell>
                    <TableCell>
                      {readinessQuery.data?.ready ? (
                        <span className="inline-flex items-center gap-1.5 text-success font-medium">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Connected ({readinessQuery.data?.latencyMs} ms)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-danger font-medium">
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          {readinessQuery.data?.database || 'Disconnected'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>{readinessQuery.data?.timestamp || '—'}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
