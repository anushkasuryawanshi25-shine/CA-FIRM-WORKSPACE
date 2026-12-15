import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import {
  getUserDetails,
  listUsers,
  provisionUser,
  resendUserActivation,
  updateUserAccountStatus,
  updateUserDetails,
} from './users.service.js';

export const getUsers = asyncHandler(async (req, res) => {
  const result = await listUsers(req.query);
  return sendSuccess(res, { users: result.users }, 200, result.meta);
});

export const getUser = asyncHandler(async (req, res) => {
  const user = await getUserDetails(req.params.id);
  return sendSuccess(res, { user }, 200);
});

export const createUser = asyncHandler(async (req, res) => {
  const result = await provisionUser({
    input: req.body,
    actorUserId: req.user.id,
    actorRole: req.user.role,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 201);
});

export const updateUser = asyncHandler(async (req, res) => {
  const result = await updateUserDetails({
    targetUserId: req.params.id,
    input: req.body,
    actorUserId: req.user.id,
    actorRole: req.user.role,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const result = await updateUserAccountStatus({
    targetUserId: req.params.id,
    status: req.body.status,
    reason: req.body.reason,
    actorUserId: req.user.id,
    actorRole: req.user.role,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
});

export const resendActivation = asyncHandler(async (req, res) => {
  const result = await resendUserActivation({
    targetUserId: req.params.id,
    actorUserId: req.user.id,
    actorRole: req.user.role,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
});
