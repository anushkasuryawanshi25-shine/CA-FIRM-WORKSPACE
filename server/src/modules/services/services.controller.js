import { sendSuccess } from '../../utils/apiResponse.js';
import { createService, getServiceById, listServices, updateService } from './services.service.js';

export async function getServicesHandler(req, res) {
  const result = await listServices({
    actor: req.user,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function createServiceHandler(req, res) {
  const service = await createService({
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { service }, 201);
}

export async function getServiceByIdHandler(req, res) {
  const service = await getServiceById({
    serviceId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { service }, 200);
}

export async function updateServiceHandler(req, res) {
  const service = await updateService({
    serviceId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { service }, 200);
}
