import { sendSuccess } from '../../utils/apiResponse.js';
import { getStaffById, listStaff, updateStaffProfile } from './staff.service.js';

export async function getStaffListHandler(req, res) {
  const result = await listStaff(req.query);
  return sendSuccess(res, result, 200);
}

export async function getStaffByIdHandler(req, res) {
  const staff = await getStaffById({
    staffProfileId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { staff }, 200);
}

export async function updateStaffProfileHandler(req, res) {
  const staff = await updateStaffProfile({
    staffProfileId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { staff }, 200);
}
