import { describe, it, expect } from "vitest";
import { RefundStatus } from "~/db/schema";
import {
  buildRefundDeclinedEmail,
  buildRefundRequestedEmail,
  formatWatchTime,
  resolutionBlocker,
} from "./refunds";

describe("resolutionBlocker", () => {
  const admin = 1;
  const learner = 2;

  it("lets an admin resolve someone else's open Refund Request", () => {
    expect(
      resolutionBlocker({
        status: RefundStatus.Requested,
        learnerUserId: learner,
        adminUserId: admin,
      })
    ).toBeNull();
  });

  it("stops an admin resolving their own Refund Request", () => {
    expect(
      resolutionBlocker({
        status: RefundStatus.Requested,
        learnerUserId: admin,
        adminUserId: admin,
      })
    ).toMatch(/another admin/i);
  });

  it.each([
    RefundStatus.Approved,
    RefundStatus.Declined,
    RefundStatus.Withdrawn,
  ])("treats a %s request as final", (status) => {
    expect(
      resolutionBlocker({ status, learnerUserId: learner, adminUserId: admin })
    ).toMatch(/already been resolved/);
  });
});

describe("formatWatchTime", () => {
  it.each([
    [0, "0m"],
    [59, "0m"],
    [6 * 60, "6m"],
    [65 * 60, "1h 05m"],
    [5 * 3600 + 10 * 60, "5h 10m"],
    [-30, "0m"],
  ])("formats %i seconds as %s", (seconds, expected) => {
    expect(formatWatchTime(seconds)).toBe(expected);
  });
});

describe("learner emails", () => {
  it("calls it a Refund Request and quotes the amount paid", () => {
    const email = buildRefundRequestedEmail({
      learnerName: "Liam",
      learnerEmail: "liam@example.com",
      courseTitle: "Introduction to TypeScript",
      amount: 7900,
    });
    expect(email.subject).toBe(
      "Refund Request received — Introduction to TypeScript"
    );
    expect(email.body).toContain("$79.00");
    expect(`${email.subject}\n${email.body}`).not.toMatch(/reversal/i);
  });

  it("gives the learner the admin's reason when declined", () => {
    const email = buildRefundDeclinedEmail({
      learnerName: "Liam",
      learnerEmail: "liam@example.com",
      courseTitle: "Introduction to TypeScript",
      declineReason: "You finished most of the course before asking.",
    });
    expect(email.body).toContain(
      "You finished most of the course before asking."
    );
  });
});
