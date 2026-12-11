export const DEFAULT_MAIL_COLLECT_SETTINGS = {
  threadRepliesEnabled: true,
  replyByEmailEnabled: true,
  orphanReplyBehavior: "refuse",
  deduplicateByMessageId: true,
  maxLogEntriesPerCollector: 300,
  moveOnSuccess: true,
  moveOnReject: true,
  markSeenAfterProcess: true,
  unmatchedBehavior: "leave",
  // Automatic screening: these messages go to quarantine instead of becoming tickets.
  screenAutoReplies: true,
  screenSystemSenders: true,
  screenBulkMail: true,
  loopProtectionEnabled: true,
  loopMaxPerSenderPerHour: 20,
  quarantineRetentionDays: 30,
};

const ORPHAN_REPLY_BEHAVIORS = new Set(["ignore", "refuse", "create_ticket"]);
const UNMATCHED_BEHAVIORS = new Set(["leave", "mark_seen", "refuse"]);

function asBool(value, defaultValue) {
  if (value === undefined || value === null) return defaultValue;
  return value !== false;
}

export function normalizeMailCollectSettings(input = {}) {
  const rawMaxLogs = Number(input?.maxLogEntriesPerCollector);
  const orphanReplyBehavior = String(
    input?.orphanReplyBehavior || DEFAULT_MAIL_COLLECT_SETTINGS.orphanReplyBehavior,
  )
    .trim()
    .toLowerCase();
  const unmatchedBehavior = String(
    input?.unmatchedBehavior || DEFAULT_MAIL_COLLECT_SETTINGS.unmatchedBehavior,
  )
    .trim()
    .toLowerCase();
  return {
    threadRepliesEnabled: asBool(input?.threadRepliesEnabled, true),
    // An agent's public reply on an email ticket is emailed to the requester.
    replyByEmailEnabled: asBool(input?.replyByEmailEnabled, true),
    orphanReplyBehavior: ORPHAN_REPLY_BEHAVIORS.has(orphanReplyBehavior)
      ? orphanReplyBehavior
      : DEFAULT_MAIL_COLLECT_SETTINGS.orphanReplyBehavior,
    deduplicateByMessageId: asBool(input?.deduplicateByMessageId, true),
    maxLogEntriesPerCollector: Number.isFinite(rawMaxLogs)
      ? Math.min(2000, Math.max(50, Math.round(rawMaxLogs)))
      : DEFAULT_MAIL_COLLECT_SETTINGS.maxLogEntriesPerCollector,
    moveOnSuccess: asBool(input?.moveOnSuccess, true),
    moveOnReject: asBool(input?.moveOnReject, true),
    markSeenAfterProcess: asBool(input?.markSeenAfterProcess, true),
    unmatchedBehavior: UNMATCHED_BEHAVIORS.has(unmatchedBehavior)
      ? unmatchedBehavior
      : DEFAULT_MAIL_COLLECT_SETTINGS.unmatchedBehavior,
    screenAutoReplies: asBool(input?.screenAutoReplies, true),
    screenSystemSenders: asBool(input?.screenSystemSenders, true),
    screenBulkMail: asBool(input?.screenBulkMail, true),
    loopProtectionEnabled: asBool(input?.loopProtectionEnabled, true),
    loopMaxPerSenderPerHour: clampInt(input?.loopMaxPerSenderPerHour, 5, 500, 20),
    quarantineRetentionDays: clampInt(input?.quarantineRetentionDays, 1, 365, 30),
  };
}
function clampInt(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
}
