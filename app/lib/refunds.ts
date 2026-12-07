import { RefundStatus } from "~/db/schema";
import { formatPrice } from "~/lib/utils";

// Pure Refund Request rules and wording, shared by the learner's course page,
// the request action and the admin refunds screen. Database access lives in
// refunds.server.ts.

export const DECLINE_REASON_MIN_LENGTH = 10;
export const DECLINE_REASON_MAX_LENGTH = 1000;

/**
 * Why this admin may not approve or decline this Refund Request, or null when
 * they may. A resolution is final, and nobody resolves their own request.
 */
export function resolutionBlocker(input: {
  status: RefundStatus;
  learnerUserId: number;
  adminUserId: number;
}): string | null {
  if (input.status !== RefundStatus.Requested) {
    return "This Refund Request has already been resolved.";
  }
  if (input.learnerUserId === input.adminUserId) {
    return "This is your own Refund Request. Another admin must resolve it.";
  }
  return null;
}

/** "1h 05m", "6m", "0m" — how long someone has watched. */
export function formatWatchTime(seconds: number): string {
  const totalMinutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function refundStatusLabel(status: RefundStatus): string {
  switch (status) {
    case RefundStatus.Requested:
      return "Open";
    case RefundStatus.Approved:
      return "Approved";
    case RefundStatus.Declined:
      return "Declined";
    case RefundStatus.Withdrawn:
      return "Withdrawn";
  }
}

type Email = { to: string; subject: string; body: string };

/**
 * The emails a learner gets about their Refund Request. There is no mail
 * transport wired up yet, so callers log the built message.
 */
export function buildRefundRequestedEmail(input: {
  learnerName: string;
  learnerEmail: string;
  courseTitle: string;
  amount: number;
}): Email {
  return {
    to: input.learnerEmail,
    subject: `Refund Request received — ${input.courseTitle}`,
    body: [
      `Hi ${input.learnerName},`,
      "",
      `We have your Refund Request for "${input.courseTitle}".`,
      `If it is approved, you will get back ${formatPrice(input.amount)}, the amount you paid.`,
      "",
      "Our team reviews every Refund Request by hand. You do not need to do anything else — we will email you again when it is done.",
      "",
      "— The Cadence team",
    ].join("\n"),
  };
}

export function buildRefundApprovedEmail(input: {
  learnerName: string;
  learnerEmail: string;
  courseTitle: string;
  amount: number;
}): Email {
  return {
    to: input.learnerEmail,
    subject: `Refund approved — ${input.courseTitle}`,
    body: [
      `Hi ${input.learnerName},`,
      "",
      `Your Refund Request for "${input.courseTitle}" has been approved. We are returning ${formatPrice(input.amount)}, the amount you paid.`,
      "",
      "You no longer have access to the course. Your progress is kept, so if you buy it again you will pick up where you left off.",
      "",
      "— The Cadence team",
    ].join("\n"),
  };
}

export function buildRefundDeclinedEmail(input: {
  learnerName: string;
  learnerEmail: string;
  courseTitle: string;
  declineReason: string;
}): Email {
  return {
    to: input.learnerEmail,
    subject: `Refund declined — ${input.courseTitle}`,
    body: [
      `Hi ${input.learnerName},`,
      "",
      `We have declined your Refund Request for "${input.courseTitle}".`,
      "",
      input.declineReason,
      "",
      "You keep full access to the course.",
      "",
      "— The Cadence team",
    ].join("\n"),
  };
}

export function logEmail(email: Email) {
  console.log(`[email] to=${email.to} subject=${email.subject}\n${email.body}`);
}
