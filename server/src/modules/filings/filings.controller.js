import { sendSuccess } from '../../utils/apiResponse.js';
import {
  createFiling,
  getFilingById,
  getFilingHistory,
  listFilings,
  transitionFiling,
  updateFilingMetadata,
} from './filings.service.js';

export async function getFilingsHandler(req, res) {
  const result = await listFilings({
    actor: req.user,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function getClientFilingsHandler(req, res) {
  const result = await listFilings({
    actor: req.user,
    routeClientId: req.params.clientId,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function createFilingHandler(req, res) {
  const filing = await createFiling({
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { filing }, 201);
}

export async function getFilingByIdHandler(req, res) {
  const filing = await getFilingById({
    filingId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { filing }, 200);
}

export async function updateFilingMetadataHandler(req, res) {
  const filing = await updateFilingMetadata({
    filingId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { filing }, 200);
}

export async function getFilingHistoryHandler(req, res) {
  const result = await getFilingHistory({
    filingId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, result, 200);
}

export async function transitionFilingHandler(req, res) {
  const result = await transitionFiling({
    filingId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
}
