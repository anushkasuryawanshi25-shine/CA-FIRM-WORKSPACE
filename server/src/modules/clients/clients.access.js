import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';

/**
 * Verifies live database access rights for a client resource across ADMIN, STAFF, and CLIENT roles.
 * Always enforces record ownership and active assignment checks from MySQL (never stale token claims).
 *
 * @param {object} options
 * @param {string} options.clientId
 * @param {{ id: string, role: 'ADMIN'|'STAFF'|'CLIENT', status: string }} options.actor
 * @param {boolean} [options.allowInactiveClient=false]
 * @returns {Promise<{ client: object, assignment: object|null, clientUser: object|null }>}
 */
export async function assertClientAccess({ clientId, actor, allowInactiveClient = false }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }

  const client = await prisma.client.findUnique({
    where: { id: clientId },
  });

  if (!client) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to access this client profile');
    }
    throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
  }

  if (actor.role === 'ADMIN') {
    return { client, assignment: null, clientUser: null };
  }

  if (actor.role === 'STAFF') {
    const assignment = await prisma.clientAssignment.findFirst({
      where: {
        clientId,
        isActive: true,
        staffProfile: {
          userId: actor.id,
          user: { status: 'ACTIVE' },
        },
      },
      include: {
        staffProfile: {
          select: {
            id: true,
            userId: true,
            employeeCode: true,
            designation: true,
            department: true,
            isAvailable: true,
          },
        },
      },
    });

    if (!assignment) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
    }

    if (!allowInactiveClient && client.status === 'INACTIVE') {
      throw new AppError(403, 'CLIENT_INACTIVE', 'This client profile is currently inactive');
    }

    return { client, assignment, clientUser: null };
  }

  if (actor.role === 'CLIENT') {
    const clientUser = await prisma.clientUser.findFirst({
      where: {
        clientId,
        userId: actor.id,
        isActive: true,
        user: { status: 'ACTIVE' },
      },
    });

    if (!clientUser) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to access this client profile');
    }

    if (!allowInactiveClient && client.status === 'INACTIVE') {
      throw new AppError(403, 'CLIENT_INACTIVE', 'This client profile is currently inactive');
    }

    return { client, assignment: null, clientUser };
  }

  throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this client');
}
