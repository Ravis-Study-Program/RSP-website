// Development/demo only: production uses the Go API and isolated Jobs tables.
import seed from '@/data/jobPositions.json';
import { jobApplicationStatuses } from '@/jobs';
import { compareJobStageDates, mergedAppliedStageTitle } from '@/jobStages';
import {
  demoJobReferralRequest,
  moveDemoReferralRequests,
} from '@/data/jobReferralDemo';
import { demoPositionProgress } from '@/data/jobProgressDemo';
import type {
  JobApplication,
  JobApplicationEditInput,
  JobApplicationStatusInput,
  JobCompany,
  JobCustomApplicationInput,
  JobPosition,
  JobPositionInput,
  JobPositionReportInput,
  JobPositionReportReason,
  JobStage,
  JobStageInput,
} from '@/api/generated/models';

const emptyReportCounts = () => ({ badJob: 0, duplicate: 0, closed: 0 });

let companies: JobCompany[] = [
  ...new Map(
    seed.map((v) => [
      v.companyName,
      {
        id: `company-${v.companyName}`,
        name: v.companyName,
        category: v.category as JobCompany['category'],
      },
    ]),
  ).values(),
];
let positions: JobPosition[] = seed.map((v, i) => ({
  id: `position-${i + 1}`,
  company: companies.find((c) => c.name === v.companyName)!,
  title: v.title,
  jobType: v.jobType as JobPosition['jobType'],
  eligibility: v.eligibility,
  applicationUrl: v.applicationUrl,
  locations: v.locations,
  notes: v.notes,
  status: 'open',
  createdAt: new Date(Date.UTC(2026, 10, 8) - i * 86400000).toISOString(),
  reportCounts: emptyReportCounts(),
}));
const applications = new Map<string, JobApplication[]>();
const aliases = new Map<string, string>();
const reports = new Map<string, Map<string, JobPositionReportReason>>();
const canonical = (id: string): string =>
  aliases.has(id) ? canonical(aliases.get(id)!) : id;
function syncReportCounts(position: JobPosition) {
  const counts = emptyReportCounts();
  for (const reason of reports.get(position.id)?.values() ?? []) {
    if (reason === 'bad_job') counts.badJob++;
    else if (reason === 'duplicate') counts.duplicate++;
    else counts.closed++;
  }
  position.reportCounts = counts;
}
const page = <T>(items: T[]) => ({
  items: structuredClone(items),
  totalCount: items.length,
  pageInfo: { hasMore: false, nextCursor: null, previousCursor: null },
});

export function demoJobRequest(
  path: string,
  method: string,
  body: unknown,
  userId?: string,
): unknown {
  const parts = path.split('?')[0].split('/').filter(Boolean);
  if (method === 'GET' && parts[0] === 'jobs' && parts[1] !== 'referrals') {
    if (parts[1] === 'companies') return { items: structuredClone(companies) };
    if (parts.length === 2) return page(positions);
    const id = canonical(parts[2]);
    if (parts[3] === 'progress')
      return demoPositionProgress(id, applications.values());
    return structuredClone(positions.find((p) => p.id === id));
  }
  if (!userId) throw new Error('Sign in to continue.');
  if (parts[0] === 'jobs' && parts[1] === 'referrals')
    return demoJobReferralRequest(
      parts.slice(2),
      method,
      body,
      userId,
      positions,
      companies,
    );
  const own = applications.get(userId) ?? [];
  applications.set(userId, own);
  if (parts[0] === 'me' && parts[1] === 'job-reports' && method === 'GET') {
    const items: { positionId: string; reason: JobPositionReportReason }[] = [];
    for (const position of positions) {
      const reason = reports.get(position.id)?.get(userId);
      if (reason) items.push({ positionId: position.id, reason });
    }
    return { items };
  }
  if (parts[0] === 'me') {
    if (parts.length === 2 && method === 'GET') return page(own);
    if (parts.length === 3 && parts[2] === 'custom' && method === 'POST') {
      const input = body as JobCustomApplicationInput;
      const app: JobApplication = {
        id: crypto.randomUUID(),
        status: 'active',
        shareProgress: false,
        customPosition: {
          companyName: input.companyName.trim(),
          category: input.category,
          title: input.title.trim(),
          jobType: input.jobType,
          applicationUrl: (input.applicationUrl ?? '').trim(),
          locations: (input.locations ?? [])
            .map((v) => v.trim())
            .filter(Boolean),
          notes: (input.notes ?? '').trim(),
        },
        stages: [
          {
            id: crypto.randomUUID(),
            title: 'Applied',
            date: input.date,
            notes: '',
            initial: true,
          },
        ],
      };
      own.push(app);
      return { id: app.id };
    }
    if (parts.length === 2 && method === 'POST') {
      const input = body as { positionId: string; date: string };
      const position = positions.find(
        (p) => p.id === canonical(input.positionId),
      )!;
      let app = own.find((a) => a.position?.id === position.id);
      if (!app) {
        app = {
          id: crypto.randomUUID(),
          status: 'active',
          shareProgress: true,
          position,
          stages: [
            {
              id: crypto.randomUUID(),
              title: 'Applied',
              date: input.date,
              notes: '',
              initial: true,
            },
          ],
        };
        own.push(app);
      }
      return { id: app.id };
    }
    const application = own.find((a) => a.id === parts[2]);
    if (!application) throw new Error('Application not found.');
    if (parts.length === 3 && method === 'PUT') {
      const input = body as JobApplicationEditInput;
      if (!application.position && input.shareProgress)
        throw new Error('Private applications cannot share progress.');
      if (application.position && input.customPosition)
        throw new Error('Only private applications can edit position details.');
      const initial = application.stages.find((s) => s.initial);
      if (
        !initial ||
        input.stages[0]?.id !== initial.id ||
        input.stages[0]?.title !== 'Applied'
      )
        throw new Error('Applied must stay first.');
      const stages = input.stages.map((stage, index) => ({
        ...stage,
        id: stage.id ?? crypto.randomUUID(),
        initial: index === 0,
      }));
      if (application.status !== input.status)
        stages.push({
          id: crypto.randomUUID(),
          title: jobApplicationStatuses.find((s) => s.value === input.status)!
            .label,
          date: input.date,
          notes: '',
          initial: false,
        });
      application.status = input.status;
      if (application.position) {
        application.shareProgress =
          input.shareProgress ?? application.shareProgress;
      } else {
        application.shareProgress = false;
        if (input.customPosition) {
          application.customPosition = {
            ...input.customPosition,
            companyName: input.customPosition.companyName.trim(),
            title: input.customPosition.title.trim(),
            applicationUrl: input.customPosition.applicationUrl.trim(),
            locations: input.customPosition.locations
              .map((v) => v.trim())
              .filter(Boolean),
            notes: input.customPosition.notes.trim(),
          };
        }
      }
      application.stages = stages;
      return;
    }
    if (parts.length === 3 && method === 'PATCH') {
      const input = body as JobApplicationStatusInput;
      if (application.status === input.status) return;
      application.status = input.status;
      application.stages.push({
        id: crypto.randomUUID(),
        title: jobApplicationStatuses.find((s) => s.value === input.status)!
          .label,
        date: input.date,
        notes: '',
        initial: false,
      });
      return;
    }
    if (parts.length === 3 && method === 'DELETE') {
      applications.set(
        userId,
        own.filter((a) => a !== application),
      );
      return;
    }
    if (parts[3] === 'stages') {
      const stage = application.stages.find((s) => s.id === parts[4]);
      if (method === 'DELETE') {
        if (stage?.initial) throw new Error('Applied must stay first.');
        application.stages = application.stages.filter((s) => s !== stage);
        return;
      }
      const input = body as JobStageInput;
      if (stage?.initial && input.title !== 'Applied')
        throw new Error('Applied must stay first.');
      const saved: JobStage = {
        ...input,
        id: stage?.id ?? crypto.randomUUID(),
        initial: stage?.initial ?? false,
      };
      if (stage) application.stages[application.stages.indexOf(stage)] = saved;
      else application.stages.push(saved);
      return structuredClone(saved);
    }
  }
  if (parts[1] === 'companies') {
    const input = body as Pick<JobCompany, 'name' | 'category'>;
    companies = companies.map((c) =>
      c.id === parts[2] ? { ...c, ...input } : c,
    );
    positions.forEach((p) => {
      p.company = companies.find((c) => c.id === p.company.id)!;
    });
    return structuredClone(companies.find((c) => c.id === parts[2]));
  }
  if (parts[1] === 'positions' && parts[3] === 'report') {
    const position = positions.find((p) => p.id === canonical(parts[2]));
    if (!position) throw new Error('Position not found.');
    const byUser = reports.get(position.id) ?? new Map();
    if (method === 'PUT') {
      const { reason } = body as JobPositionReportInput;
      if (reason === 'closed' && position.status === 'closed')
        throw new Error('This position is already closed.');
      byUser.set(userId, reason);
      reports.set(position.id, byUser);
    } else if (method === 'DELETE') {
      byUser.delete(userId);
    }
    syncReportCounts(position);
    return;
  }
  if (
    parts[1] === 'positions' &&
    parts[3] === 'reports' &&
    parts[4] === 'clear' &&
    method === 'POST'
  ) {
    const position = positions.find((p) => p.id === canonical(parts[2]));
    if (!position) throw new Error('Position not found.');
    reports.delete(position.id);
    syncReportCounts(position);
    return;
  }
  if (parts[1] === 'positions' && parts.length === 3 && method === 'DELETE') {
    const target = positions.find((p) => p.id === parts[2]);
    if (!target) throw new Error('Position not found.');
    for (const records of applications.values()) {
      for (const app of records) {
        if (app.position && canonical(app.position.id) === target.id) {
          app.customPosition = {
            companyName: target.company.name,
            category: target.company.category,
            title: target.title,
            jobType: target.jobType,
            applicationUrl: target.applicationUrl,
            locations: [...target.locations],
            notes: target.notes,
          };
          app.position = undefined;
          app.shareProgress = false;
        }
      }
    }
    moveDemoReferralRequests(target);
    reports.delete(target.id);
    for (const [alias] of [...aliases]) {
      if (canonical(alias) === target.id) aliases.delete(alias);
    }
    positions = positions.filter((p) => p !== target);
    return;
  }
  if (parts[3] === 'merge') {
    const source = positions.find((p) => p.id === parts[2])!;
    const target = positions.find(
      (p) => p.id === (body as { targetId: string }).targetId,
    )!;
    target.locations = [...new Set([...target.locations, ...source.locations])];
    for (const [owner, records] of applications) {
      const from = records.find((a) => a.position?.id === source.id);
      const to = records.find((a) => a.position?.id === target.id);
      if (from && to) {
        to.shareProgress = to.shareProgress && from.shareProgress;
        to.stages.push(
          ...from.stages
            .filter((stage) => !stage.initial || stage.notes.trim())
            .map((stage) =>
              stage.initial
                ? { ...stage, initial: false, title: mergedAppliedStageTitle }
                : stage,
            ),
        );
        to.stages.sort(
          (a, b) =>
            Number(b.initial) - Number(a.initial) || compareJobStageDates(a, b),
        );
        applications.set(
          owner,
          records.filter((a) => a !== from),
        );
      } else if (from) from.position = target;
    }
    moveDemoReferralRequests(source, target);
    reports.delete(source.id);
    aliases.set(source.id, target.id);
    positions = positions.filter((p) => p !== source);
    return structuredClone(target);
  }
  const input = body as JobPositionInput;
  let company = companies.find(
    (c) => c.name.toLowerCase() === input.companyName.trim().toLowerCase(),
  );
  if (!company) {
    company = {
      id: crypto.randomUUID(),
      name: input.companyName,
      category: input.category,
    };
    companies.push(company);
  }
  const existing = positions.find((p) => p.id === parts[2]);
  const saved: JobPosition = {
    id: parts[2] ?? crypto.randomUUID(),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    company,
    title: input.title,
    jobType: input.jobType,
    eligibility: input.eligibility,
    applicationUrl: input.applicationUrl,
    locations: input.locations,
    notes: input.notes,
    status: input.status,
    reportCounts: existing?.reportCounts ?? emptyReportCounts(),
  };
  if (existing) {
    if (saved.status !== 'open' || saved.company.id !== existing.company.id)
      moveDemoReferralRequests(existing);
    Object.assign(existing, saved);
    if (existing.status === 'closed') {
      const byUser = reports.get(existing.id);
      if (byUser) {
        for (const [owner, reason] of [...byUser]) {
          if (reason === 'closed') byUser.delete(owner);
        }
        syncReportCounts(existing);
      }
    }
  } else positions.push(saved);
  return structuredClone(saved);
}
