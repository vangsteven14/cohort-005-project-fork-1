import { RefundStatus } from "~/db/schema";
import { refundStatusLabel } from "~/lib/refunds";
import { cn } from "~/lib/utils";

export function RefundStatusBadge({ status }: { status: RefundStatus }) {
  const styles: Record<RefundStatus, string> = {
    [RefundStatus.Requested]:
      "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
    [RefundStatus.Approved]:
      "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
    [RefundStatus.Declined]:
      "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
    [RefundStatus.Withdrawn]: "bg-muted text-muted-foreground",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        styles[status]
      )}
    >
      {refundStatusLabel(status)}
    </span>
  );
}
