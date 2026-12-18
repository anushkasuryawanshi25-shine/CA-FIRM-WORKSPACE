import { describe, expect, it } from 'vitest';
import {
  addRequestItemSchema,
  cancelDocumentRequestSchema,
  createDocumentRequestSchema,
  deleteRequestItemSchema,
  reassignDocumentRequestSchema,
  reorderRequestItemsSchema,
  updateDocumentRequestSchema,
  updateRequestItemSchema,
} from '../../src/modules/documentRequests/documentRequests.validation.js';
import {
  computeCollectionProgress,
  deriveSynchronizedDocumentRequestStatus,
  validateExplicitCollectionCompletion,
} from '../../src/modules/documentRequests/documentRequests.status.js';
import {
  computeDocumentRequestPermissions,
  computeItemsSummary,
  formatDocumentRequestForActor,
} from '../../src/modules/documentRequests/documentRequests.dto.js';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';

describe('Phase 4A Document Requests Validation & DTO Unit Tests', () => {
  it('validates clean CLIENT_GENERAL creation and rejects missing mandatory item, duplicate titles, bad formats, and size > 15MB', () => {
    const valid = createDocumentRequestSchema.body.safeParse({
      clientId: UUID_1,
      title: 'Annual Audit KYC Packet',
      instructions: 'Upload scanned PDF copies.',
      dueDate: '2027-02-15',
      items: [
        {
          title: 'PAN Card Copy',
          isMandatory: true,
          acceptedFormats: '.pdf, JPG',
          maxFileSizeMb: 5,
          dueDate: '2027-02-10',
        },
        {
          title: 'Bank Statement',
          isMandatory: false,
        },
      ],
    });
    expect(valid.success).toBe(true);
    expect(valid.data.items[0].acceptedFormats).toBe('pdf,jpg');

    const noMandatory = createDocumentRequestSchema.body.safeParse({
      clientId: UUID_1,
      title: 'Invalid Optional Only',
      items: [{ title: 'Optional Doc', isMandatory: false }],
    });
    expect(noMandatory.success).toBe(false);

    const dupTitles = createDocumentRequestSchema.body.safeParse({
      clientId: UUID_1,
      title: 'Dup Titles',
      items: [
        { title: 'PAN   Card', isMandatory: true },
        { title: 'pan card', isMandatory: false },
      ],
    });
    expect(dupTitles.success).toBe(false);

    const badExt = createDocumentRequestSchema.body.safeParse({
      clientId: UUID_1,
      title: 'Unsafe Ext',
      items: [{ title: 'Script', isMandatory: true, acceptedFormats: 'pdf,exe' }],
    });
    expect(badExt.success).toBe(false);

    const tooLarge = createDocumentRequestSchema.body.safeParse({
      clientId: UUID_1,
      title: 'Too Large',
      items: [{ title: 'Big File', isMandatory: true, maxFileSizeMb: 20 }],
    });
    expect(tooLarge.success).toBe(false);

    const badItemDue = createDocumentRequestSchema.body.safeParse({
      clientId: UUID_1,
      title: 'Item After Parent',
      dueDate: '2027-02-10',
      items: [{ title: 'PAN', isMandatory: true, dueDate: '2027-02-12' }],
    });
    expect(badItemDue.success).toBe(false);

    const fakeStatus = createDocumentRequestSchema.body.safeParse({
      clientId: UUID_1,
      title: 'With Status',
      status: 'COMPLETED',
      items: [{ title: 'PAN', isMandatory: true }],
    });
    expect(fakeStatus.success).toBe(false);
  });

  it('enforces strict metadata, item, delete, reorder, cancel, and reassign schemas', () => {
    expect(
      updateDocumentRequestSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
        title: 'Updated Title',
      }).success
    ).toBe(true);

    expect(
      updateDocumentRequestSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
        assignedStaffId: UUID_2,
      }).success
    ).toBe(false);

    expect(
      addRequestItemSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
        title: 'GSTR-2B Reconciliation',
      }).success
    ).toBe(true);

    expect(
      updateRequestItemSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
        maxFileSizeMb: 10,
      }).success
    ).toBe(true);

    expect(
      deleteRequestItemSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
      }).success
    ).toBe(true);

    expect(
      reorderRequestItemsSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
        itemIds: [UUID_1, UUID_1],
      }).success
    ).toBe(false);

    expect(
      cancelDocumentRequestSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
        reason: 'abc',
      }).success
    ).toBe(false);

    expect(
      reassignDocumentRequestSchema.body.safeParse({
        expectedUpdatedAt: '2027-01-01T00:00:00.000Z',
        assignedStaffId: UUID_3,
        reason: 'Staff on leave until next month',
      }).success
    ).toBe(true);
  });

  it('computes requirement overdue inheritance and redacts internal fields for CLIENT DTOs', () => {
    const todayUtc = new Date('2027-03-10T00:00:00.000Z');
    const summary = computeItemsSummary(
      [
        { isMandatory: true, status: 'REQUESTED', dueDate: null },
        { isMandatory: false, status: 'REQUESTED', dueDate: new Date('2027-03-12T00:00:00.000Z') },
      ],
      'OPEN',
      new Date('2027-03-05T00:00:00.000Z'),
      todayUtc
    );
    expect(summary).toMatchObject({
      total: 2,
      mandatory: 1,
      optional: 1,
      requested: 2,
      overdue: 1,
    });

    const record = {
      id: UUID_1,
      clientId: UUID_2,
      filingId: UUID_3,
      assignedStaffId: UUID_4,
      checklistTemplateId: UUID_2,
      createdById: UUID_1,
      title: 'GSTR-3B Supporting Records',
      instructions: 'Upload PDF.',
      dueDate: new Date('2027-03-20T00:00:00.000Z'),
      status: 'OPEN',
      cancelledAt: null,
      createdAt: new Date('2027-03-01T00:00:00.000Z'),
      updatedAt: new Date('2027-03-01T00:00:00.000Z'),
      client: {
        id: UUID_2,
        clientCode: 'CA-001',
        legalName: 'Alpha Traders',
        status: 'ACTIVE',
        assignments: [
          { staffProfileId: UUID_4, staffProfile: { id: UUID_4, userId: UUID_1, user: { status: 'ACTIVE' } } },
        ],
      },
      filing: {
        id: UUID_3,
        filingPeriodKey: '2027-02',
        periodLabel: 'Feb 2027',
        financialYear: 'FY 2026-27',
        status: 'AWAITING_DOCUMENTS',
        assignedStaffId: UUID_4,
        statutoryDueDate: new Date('2027-03-20T00:00:00.000Z'),
        service: { id: UUID_1, code: 'GSTR3B', name: 'GSTR-3B', category: 'GST' },
      },
      assignedStaff: {
        id: UUID_4,
        employeeCode: 'STF-1',
        designation: 'Senior Executive',
        user: { id: UUID_1, fullName: 'Staff One', email: 'staff@firm.local', status: 'ACTIVE' },
      },
      checklistTemplate: { id: UUID_2, name: 'GSTR Checklist', serviceId: UUID_1, isActive: true },
      createdBy: { id: UUID_1, fullName: 'Staff One', email: 'staff@firm.local', role: 'STAFF' },
      items: [
        {
          id: UUID_1,
          documentRequestId: UUID_1,
          checklistItemId: UUID_3,
          checklistItem: { id: UUID_3, templateId: UUID_2, title: 'Sales Register' },
          title: 'Sales Register',
          description: 'Monthly CSV',
          acceptedFormats: 'csv,xlsx',
          maxFileSizeMb: 10,
          dueDate: null,
          isMandatory: true,
          sortOrder: 0,
          status: 'REQUESTED',
          latestRejectionReason: null,
          acceptedAt: null,
          acceptedById: null,
          createdAt: new Date('2027-03-01T00:00:00.000Z'),
          updatedAt: new Date('2027-03-01T00:00:00.000Z'),
        },
      ],
    };

    const clientDto = formatDocumentRequestForActor(record, { actorRole: 'CLIENT', todayUtc });
    expect(clientDto.assignedStaff).toBeUndefined();
    expect(clientDto.assignedStaffId).toBeUndefined();
    expect(clientDto.createdBy).toBeUndefined();
    expect(clientDto.checklistTemplate).toBeUndefined();
    expect(clientDto.permissions).toBeUndefined();
    expect(clientDto.client.status).toBeUndefined();
    expect(clientDto.items[0].checklistItemId).toBeUndefined();

    const adminPerms = computeDocumentRequestPermissions(record, { actorRole: 'ADMIN' });
    expect(adminPerms.canEditMetadata).toBe(false);
    expect(adminPerms.canManageItems).toBe(false);
    expect(adminPerms.canCancel).toBe(false);
    expect(adminPerms.exceptionalAdminCancelEligible).toBe(false);
    expect(adminPerms.canReassign).toBe(false);
    expect(adminPerms.reassignGuidance).toBe('REASSIGN_PARENT_FILING');

    const staffPerms = computeDocumentRequestPermissions(record, {
      actorRole: 'STAFF',
      actorStaffProfileId: UUID_4,
    });
    expect(staffPerms.canEditMetadata).toBe(true);
    expect(staffPerms.canManageItems).toBe(true);
    expect(staffPerms.canCancel).toBe(true);
  });

  it('derives DocumentRequest statuses and enforces all hybrid collection completion preconditions', () => {
    // 1. Zero-item requests remain OPEN and fail explicit completion cleanly
    const zeroDerived = deriveSynchronizedDocumentRequestStatus([], { status: 'OPEN' });
    expect(zeroDerived.nextStatus).toBe('OPEN');
    expect(zeroDerived.shouldAutoComplete).toBe(false);
    expect(() =>
      validateExplicitCollectionCompletion({ request: { status: 'OPEN' }, items: [], payload: {} })
    ).toThrow(/At least one valid requirement/i);

    // 2. All accepted -> auto-complete
    const allAccepted = deriveSynchronizedDocumentRequestStatus(
      [
        { id: UUID_1, isMandatory: true, status: 'ACCEPTED', documents: [{ currentVersionNumber: 1 }] },
        { id: UUID_2, isMandatory: false, status: 'ACCEPTED', documents: [{ currentVersionNumber: 1 }] },
      ],
      { status: 'UNDER_REVIEW' }
    );
    expect(allAccepted.nextStatus).toBe('COMPLETED');
    expect(allAccepted.shouldAutoComplete).toBe(true);

    // 3. Optional pending verification keeps UNDER_REVIEW (when mandatory items accepted) and blocks explicit completion
    const optPendingItems = [
      { id: UUID_1, title: 'M1', isMandatory: true, status: 'ACCEPTED', documents: [{ currentVersionNumber: 1 }] },
      { id: UUID_2, title: 'O1', isMandatory: false, status: 'SUBMITTED', documents: [{ currentVersionNumber: 1 }] },
    ];
    expect(deriveSynchronizedDocumentRequestStatus(optPendingItems, { status: 'OPEN' }).nextStatus).toBe('UNDER_REVIEW');
    expect(() =>
      validateExplicitCollectionCompletion({
        request: { status: 'UNDER_REVIEW' },
        items: optPendingItems,
        payload: { confirmWaiveOptionalItems: true },
      })
    ).toThrow(/must be reviewed/i);

    // 4. Optional CORRECTION_REQUIRED keeps PARTIALLY_SUBMITTED and requires >=5 char waiverReason
    const optRejectedItems = [
      { id: UUID_1, title: 'M1', isMandatory: true, status: 'ACCEPTED', documents: [{ currentVersionNumber: 1 }] },
      { id: UUID_2, title: 'O1', isMandatory: false, status: 'CORRECTION_REQUIRED', documents: [{ currentVersionNumber: 1 }] },
    ];
    expect(deriveSynchronizedDocumentRequestStatus(optRejectedItems, { status: 'OPEN' }).nextStatus).toBe('PARTIALLY_SUBMITTED');
    expect(() =>
      validateExplicitCollectionCompletion({
        request: { status: 'PARTIALLY_SUBMITTED' },
        items: optRejectedItems,
        payload: { confirmWaiveOptionalItems: true, waiverReason: 'ok' },
      })
    ).toThrow(/waiver reason/i);

    const optRejectedPass = validateExplicitCollectionCompletion({
      request: { status: 'PARTIALLY_SUBMITTED' },
      items: optRejectedItems,
      payload: { confirmWaiveOptionalItems: true, waiverReason: 'Client confirmed supplementary annexure is not applicable' },
    });
    expect(optRejectedPass.waivedItems).toEqual([
      expect.objectContaining({ requestItemId: UUID_2, statusAtWaiver: 'CORRECTION_REQUIRED' }),
    ]);

    // 5. Optional-only request displays truthful label and requires waiverReason when 0 accepted
    const optOnlyItems = [
      { id: UUID_2, title: 'Optional Notes', isMandatory: false, status: 'REQUESTED', documents: [] },
    ];
    const optProgress = computeCollectionProgress(optOnlyItems, { status: 'OPEN' });
    expect(optProgress.hasMandatoryRequirements).toBe(false);
    expect(optProgress.mandatoryCompletionDisplay).toBe('No mandatory requirements');
    expect(() =>
      validateExplicitCollectionCompletion({
        request: { status: 'OPEN' },
        items: optOnlyItems,
        payload: { confirmWaiveOptionalItems: true },
      })
    ).toThrow(/optional-only/i);

    // 6. Mandatory missing/rejected blocks, and COMPLETED / CANCELLED block duplicate completion
    expect(() =>
      validateExplicitCollectionCompletion({
        request: { status: 'PARTIALLY_SUBMITTED' },
        items: [{ id: UUID_1, isMandatory: true, status: 'CORRECTION_REQUIRED', documents: [] }],
        payload: { confirmWaiveOptionalItems: true },
      })
    ).toThrow(/mandatory requirements must be accepted/i);

    expect(() =>
      validateExplicitCollectionCompletion({ request: { status: 'COMPLETED' }, items: [], payload: {} })
    ).toThrow(/already completed/i);
    expect(() =>
      validateExplicitCollectionCompletion({ request: { status: 'CANCELLED' }, items: [], payload: {} })
    ).toThrow(/Cancelled/i);
  });
});
