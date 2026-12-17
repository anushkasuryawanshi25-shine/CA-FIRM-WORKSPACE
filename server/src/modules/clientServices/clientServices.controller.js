import { sendSuccess } from '../../utils/apiResponse.js';
import {
  createClientService,
  getClientServiceById,
  listClientEnrollments,
  listGlobalEnrollments,
  updateClientService,
  updateClientServiceStatus,
} from './clientServices.service.js';

export async function getClientEnrollmentsHandler(req, res) {
  const result = await listClientEnrollments({
    clientId: req.params.clientId,
    actor: req.user,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function createClientEnrollmentHandler(req, res) {
  const enrollment = await createClientService({
    clientId: req.params.clientId,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { enrollment }, 201);
}

export async function getGlobalEnrollmentsHandler(req, res) {
  const result = await listGlobalEnrollments({
    actor: req.user,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function getServiceEnrollmentsHandler(req, res) {
  const result = await listGlobalEnrollments({
    actor: req.user,
    ...req.query,
    serviceId: req.params.serviceId,
  });
  return sendSuccess(res, result, 200);
}

export async function getClientServiceByIdHandler(req, res) {
  const enrollment = await getClientServiceById({
    enrollmentId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { enrollment }, 200);
}

export async function updateClientServiceHandler(req, res) {
  const enrollment = await updateClientService({
    enrollmentId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { enrollment }, 200);
}

export async function updateClientServiceStatusHandler(req, res) {
  const enrollment = await updateClientServiceStatus({
    enrollmentId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { enrollment }, 200);
}
