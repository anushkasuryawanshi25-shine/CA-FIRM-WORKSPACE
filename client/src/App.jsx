import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { WorkspaceShell } from '@/layouts/WorkspaceShell';
import { SystemStatusPage } from '@/features/system/SystemStatusPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30 * 1000,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route path="/" element={<SystemStatusPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <Toaster
        position="top-right"
        offset={{ top: 68, right: 20 }}
        mobileOffset={{ top: 64, right: 12 }}
        richColors
        closeButton
      />
    </QueryClientProvider>
  );
}
