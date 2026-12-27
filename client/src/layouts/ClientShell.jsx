import React from 'react';
import { WorkspaceShell } from './WorkspaceShell';

/**
 * Client portal layout shell reusing the shared WorkspaceShell navigation frame.
 * Role-specific navigation and access remain strictly scoped to the CLIENT role.
 */
export function ClientShell() {
  return <WorkspaceShell />;
}
