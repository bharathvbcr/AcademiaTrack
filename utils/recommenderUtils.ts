import { Application, GlobalRecommender, Recommender, RecommenderStatus } from '../types';
import { formatLocalDate } from './dateUtils';

/**
 * Returns today's date as a local ISO date string (YYYY-MM-DD).
 */
export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Applies a recommender status transition and auto-fills status dates:
 * - Requested: sets dateRequested if empty
 * - Reminded: sets lastRemindedDate to today
 * - Submitted: sets dateSubmitted if empty
 * Existing dateRequested and dateSubmitted values are never overwritten.
 */
export function applyRecommenderStatusChange(
  recommender: Recommender,
  newStatus: RecommenderStatus,
  todayIso: string = getTodayIsoDate()
): Recommender {
  const updated: Recommender = {
    ...recommender,
    status: newStatus,
  };

  if (newStatus === RecommenderStatus.Requested && !recommender.dateRequested) {
    updated.dateRequested = todayIso;
  } else if (newStatus === RecommenderStatus.Reminded) {
    updated.lastRemindedDate = todayIso;
  } else if (newStatus === RecommenderStatus.Submitted && !recommender.dateSubmitted) {
    updated.dateSubmitted = todayIso;
  }

  return updated;
}

export interface RecommenderReminderParams {
  email: string;
  recommenderName: string;
  universityName: string;
  programName: string;
  deadline?: string | null;
  portalLink?: string;
}

/**
 * Builds a pre-filled mailto: URI for reminding a recommender about a school deadline.
 */
export function buildRecommenderReminderMailto({
  email,
  recommenderName,
  universityName,
  programName,
  deadline,
  portalLink,
}: RecommenderReminderParams): string {
  const recipient = (email || '').trim();
  const schoolLabel = [universityName, programName].filter(Boolean).join(' - ') || 'Graduate Application';
  const subject = `Recommendation Letter Reminder: ${schoolLabel}`;

  const greetingName = recommenderName?.trim() || 'Professor';
  const formattedDeadline = deadline ? formatLocalDate(deadline) : '';

  const lines: string[] = [
    `Dear ${greetingName},`,
    '',
    `I hope you are doing well. I am writing to send a gentle reminder regarding my letter of recommendation for ${universityName || 'the program'}${programName ? ` (${programName})` : ''}.`,
  ];

  if (formattedDeadline && formattedDeadline !== 'No date') {
    lines.push(`Application Deadline: ${formattedDeadline}`);
  } else if (deadline) {
    lines.push(`Application Deadline: ${deadline}`);
  }

  if (portalLink && portalLink.trim()) {
    lines.push(`Submission Portal: ${portalLink.trim()}`);
  }

  lines.push(
    '',
    'Please let me know if you need any additional materials or information from me.',
    '',
    'Thank you very much for your time and support!'
  );

  const body = lines.join('\n');
  return `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Normalizes a deduplication key for a recommender:
 * prefers normalized email, falling back to normalized name + title.
 */
export function getRecommenderDedupKey(rec: { email?: string; name?: string; title?: string }): string | null {
  const email = (rec.email || '').trim().toLowerCase();
  if (email) {
    return `email:${email}`;
  }
  const name = (rec.name || '').trim().toLowerCase();
  const title = (rec.title || '').trim().toLowerCase();
  if (name || title) {
    return `name:${name}|title:${title}`;
  }
  return null;
}

/**
 * Recomputes each GlobalRecommender's applicationIds list from applications.
 */
export function syncGlobalRecommenderLinks(
  applications: Application[],
  recommenders: GlobalRecommender[]
): GlobalRecommender[] {
  const appIdsByGlobalId = new Map<string, string[]>();

  for (const app of applications) {
    for (const rec of app.recommenders || []) {
      if (!rec.globalRecommenderId) continue;
      const list = appIdsByGlobalId.get(rec.globalRecommenderId);
      if (list) {
        if (!list.includes(app.id)) {
          list.push(app.id);
        }
      } else {
        appIdsByGlobalId.set(rec.globalRecommenderId, [app.id]);
      }
    }
  }

  return recommenders.map(globalRec => {
    const nextAppIds = appIdsByGlobalId.get(globalRec.id) ?? [];
    const prevAppIds = globalRec.applicationIds ?? [];
    if (
      prevAppIds.length === nextAppIds.length &&
      prevAppIds.every((id, index) => id === nextAppIds[index])
    ) {
      return globalRec;
    }
    return {
      ...globalRec,
      applicationIds: nextAppIds,
    };
  });
}
