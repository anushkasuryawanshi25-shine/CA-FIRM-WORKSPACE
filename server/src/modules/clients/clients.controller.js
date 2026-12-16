import { sendSuccess } from '../../utils/apiResponse.js';
import {
  assignStaffToClient,
  createClient,
  getClientById,
  linkClientPortalUser,
  listClientAssignments,
  listClientPortalUsers,
  listClients,
  listEligiblePortalUsers,
  removeClientAssignment,
  unlinkClientPortalUser,
  updateClient,
  updateClientAssignment,
  updateClientPortalUser,
  updateClientStatus,
} from './clients.service.js';

export async function getClientsHandler(req, res) {
  const result = await listClients({
    actor: req.user,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function createClientHandler(req, res) {
  const client = await createClient({
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { client }, 201);
}

export async function getClientByIdHandler(req, res) {
  const client = await getClientById({
    clientId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { client }, 200);
}

export async function updateClientHandler(req, res) {
  const client = await updateClient({
    clientId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { client }, 200);
}

export async function updateClientStatusHandler(req, res) {
  const client = await updateClientStatus({
    clientId: req.params.id,
    actor: req.user,
    status: req.body.status,
    reason: req.body.reason,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { client }, 200);
}

export async function getClientPortalUsersHandler(req, res) {
  const clientUsers = await listClientPortalUsers({
    clientId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { clientUsers }, 200);
}

export async function getEligiblePortalUsersHandler(req, res) {
  const users = await listEligiblePortalUsers({
    clientId: req.params.id,
  });
  return sendSuccess(res, { users }, 200);
}

export async function linkClientPortalUserHandler(req, res) {
  const clientUser = await linkClientPortalUser({
    clientId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { clientUser }, 201);
}

export async function updateClientPortalUserHandler(req, res) {
  const clientUser = await updateClientPortalUser({
    clientId: req.params.id,
    clientUserId: req.params.clientUserId,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { clientUser }, 200);
}

export async function unlinkClientPortalUserHandler(req, res) {
  const result = await unlinkClientPortalUser({
    clientId: req.params.id,
    clientUserId: req.params.clientUserId,
    actor: req.user,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
}

export async function getClientAssignmentsHandler(req, res) {
  const assignments = await listClientAssignments({
    clientId: req.params.id,
    actor: req.user,
    includeInactive: req.query.includeInactive,
  });
  return sendSuccess(res, { assignments }, 200);
}

export async function assignStaffHandler(req, res) {
  const assignment = await assignStaffToClient({
    clientId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { assignment }, 201);
}

export async function updateClientAssignmentHandler(req, res) {
  const assignment = await updateClientAssignment({
    clientId: req.params.id,
    assignmentId: req.params.assignmentId,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { assignment }, 200);
}

export async function removeClientAssignmentHandler(req, res) {
  const result = await removeClientAssignment({
    clientId: req.params.id,
    assignmentId: req.params.assignmentId,
    actor: req.user,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
}
