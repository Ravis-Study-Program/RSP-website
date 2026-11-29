import type {
  JobApplication,
  JobApplicationStatus,
  JobCategory,
  JobPosition,
  JobPositionInput,
  JobPositionReportReason,
  JobReportCounts,
  JobType,
} from '@/api/generated/models';
import type { CurrentUser } from '@/types';

export const maxReferralRequests = 5;

export function isPublicResumeURL(value: string) {
  const raw = value.trim();
  if (
    raw.length > 2048 ||
    !/^https?:\/\/[^/]/i.test(raw) ||
    /[\\\s\p{Cc}]/u.test(raw)
  )
    return false;
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/\.$/, '');
    return (
      !url.username &&
      !url.password &&
      host.includes('.') &&
      !/^\d+(\.\d+)+$/.test(host) &&
      !/\.(localhost|local|internal)$/.test(host)
    );
  } catch {
    return false;
  }
}

export function canAccessJobReferrals(user?: CurrentUser) {
  return Boolean(
    user?.emailVerified &&
    user.accountState === 'active' &&
    (user.alumni ||
      user.seasonRoles.some(
        ({ state }) => state === 'active' || state === 'completed',
      )),
  );
}

export function canRequestJobReferral(user: CurrentUser) {
  return (
    user.alumni ||
    user.seasonRoles.some(
      ({ role, state }) =>
        role === 'student' && (state === 'active' || state === 'completed'),
    )
  );
}

export const jobApplicationStatuses: {
  value: JobApplicationStatus;
  label: string;
}[] = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Rejected' },
  { value: 'offer', label: 'Offer' },
];

export const jobCategories: { value: JobCategory; label: string }[] = [
  { value: 'faang', label: 'FAAMG' },
  { value: 'big_tech', label: 'Big Tech' },
  { value: 'quant', label: 'HFT/Quant' },
  { value: 'other', label: 'Other Tech' },
];
export const jobTypes: { value: JobType; label: string }[] = [
  { value: 'intern', label: 'Intern' },
  { value: 'grad', label: 'Grad' },
  { value: 'experienced', label: 'Experienced' },
];
export const jobReportReasons: {
  value: JobPositionReportReason;
  label: string;
}[] = [
  { value: 'bad_job', label: 'Bad Job' },
  { value: 'duplicate', label: 'Duplicate' },
  { value: 'closed', label: 'Closed' },
];
export function reportCountForReason(
  counts: JobReportCounts,
  reason: JobPositionReportReason,
) {
  if (reason === 'bad_job') return counts.badJob;
  if (reason === 'duplicate') return counts.duplicate;
  return counts.closed;
}
export function totalReportCount(counts: JobReportCounts) {
  return counts.badJob + counts.duplicate + counts.closed;
}

export interface ApplicationRole {
  isCustom: boolean;
  positionId?: string;
  companyName: string;
  category: JobCategory;
  title: string;
  jobType: JobType;
  applicationUrl: string;
  locations: string[];
  eligibility: string;
  notes: string;
  status?: JobPosition['status'];
  createdAt?: string;
}

export function applicationRole(application: JobApplication): ApplicationRole {
  if (application.position) {
    return {
      isCustom: false,
      positionId: application.position.id,
      companyName: application.position.company.name,
      category: application.position.company.category,
      title: application.position.title,
      jobType: application.position.jobType,
      applicationUrl: application.position.applicationUrl,
      locations: application.position.locations,
      eligibility: application.position.eligibility,
      notes: application.position.notes,
      status: application.position.status,
      createdAt: application.position.createdAt,
    };
  }
  const custom = application.customPosition!;
  return {
    isCustom: true,
    companyName: custom.companyName,
    category: custom.category,
    title: custom.title,
    jobType: custom.jobType,
    applicationUrl: custom.applicationUrl,
    locations: custom.locations,
    eligibility: '',
    notes: custom.notes,
  };
}
export const jobCategoryBadgeClasses: Record<JobCategory, string> = {
  faang: 'bg-job-faamg text-job-category-foreground',
  big_tech: 'bg-job-big-tech text-job-category-foreground',
  quant: 'bg-job-quant text-job-category-foreground',
  other: 'bg-job-other text-job-category-foreground',
};
export const jobCategoryControlClasses: Record<JobCategory, string> = {
  faang: `${jobCategoryBadgeClasses.faang} hover:bg-job-faamg/90 aria-expanded:bg-job-faamg dark:hover:bg-job-faamg/90`,
  big_tech: `${jobCategoryBadgeClasses.big_tech} hover:bg-job-big-tech/90 aria-expanded:bg-job-big-tech dark:hover:bg-job-big-tech/90`,
  quant: `${jobCategoryBadgeClasses.quant} hover:bg-job-quant/90 aria-expanded:bg-job-quant dark:hover:bg-job-quant/90`,
  other: `${jobCategoryBadgeClasses.other} hover:bg-job-other/90 aria-expanded:bg-job-other dark:hover:bg-job-other/90`,
};
export function canManageJobs(user?: CurrentUser) {
  return Boolean(
    user?.globalRoles.some((r) => r === 'director' || r === 'system_admin') ||
    user?.seasonRoles.some(
      (r) => r.role === 'coordinator' && r.state === 'active',
    ),
  );
}
export function localJobDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function positionInput(p: JobPosition): JobPositionInput {
  return {
    companyName: p.company.name,
    category: p.company.category,
    title: p.title,
    jobType: p.jobType,
    eligibility: p.eligibility,
    applicationUrl: p.applicationUrl,
    locations: p.locations,
    notes: p.notes,
    status: p.status,
  };
}
