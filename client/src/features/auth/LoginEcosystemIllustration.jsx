import React from 'react';
import { CalendarCheck2, FolderOpen, Lock, ShieldCheck, Users } from 'lucide-react';

const ECOSYSTEM_NODES = [
  {
    id: 'clients',
    label: 'Client Management',
    sublabel: 'Entities & staff mapping',
    icon: Users,
    positionClass: 'top-1 left-0',
    accentClass: 'bg-[#4F46E5]/25 text-[#C7D2FE] border-[#818CF8]/45',
    motionClass: 'nexus-float',
  },
  {
    id: 'documents',
    label: 'Document Management',
    sublabel: 'Requests & versioned vault',
    icon: FolderOpen,
    positionClass: 'top-1 right-0',
    accentClass: 'bg-[#0F766E]/30 text-[#99F6E4] border-[#5EEAD4]/45',
    motionClass: 'nexus-float-alt',
  },
  {
    id: 'filings',
    label: 'Filing Management',
    sublabel: 'Checklists & workflows',
    icon: CalendarCheck2,
    positionClass: 'bottom-1 left-0',
    accentClass: 'bg-[#0F766E]/30 text-[#99F6E4] border-[#5EEAD4]/45',
    motionClass: 'nexus-float-alt',
  },
  {
    id: 'security',
    label: 'Security & Audit',
    sublabel: 'RBAC, CSRF & audit trail',
    icon: Lock,
    positionClass: 'bottom-1 right-0',
    accentClass: 'bg-[#4F46E5]/25 text-[#C7D2FE] border-[#818CF8]/45',
    motionClass: 'nexus-float',
  },
];

/**
 * Custom connected ecosystem diagram illustrating CA Nexus as the central
 * hub connecting client, document, filing, and security workflows.
 * Uses crisp native HTML typography and pure SVG vector paths without backdrop filters.
 */
export function LoginEcosystemIllustration() {
  return (
    <div className="nexus-enter my-3 lg:my-4">
      {/* Desktop / Tablet Vector Constellation */}
      <div className="relative mx-auto hidden w-full max-w-[620px] sm:block">
        {/* Subtle restrained ambient glow strictly behind the central vector hub */}
        <div
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center"
          aria-hidden="true"
        >
          <div className="h-28 w-28 rounded-full bg-indigo-500/15 blur-xl" />
        </div>

        {/* Crisp Vector Connector Network */}
        <svg
          viewBox="0 0 600 214"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          shapeRendering="geometricPrecision"
          className="relative z-0 block h-auto w-full select-none"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="caNexusHubGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.28" />
              <stop offset="65%" stopColor="#0F766E" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#111827" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="caNexusPathIndigo" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#A5B4FC" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#6366F1" stopOpacity="0.65" />
            </linearGradient>
            <linearGradient id="caNexusPathTeal" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#5EEAD4" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#6366F1" stopOpacity="0.65" />
            </linearGradient>
          </defs>

          {/* Subtle radial hub aura + orbital rings */}
          <circle cx="300" cy="107" r="92" fill="url(#caNexusHubGlow)" />
          <circle cx="300" cy="107" r="82" stroke="#475569" strokeWidth="1.25" strokeDasharray="3 5" opacity="0.65" />
          <circle cx="300" cy="107" r="54" stroke="#6366F1" strokeWidth="1.25" opacity="0.45" />

          {/* Crisp structural connector paths */}
          <path d="M 145 36 C 222 36, 240 84, 300 107" stroke="#475569" strokeWidth="1.75" />
          <path d="M 455 36 C 378 36, 360 84, 300 107" stroke="#475569" strokeWidth="1.75" />
          <path d="M 145 178 C 222 178, 240 130, 300 107" stroke="#475569" strokeWidth="1.75" />
          <path d="M 455 178 C 378 178, 360 130, 300 107" stroke="#475569" strokeWidth="1.75" />

          {/* High-visibility animated dotted flow overlay */}
          <path
            d="M 145 36 C 222 36, 240 84, 300 107"
            stroke="url(#caNexusPathIndigo)"
            strokeWidth="2"
            strokeDasharray="4 6"
            className="nexus-dash"
          />
          <path
            d="M 455 36 C 378 36, 360 84, 300 107"
            stroke="url(#caNexusPathTeal)"
            strokeWidth="2"
            strokeDasharray="4 6"
            className="nexus-dash"
          />
          <path
            d="M 145 178 C 222 178, 240 130, 300 107"
            stroke="url(#caNexusPathTeal)"
            strokeWidth="2"
            strokeDasharray="4 6"
            className="nexus-dash"
          />
          <path
            d="M 455 178 C 378 178, 360 130, 300 107"
            stroke="url(#caNexusPathIndigo)"
            strokeWidth="2"
            strokeDasharray="4 6"
            className="nexus-dash"
          />

          {/* Crisp connection terminal points */}
          <g className="nexus-pulse">
            <circle cx="223" cy="65" r="6.5" fill="#4F46E5" opacity="0.28" />
            <circle cx="223" cy="65" r="3.75" fill="#A5B4FC" />
          </g>
          <g className="nexus-pulse">
            <circle cx="377" cy="65" r="6.5" fill="#0F766E" opacity="0.32" />
            <circle cx="377" cy="65" r="3.75" fill="#5EEAD4" />
          </g>
          <g className="nexus-pulse">
            <circle cx="223" cy="149" r="6.5" fill="#0F766E" opacity="0.32" />
            <circle cx="223" cy="149" r="3.75" fill="#5EEAD4" />
          </g>
          <g className="nexus-pulse">
            <circle cx="377" cy="149" r="6.5" fill="#4F46E5" opacity="0.28" />
            <circle cx="377" cy="149" r="3.75" fill="#A5B4FC" />
          </g>
        </svg>

        {/* Central CA Nexus Platform Hub — centered via flex to prevent subpixel transform blur */}
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="flex items-center gap-3 rounded-xl border border-[#6366F1]/80 bg-[#1E293B] px-4 py-2.5 shadow-[0_8px_24px_-4px_rgba(79,70,229,0.45)]">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#4F46E5] text-white shadow-sm">
              <ShieldCheck className="h-[18px] w-[18px]" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <p className="font-display text-[15px] font-bold tracking-tight text-white whitespace-nowrap">
                CA Nexus
              </p>
              <p className="text-[13px] font-medium text-[#E2E8F0] whitespace-nowrap">
                Unified Core
              </p>
            </div>
          </div>
        </div>

        {/* Four Connected Ecosystem Node Cards — sharp opaque cards with crisp borders & typography */}
        {ECOSYSTEM_NODES.map((node) => {
          const Icon = node.icon;
          return (
            <div
              key={node.id}
              className={`absolute ${node.positionClass} z-10 w-[42.5%] ${node.motionClass}`}
            >
              <div className="flex items-center gap-2.5 rounded-xl border border-[#475569] bg-[#1A2438] px-3.5 py-2 shadow-[0_6px_18px_rgba(2,6,23,0.45)]">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${node.accentClass}`}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-white leading-snug">
                    {node.label}
                  </p>
                  <p className="text-[13px] text-[#CBD5E1] leading-snug">
                    {node.sublabel}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Compact Mobile Connected Nodes */}
      <div className="grid grid-cols-2 gap-2.5 sm:hidden">
        {ECOSYSTEM_NODES.map((node) => {
          const Icon = node.icon;
          return (
            <div
              key={node.id}
              className="flex items-start gap-2.5 rounded-lg border border-[#475569] bg-[#1A2438] px-3 py-2.5"
            >
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${node.accentClass}`}
              >
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white leading-tight">{node.label}</p>
                <p className="mt-0.5 text-xs text-[#CBD5E1] leading-snug">{node.sublabel}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
