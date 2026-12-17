import { invalidateFilingQueries } from './filings.api';
import { invalidateTaskQueries } from './tasks.api';

export async function invalidateUserAndStaffQueries(queryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['users'] }),
    queryClient.invalidateQueries({ queryKey: ['staff'] }),
    queryClient.invalidateQueries({ queryKey: ['client'] }),
    queryClient.invalidateQueries({ queryKey: ['clients'] }),
    queryClient.invalidateQueries({ queryKey: ['client-eligible-users'] }),
    queryClient.invalidateQueries({ queryKey: ['dev', 'outbox'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-create-client-staff'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-edit-client-staff'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-filter-staff'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-create-reviewer-admins'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-edit-reviewer-admins'] }),
    queryClient.invalidateQueries({ queryKey: ['task-create-client-staff'] }),
    queryClient.invalidateQueries({ queryKey: ['task-edit-client-staff'] }),
    queryClient.invalidateQueries({ queryKey: ['tasks-filter-staff'] }),
    invalidateFilingQueries(queryClient),
    invalidateTaskQueries(queryClient),
  ]);
}

export async function invalidateClientQueries(queryClient, { clientId = null } = {}) {
  const jobs = [
    queryClient.invalidateQueries({ queryKey: ['clients'] }),
    queryClient.invalidateQueries({ queryKey: ['staff-clients'] }),
    queryClient.invalidateQueries({ queryKey: ['client'] }),
    queryClient.invalidateQueries({ queryKey: ['staff'] }),
    queryClient.invalidateQueries({ queryKey: ['client-eligible-users'] }),
    queryClient.invalidateQueries({ queryKey: ['client-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['service-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['services'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-create-clients'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-filter-clients'] }),
    queryClient.invalidateQueries({ queryKey: ['task-create-clients'] }),
    queryClient.invalidateQueries({ queryKey: ['tasks-filter-clients'] }),
    queryClient.invalidateQueries({ queryKey: ['client-portal-home-clients'] }),
    queryClient.invalidateQueries({ queryKey: ['client-portal-profiles'] }),
    queryClient.invalidateQueries({ queryKey: ['client-portal-linked-entities'] }),
    queryClient.invalidateQueries({ queryKey: ['client-portal-filings-clients'] }),
    invalidateFilingQueries(queryClient, { clientId }),
    invalidateTaskQueries(queryClient, { clientId }),
  ];

  if (clientId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['client', clientId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['client-enrollments', clientId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['client-eligible-users', clientId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['filing-create-enrollments', clientId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['filings-filter-client-enrollments', clientId] }));
  }

  await Promise.all(jobs);
}

export async function invalidateServiceAndChecklistQueries(
  queryClient,
  { serviceId = null, templateId = null } = {}
) {
  const jobs = [
    queryClient.invalidateQueries({ queryKey: ['services'] }),
    queryClient.invalidateQueries({ queryKey: ['services-dropdown-active'] }),
    queryClient.invalidateQueries({ queryKey: ['service-detail'] }),
    queryClient.invalidateQueries({ queryKey: ['enrollment-active-services-selector'] }),
    queryClient.invalidateQueries({ queryKey: ['checklists'] }),
    queryClient.invalidateQueries({ queryKey: ['checklist-template'] }),
    queryClient.invalidateQueries({ queryKey: ['eligible-checklists-selector'] }),
    queryClient.invalidateQueries({ queryKey: ['service-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['client-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['filings-filter-services'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-create-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['filings-filter-client-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['client-portal-filings-services'] }),
    invalidateFilingQueries(queryClient),
  ];

  if (serviceId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['service-detail', serviceId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['service-enrollments', serviceId] }));
  }
  if (templateId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['checklist-template', templateId] }));
  }

  await Promise.all(jobs);
}

export async function invalidateEnrollmentQueries(
  queryClient,
  { clientId = null, serviceId = null } = {}
) {
  const jobs = [
    queryClient.invalidateQueries({ queryKey: ['client-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['service-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['services'] }),
    queryClient.invalidateQueries({ queryKey: ['service-detail'] }),
    queryClient.invalidateQueries({ queryKey: ['client'] }),
    queryClient.invalidateQueries({ queryKey: ['filing-create-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['filings-filter-client-enrollments'] }),
    queryClient.invalidateQueries({ queryKey: ['filings-filter-services'] }),
    queryClient.invalidateQueries({ queryKey: ['client-portal-filings-services'] }),
    invalidateFilingQueries(queryClient, { clientId }),
  ];

  if (clientId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['client-enrollments', clientId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['client', clientId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['filing-create-enrollments', clientId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['filings-filter-client-enrollments', clientId] }));
  }
  if (serviceId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['service-enrollments', serviceId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['service-detail', serviceId] }));
  }

  await Promise.all(jobs);
}
