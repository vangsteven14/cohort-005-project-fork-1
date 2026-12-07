# Approving a Refund deletes the enrollment

When an admin approves a Refund Request, the learner's `enrollments` row is deleted in the same transaction, so they lose access to the course on their next page load. The Purchase and the Refund Request stay as the record of what happened, and lesson progress, quiz attempts, watch history and comments are kept so a learner who buys again picks up where they left off.

## Considered Options

- **A `refundedAt` flag on the enrollment.** Rejected: every route that checks access (thirteen at the time) would have to check the flag too, and missing one would leave a refunded learner with access.

## Consequences

- A refunded learner drops out of the instructor's student counts and analytics, which count enrollments. That is intended: they are no longer a student.
- The enrollment's `enrolledAt` and `completedAt` dates are lost. Buying again creates a fresh enrollment.
