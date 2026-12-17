import { sendSuccess } from '../../utils/apiResponse.js';
import {
  createTask,
  getTaskById,
  getTaskHistory,
  listTasks,
  transitionTask,
  updateTaskMetadata,
} from './tasks.service.js';

export async function getTasksHandler(req, res) {
  const result = await listTasks({
    actor: req.user,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function getFilingTasksHandler(req, res) {
  const result = await listTasks({
    actor: req.user,
    routeFilingId: req.params.filingId,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function getClientTasksHandler(req, res) {
  const result = await listTasks({
    actor: req.user,
    routeClientId: req.params.clientId,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function createTaskHandler(req, res) {
  const task = await createTask({
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { task }, 201);
}

export async function getTaskByIdHandler(req, res) {
  const task = await getTaskById({
    taskId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { task }, 200);
}

export async function updateTaskMetadataHandler(req, res) {
  const task = await updateTaskMetadata({
    taskId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { task }, 200);
}

export async function transitionTaskHandler(req, res) {
  const task = await transitionTask({
    taskId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { task }, 200);
}

export async function getTaskHistoryHandler(req, res) {
  const result = await getTaskHistory({
    taskId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, result, 200);
}
