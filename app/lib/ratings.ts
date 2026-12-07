import { sql } from "drizzle-orm";
import { courseRatings, enrollments } from "~/db/schema";

export const MIN_RATING = 1;
export const MAX_RATING = 5;

/**
 * A rating counts towards a course's average and count only while the person
 * who gave it is enrolled. A learner whose Refund was approved keeps their
 * rating on record, but it stops counting until they buy the course again.
 */
export function ratingCountsCondition() {
  return sql`exists (select 1 from ${enrollments} where ${enrollments.userId} = ${courseRatings.userId} and ${enrollments.courseId} = ${courseRatings.courseId})`;
}
