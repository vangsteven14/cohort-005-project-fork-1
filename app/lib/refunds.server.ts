import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { db } from "~/db";
import {
  courses,
  enrollments,
  lessonProgress,
  LessonProgressStatus,
  lessons,
  modules,
  purchases,
  refunds,
  RefundStatus,
  users,
  videoWatchEvents,
} from "~/db/schema";
import {
  buildRefundApprovedEmail,
  buildRefundDeclinedEmail,
  logEmail,
  resolutionBlocker,
} from "~/lib/refunds";

// ─── Usage ───

function getLessonIdsForCourse(courseId: number): number[] {
  return db
    .select({ id: lessons.id })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .all()
    .map((row) => row.id);
}

export type CourseUsage = {
  watchedSeconds: number;
  lessonsCompleted: number;
  lessonCount: number;
};

/**
 * How much of a course a learner has used: the furthest point reached in each
 * lesson's video, summed, and the lessons they have completed.
 */
export function getCourseUsage(userId: number, courseId: number): CourseUsage {
  const lessonIds = getLessonIdsForCourse(courseId);
  if (lessonIds.length === 0) {
    return { watchedSeconds: 0, lessonsCompleted: 0, lessonCount: 0 };
  }

  const furthestPerLesson = db
    .select({
      furthest: sql<number>`max(${videoWatchEvents.positionSeconds})`,
    })
    .from(videoWatchEvents)
    .where(
      and(
        eq(videoWatchEvents.userId, userId),
        inArray(videoWatchEvents.lessonId, lessonIds)
      )
    )
    .groupBy(videoWatchEvents.lessonId)
    .all();

  const completed = db
    .select({ count: sql<number>`count(*)` })
    .from(lessonProgress)
    .where(
      and(
        eq(lessonProgress.userId, userId),
        eq(lessonProgress.status, LessonProgressStatus.Completed),
        inArray(lessonProgress.lessonId, lessonIds)
      )
    )
    .get();

  return {
    watchedSeconds: furthestPerLesson.reduce(
      (total, row) => total + row.furthest,
      0
    ),
    lessonsCompleted: completed?.count ?? 0,
    lessonCount: lessonIds.length,
  };
}

// ─── The learner's history with a course ───

/** Has this Purchase ever had a Refund Request, in any state? */
export function purchaseHasRefundRequest(purchaseId: number): boolean {
  return !!db
    .select({ id: refunds.id })
    .from(refunds)
    .where(eq(refunds.purchaseId, purchaseId))
    .get();
}

/** Has this learner ever been given a Refund for this course? */
export function hasBeenRefundedForCourse(
  userId: number,
  courseId: number
): boolean {
  return !!db
    .select({ id: refunds.id })
    .from(refunds)
    .innerJoin(purchases, eq(refunds.purchaseId, purchases.id))
    .where(
      and(
        eq(purchases.userId, userId),
        eq(purchases.courseId, courseId),
        eq(refunds.status, RefundStatus.Approved)
      )
    )
    .get();
}

/**
 * The most recent resolved (approved or declined) Refund Request on any of the
 * learner's Purchases of this course, for the course page.
 */
export function getLatestRefundOutcome(userId: number, courseId: number) {
  return (
    db
      .select({
        status: refunds.status,
        amountRefunded: refunds.amountRefunded,
        declineReason: refunds.declineReason,
        resolvedAt: refunds.resolvedAt,
      })
      .from(refunds)
      .innerJoin(purchases, eq(refunds.purchaseId, purchases.id))
      .where(
        and(
          eq(purchases.userId, userId),
          eq(purchases.courseId, courseId),
          inArray(refunds.status, [
            RefundStatus.Approved,
            RefundStatus.Declined,
          ])
        )
      )
      .orderBy(desc(refunds.resolvedAt))
      .get() ?? null
  );
}

// ─── The admin refunds screen ───

const resolver = alias(users, "resolver");

function refundRequestQuery() {
  return db
    .select({
      id: refunds.id,
      status: refunds.status,
      reason: refunds.reason,
      requestedAt: refunds.requestedAt,
      resolvedAt: refunds.resolvedAt,
      amountRefunded: refunds.amountRefunded,
      declineReason: refunds.declineReason,
      watchedSecondsAtRequest: refunds.watchedSecondsAtRequest,
      lessonsCompletedAtRequest: refunds.lessonsCompletedAtRequest,
      purchaseId: purchases.id,
      amountPaid: purchases.amountPaid,
      purchasedAt: purchases.createdAt,
      learnerId: users.id,
      learnerName: users.name,
      learnerEmail: users.email,
      courseId: courses.id,
      courseTitle: courses.title,
      courseSlug: courses.slug,
      resolvedByName: resolver.name,
    })
    .from(refunds)
    .innerJoin(purchases, eq(refunds.purchaseId, purchases.id))
    .innerJoin(users, eq(purchases.userId, users.id))
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .leftJoin(resolver, eq(refunds.resolvedByUserId, resolver.id));
}

export type RefundRequestRow = ReturnType<typeof listRefundRequests>[number];

/** Open requests oldest first, or resolved ones most recently resolved first. */
export function listRefundRequests(view: "open" | "resolved") {
  const rows =
    view === "open"
      ? refundRequestQuery()
          .where(eq(refunds.status, RefundStatus.Requested))
          .orderBy(asc(refunds.requestedAt))
          .all()
      : refundRequestQuery()
          .where(ne(refunds.status, RefundStatus.Requested))
          .orderBy(desc(refunds.resolvedAt), desc(refunds.requestedAt))
          .all();

  return rows.map((row) => ({
    ...row,
    usageNow: getCourseUsage(row.learnerId, row.courseId),
  }));
}

export function getRefundRequest(id: number) {
  const row = refundRequestQuery().where(eq(refunds.id, id)).get();
  if (!row) return null;
  return { ...row, usageNow: getCourseUsage(row.learnerId, row.courseId) };
}

export function countOpenRefundRequests(): number {
  return (
    db
      .select({ count: sql<number>`count(*)` })
      .from(refunds)
      .where(eq(refunds.status, RefundStatus.Requested))
      .get()?.count ?? 0
  );
}

export type ResolveResult = { ok: true } | { ok: false; error: string };

/**
 * Approve a Refund Request: record a Refund of the amount paid and end the
 * learner's access by deleting their enrollment (ADR 0002). Progress, quiz
 * attempts, watch history, comments and the rating are kept. The money itself
 * is returned by hand, outside the app.
 */
export function approveRefundRequest(
  refundId: number,
  adminUserId: number
): ResolveResult {
  const request = getRefundRequest(refundId);
  if (!request) return { ok: false, error: "Refund Request not found." };

  const blocker = resolutionBlocker({
    status: request.status,
    learnerUserId: request.learnerId,
    adminUserId,
  });
  if (blocker) return { ok: false, error: blocker };

  const resolved = db.transaction((tx) => {
    // The status guard makes this the only resolution that wins if two admins
    // act at once.
    const updated = tx
      .update(refunds)
      .set({
        status: RefundStatus.Approved,
        amountRefunded: request.amountPaid,
        resolvedAt: new Date().toISOString(),
        resolvedByUserId: adminUserId,
      })
      .where(
        and(eq(refunds.id, refundId), eq(refunds.status, RefundStatus.Requested))
      )
      .returning({ id: refunds.id })
      .get();

    if (!updated) return false;

    tx.delete(enrollments)
      .where(
        and(
          eq(enrollments.userId, request.learnerId),
          eq(enrollments.courseId, request.courseId)
        )
      )
      .run();

    return true;
  });

  if (!resolved) return alreadyResolved(refundId);

  logEmail(
    buildRefundApprovedEmail({
      learnerName: request.learnerName,
      learnerEmail: request.learnerEmail,
      courseTitle: request.courseTitle,
      amount: request.amountPaid,
    })
  );

  return { ok: true };
}

/** Decline a Refund Request. The learner keeps access; the decision is final. */
export function declineRefundRequest(
  refundId: number,
  adminUserId: number,
  declineReason: string
): ResolveResult {
  const request = getRefundRequest(refundId);
  if (!request) return { ok: false, error: "Refund Request not found." };

  const blocker = resolutionBlocker({
    status: request.status,
    learnerUserId: request.learnerId,
    adminUserId,
  });
  if (blocker) return { ok: false, error: blocker };

  const updated = db
    .update(refunds)
    .set({
      status: RefundStatus.Declined,
      declineReason,
      resolvedAt: new Date().toISOString(),
      resolvedByUserId: adminUserId,
    })
    .where(
      and(eq(refunds.id, refundId), eq(refunds.status, RefundStatus.Requested))
    )
    .returning({ id: refunds.id })
    .get();

  if (!updated) return alreadyResolved(refundId);

  logEmail(
    buildRefundDeclinedEmail({
      learnerName: request.learnerName,
      learnerEmail: request.learnerEmail,
      courseTitle: request.courseTitle,
      declineReason,
    })
  );

  return { ok: true };
}

function alreadyResolved(refundId: number): ResolveResult {
  const now = getRefundRequest(refundId);
  const by = now?.resolvedByName ? ` by ${now.resolvedByName}` : "";
  return {
    ok: false,
    error: `This Refund Request was already resolved${by}.`,
  };
}
