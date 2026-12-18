/**
 * Explicit allowlisted Prisma selections & role-specific DTO formatters for Filings.
 * Strictly omits readinessScore and delayRisk in all Batch 3 DTOs, and redacts all
 * confidential internal fields for CLIENT actors.
 */

export const FILING_INTERNAL_INCLUDE = {
  client: {
    select: {
      id: true,
      clientCode: true,
      legalName: true,
      entityType: true,
      status: true,
    },
  },
  service: {
    select: {
      id: true,
      code: true,
      name: true,
      category: true,
      defaultFrequency: true,
      requiresReceiptFile: true,
      isActive: true,
    },
  },
  checklistTemplate: {
    select: {
      id: true,
      name: true,
      serviceId: true,
      isDefaultForService: true,
      isActive: true,
    },
  },
  assignedStaff: {
    select: {
      id: true,
      userId: true,
      employeeCode: true,
      designation: true,
      department: true,
      isAvailable: true,
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          status: true,
        },
      },
    },
  },
  reviewerAdmin: {
    select: {
      id: true,
      fullName: true,
      email: true,
      status: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
};

export const FILING_HISTORY_INTERNAL_INCLUDE = {
  changedBy: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
};

export function formatHistoryEntryForActor(entry, actorRole) {
  if (actorRole === 'CLIENT') {
    return {
      id: entry.id,
      fromStatus: entry.fromStatus || null,
      toStatus: entry.toStatus,
      createdAt: entry.createdAt,
    };
  }

  return {
    id: entry.id,
    filingId: entry.filingId,
    fromStatus: entry.fromStatus || null,
    toStatus: entry.toStatus,
    reason: entry.reason || null,
    metadata: entry.metadata ?? null,
    createdAt: entry.createdAt,
    changedBy: entry.changedBy
      ? {
          id: entry.changedBy.id,
          fullName: entry.changedBy.fullName,
          email: entry.changedBy.email,
          role: entry.changedBy.role,
        }
      : null,
  };
}

export function formatFilingForActor(
  row,
  actorRole = 'ADMIN',
  { history = undefined, availableTransitions = undefined, documentCollectionSummary = undefined } = {}
) {
  if (actorRole === 'CLIENT') {
    const out = {
      id: row.id,
      clientId: row.clientId,
      serviceId: row.serviceId,
      filingPeriodKey: row.filingPeriodKey,
      periodLabel: row.periodLabel,
      financialYear: row.financialYear,
      status: row.status,
      statutoryDueDate: row.statutoryDueDate,
      filedAt: row.filedAt || null,
      completedAt: row.completedAt || null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      client: row.client
        ? {
            id: row.client.id,
            clientCode: row.client.clientCode,
            legalName: row.client.legalName,
          }
        : null,
      service: row.service
        ? {
            id: row.service.id,
            code: row.service.code,
            name: row.service.name,
            category: row.service.category,
          }
        : null,
    };

    if (Array.isArray(history)) {
      out.statusHistory = history.map((entry) => formatHistoryEntryForActor(entry, 'CLIENT'));
    }
    if (documentCollectionSummary) {
      out.documentCollectionSummary = {
        linkedRequestsCount: documentCollectionSummary.linkedRequestsCount,
        activeRequestsCount: documentCollectionSummary.activeRequestsCount,
        completedRequestsCount: documentCollectionSummary.completedRequestsCount,
        totalRequirements: documentCollectionSummary.totalRequirements,
        mandatoryRequirements: documentCollectionSummary.mandatoryRequirements,
        mandatoryAccepted: documentCollectionSummary.mandatoryAccepted,
        mandatoryOutstanding: documentCollectionSummary.mandatoryOutstanding,
        pendingVerification: documentCollectionSummary.pendingVerification,
        correctionRequired: documentCollectionSummary.correctionRequired,
      };
    }
    return out;
  }

  const out = {
    id: row.id,
    clientId: row.clientId,
    serviceId: row.serviceId,
    clientServiceId: row.clientServiceId,
    checklistTemplateId: row.checklistTemplateId || null,
    assignedStaffId: row.assignedStaffId || null,
    reviewerAdminId: row.reviewerAdminId || null,
    filingPeriodKey: row.filingPeriodKey,
    periodLabel: row.periodLabel,
    financialYear: row.financialYear,
    status: row.status,
    previousActiveStatus: row.previousActiveStatus || null,
    priority: row.priority,
    internalDueDate: row.internalDueDate,
    statutoryDueDate: row.statutoryDueDate,
    isRecurring: Boolean(row.isRecurring),
    filedAt: row.filedAt || null,
    completedAt: row.completedAt || null,
    cancelledAt: row.cancelledAt || null,
    notes: row.notes || null,
    createdById: row.createdById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    client: row.client
      ? {
          id: row.client.id,
          clientCode: row.client.clientCode,
          legalName: row.client.legalName,
          entityType: row.client.entityType,
          status: row.client.status,
        }
      : null,
    service: row.service
      ? {
          id: row.service.id,
          code: row.service.code,
          name: row.service.name,
          category: row.service.category,
          defaultFrequency: row.service.defaultFrequency,
          requiresReceiptFile: Boolean(row.service.requiresReceiptFile),
          isActive: Boolean(row.service.isActive),
        }
      : null,
    checklistTemplate: row.checklistTemplate
      ? {
          id: row.checklistTemplate.id,
          name: row.checklistTemplate.name,
          serviceId: row.checklistTemplate.serviceId || null,
          isDefaultForService: Boolean(row.checklistTemplate.isDefaultForService),
          isActive: Boolean(row.checklistTemplate.isActive),
        }
      : null,
    assignedStaff: row.assignedStaff
      ? {
          id: row.assignedStaff.id,
          userId: row.assignedStaff.userId,
          employeeCode: row.assignedStaff.employeeCode || null,
          designation: row.assignedStaff.designation,
          department: row.assignedStaff.department || null,
          isAvailable: Boolean(row.assignedStaff.isAvailable),
          fullName: row.assignedStaff.user?.fullName || null,
          email: row.assignedStaff.user?.email || null,
          status: row.assignedStaff.user?.status || null,
        }
      : null,
    reviewerAdmin: row.reviewerAdmin
      ? {
          id: row.reviewerAdmin.id,
          fullName: row.reviewerAdmin.fullName,
          email: row.reviewerAdmin.email,
          status: row.reviewerAdmin.status,
        }
      : null,
    createdBy: row.createdBy
      ? {
          id: row.createdBy.id,
          fullName: row.createdBy.fullName,
          email: row.createdBy.email,
          role: row.createdBy.role,
        }
      : null,
  };

  if (Array.isArray(history)) {
    out.statusHistory = history.map((entry) => formatHistoryEntryForActor(entry, actorRole));
  }
  if (Array.isArray(availableTransitions)) {
    out.availableTransitions = availableTransitions;
  }
  if (documentCollectionSummary) {
    out.documentCollectionSummary = documentCollectionSummary;
  }
  return out;
}
