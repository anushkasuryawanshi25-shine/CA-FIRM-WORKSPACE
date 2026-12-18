import React from 'react';
import { CheckCircle2, Clock, FileWarning } from 'lucide-react';
import { StatusBadge } from '@/components/ui/Badge';

export function CollectionProgress({ progress, compact = false }) {
  if (!progress) return null;

  const pct = progress.mandatoryCompletionPercentage;
  const hasMandatory = progress.hasMandatoryRequirements;

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-slate-600">
          {hasMandatory ? 'Mandatory Acceptance' : 'Collection Status'}
        </span>
        <span className="font-semibold text-navy tabular-nums">
          {hasMandatory
            ? `${progress.mandatoryAccepted}/${progress.mandatoryRequirements} Accepted (${pct}%)`
            : 'No mandatory requirements'}
        </span>
      </div>

      {hasMandatory && (
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-emerald-600 transition-all duration-200"
            style={{ width: `${pct ?? 0}%` }}
          />
        </div>
      )}

      {!compact && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5 tabular-nums">
          {progress.pendingVerificationCount > 0 && (
            <StatusBadge variant="teal">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {progress.pendingVerificationCount} Pending Verification
            </StatusBadge>
          )}
          {progress.mandatoryCorrectionRequired + progress.optionalCorrectionRequired > 0 && (
            <StatusBadge variant="danger">
              <FileWarning className="h-3 w-3" aria-hidden="true" />
              {progress.mandatoryCorrectionRequired + progress.optionalCorrectionRequired} Correction Required
            </StatusBadge>
          )}
          {progress.readyForExplicitCompletionIndicator && (
            <StatusBadge variant="success">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Mandatory Complete — Ready to Close
            </StatusBadge>
          )}
          {progress.waivedOptionalCount > 0 && (
            <StatusBadge variant="neutral">
              {progress.waivedOptionalCount} Optional Waived at Closure
            </StatusBadge>
          )}
        </div>
      )}
    </div>
  );
}
