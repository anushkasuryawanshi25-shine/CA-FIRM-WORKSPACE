import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, RefreshCw, Server, CheckCircle2, XCircle, Info } from 'lucide-react';
import { toast } from 'sonner';
import { fetchAdminDiagnostics } from '@/api/health.api';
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

  const diagnosticsQuery = useQuery({
    queryKey: ['system', 'diagnostics'],
    queryFn: fetchAdminDiagnostics,
    retry: 1,
  });

  const handleRefresh = async () => {
    const res = await diagnosticsQuery.refetch();
    if (res.isError) {
      toast.error(res.error?.message || 'Failed to fetch system diagnostics');
      return;
    }
    if (res.data?.readiness?.ready) {
      toast.success('Backend API and MySQL database are healthy');
    } else {
      toast.warning(`API reachable, database status: ${res.data?.readiness?.database || 'disconnected'}`);
    }
  };

  const liveness = diagnosticsQuery.data?.liveness;
  const readiness = diagnosticsQuery.data?.readiness;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">
            System Readiness &amp; Diagnostics
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Admin-protected live verification of the Express API server and MySQL database connection.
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
                  Dedicated MySQL 8 database <code className="font-mono text-navy">ca_firm_workspace</code> configured via{' '}
                  <code className="font-mono text-navy">server/.env</code>.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-xs text-slate-600">
                <div className="rounded-md border border-line bg-slate-50 p-3 font-mono text-[11px] text-navy">
                  DATABASE_URL=&quot;mysql://USER:PASSWORD@127.0.0.1:3306/ca_firm_workspace&quot;
                </div>
                <p>
                  Run Prisma CLI commands from inside the <code className="font-mono text-navy">server/</code> directory.
                </p>
              </div>
              <DialogFooter>
                <Button variant="primary" onClick={() => setDiagOpen(false)}>
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button variant="primary" size="md" onClick={handleRefresh} loading={diagnosticsQuery.isFetching}>
            <RefreshCw className="h-4 w-4" />
            Refresh Status
          </Button>
        </div>
      </div>

      {diagnosticsQuery.isLoading ? (
        <LoadingState rows={3} />
      ) : diagnosticsQuery.isError ? (
        <ErrorState
          title="Unable to Load System Diagnostics"
          message={diagnosticsQuery.error?.message || 'Could not reach /api/v1/system/diagnostics'}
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
                  <CardDescription>Endpoint: GET /api/v1/system/diagnostics</CardDescription>
                </div>
                <StatusBadge variant="success" dot>
                  {liveness?.status?.toUpperCase()}
                </StatusBadge>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Service</span>
                  <span className="font-medium text-navy">{liveness?.service}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Environment</span>
                  <span className="font-medium text-navy">{liveness?.environment}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Uptime</span>
                  <span className="font-medium text-navy tabular-nums">{liveness?.uptimeSeconds}s</span>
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
                  <CardDescription>Verified via Prisma SELECT 1</CardDescription>
                </div>
                {readiness?.ready ? (
                  <StatusBadge variant="success" dot>
                    CONNECTED
                  </StatusBadge>
                ) : (
                  <StatusBadge variant="danger" dot>
                    {(readiness?.database || 'DISCONNECTED').toUpperCase()}
                  </StatusBadge>
                )}
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Status</span>
                  <span className="font-medium text-navy">{readiness?.status}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-line">
                  <span className="text-slate-500">Database State</span>
                  <span className="font-medium text-navy">{readiness?.database}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">{readiness?.ready ? 'Query Latency' : 'Diagnostic'}</span>
                  <span className="font-medium text-navy tabular-nums text-right max-w-xs truncate">
                    {readiness?.ready ? `${readiness?.latencyMs} ms` : readiness?.message || 'Unavailable'}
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
                    <TableCell>{liveness?.timestamp}</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-medium text-navy">MySQL Prisma Connection</TableCell>
                    <TableCell>/api/v1/health/ready</TableCell>
                    <TableCell>
                      {readiness?.ready ? (
                        <span className="inline-flex items-center gap-1.5 text-success font-medium">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Connected ({readiness?.latencyMs} ms)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-danger font-medium">
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          {readiness?.database || 'Disconnected'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>{readiness?.timestamp || '—'}</TableCell>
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
