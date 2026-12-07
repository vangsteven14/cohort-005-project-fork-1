import { useEffect, useState } from "react";
import { Link, data, isRouteErrorResponse, useFetcher } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import type { Route } from "./+types/admin.refunds.$refundId";
import { requireAdmin } from "~/lib/access.server";
import {
  approveRefundRequest,
  declineRefundRequest,
  getRefundRequest,
} from "~/lib/refunds.server";
import {
  DECLINE_REASON_MAX_LENGTH,
  DECLINE_REASON_MIN_LENGTH,
  formatWatchTime,
  resolutionBlocker,
} from "~/lib/refunds";
import { parseFormData, parseParams } from "~/lib/validation";
import { formatPrice } from "~/lib/utils";
import { RefundStatus } from "~/db/schema";
import { Card, CardContent, CardHeader } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { RefundStatusBadge } from "~/components/refund-status-badge";
import { AlertTriangle, ArrowRight } from "lucide-react";

const paramsSchema = z.object({
  refundId: z.coerce.number().int().positive(),
});

const actionSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("approve") }),
  z.object({
    intent: z.literal("decline"),
    declineReason: z
      .string()
      .trim()
      .min(
        DECLINE_REASON_MIN_LENGTH,
        "Tell the learner why their request was declined."
      )
      .max(
        DECLINE_REASON_MAX_LENGTH,
        `Keep the reason under ${DECLINE_REASON_MAX_LENGTH} characters.`
      ),
  }),
]);

type ActionData = { ok: true } | { ok: false; error: string };

export function meta({ loaderData }: Route.MetaArgs) {
  const name = loaderData?.request.learnerName ?? "Refund Request";
  return [{ title: `Refund Request — ${name} — Cadence` }];
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const { userId } = await requireAdmin(request);
  const { refundId } = parseParams(params, paramsSchema);
  const refundRequest = getRefundRequest(refundId);

  if (!refundRequest) {
    throw data("Refund Request not found.", { status: 404 });
  }

  return {
    request: refundRequest,
    blocker: resolutionBlocker({
      status: refundRequest.status,
      learnerUserId: refundRequest.learnerId,
      adminUserId: userId,
    }),
  };
}

export async function action({ params, request }: Route.ActionArgs) {
  const { userId } = await requireAdmin(request);
  const { refundId } = parseParams(params, paramsSchema);

  const parsed = parseFormData(await request.formData(), actionSchema);
  if (!parsed.success) {
    return data<ActionData>(
      {
        ok: false,
        error: Object.values(parsed.errors)[0] ?? "Invalid input.",
      },
      { status: 400 }
    );
  }

  const result =
    parsed.data.intent === "approve"
      ? approveRefundRequest(refundId, userId)
      : declineRefundRequest(refundId, userId, parsed.data.declineReason);

  if (!result.ok) {
    return data<ActionData>(result, { status: 409 });
  }
  return { ok: true } satisfies ActionData;
}

function formatDateTime(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function UsageRow({
  label,
  then,
  now,
}: {
  label: string;
  then: string;
  now: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-2 font-medium">
        <span className={then === "Not recorded" ? "text-muted-foreground" : ""}>
          {then}
        </span>
        <ArrowRight className="size-3.5 text-muted-foreground" />
        <span>{now}</span>
      </span>
    </div>
  );
}

export default function AdminRefundRequest({
  loaderData,
}: Route.ComponentProps) {
  const { request, blocker } = loaderData;
  const isOpen = request.status === RefundStatus.Requested;
  const { usageNow } = request;

  const lessonsThen =
    request.lessonsCompletedAtRequest === null
      ? "Not recorded"
      : `${request.lessonsCompletedAtRequest} of ${usageNow.lessonCount}`;
  const watchedThen =
    request.watchedSecondsAtRequest === null
      ? "Not recorded"
      : formatWatchTime(request.watchedSecondsAtRequest);

  return (
    <div className="mx-auto max-w-3xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <Link
          to={isOpen ? "/admin/refunds" : "/admin/refunds?view=resolved"}
          className="hover:text-foreground"
        >
          Refund Requests
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">{request.learnerName}</span>
      </nav>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{request.learnerName}</h1>
          <p className="text-muted-foreground">{request.learnerEmail}</p>
        </div>
        <RefundStatusBadge status={request.status} />
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <h2 className="font-semibold">Purchase</h2>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>
              <Link
                to={`/courses/${request.courseSlug}`}
                className="font-medium hover:underline"
              >
                {request.courseTitle}
              </Link>
            </p>
            <p className="text-muted-foreground">
              Paid {formatPrice(request.amountPaid)} on{" "}
              {formatDateTime(request.purchasedAt)}
            </p>
            <p className="text-muted-foreground">
              Requested on {formatDateTime(request.requestedAt)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-semibold">The learner's reason</h2>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-line text-sm">{request.reason}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-semibold">Usage</h2>
            <p className="text-sm text-muted-foreground">
              When they asked → now. The learner keeps full access while the
              request is open.
            </p>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            <UsageRow
              label="Lessons completed"
              then={lessonsThen}
              now={`${usageNow.lessonsCompleted} of ${usageNow.lessonCount}`}
            />
            <UsageRow
              label="Watched"
              then={watchedThen}
              now={formatWatchTime(usageNow.watchedSeconds)}
            />
          </CardContent>
        </Card>

        {isOpen ? (
          <ResolvePanel
            amountPaid={request.amountPaid}
            blocker={blocker}
          />
        ) : (
          <Resolution request={request} />
        )}
      </div>
    </div>
  );
}

function Resolution({
  request,
}: {
  request: Route.ComponentProps["loaderData"]["request"];
}) {
  return (
    <Card>
      <CardHeader>
        <h2 className="font-semibold">Outcome</h2>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {request.status === RefundStatus.Approved && (
          <p>
            Refunded {formatPrice(request.amountRefunded)}. The learner's
            access to the course ended.
          </p>
        )}
        {request.status === RefundStatus.Declined && (
          <>
            <p>Declined. The reason given to the learner:</p>
            <p className="whitespace-pre-line rounded-md bg-muted/50 p-3">
              {request.declineReason}
            </p>
          </>
        )}
        {request.status === RefundStatus.Withdrawn && (
          <p>The learner withdrew this request.</p>
        )}
        {request.resolvedAt && (
          <p className="text-muted-foreground">
            {formatDateTime(request.resolvedAt)}
            {request.resolvedByName && ` by ${request.resolvedByName}`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ResolvePanel({
  amountPaid,
  blocker,
}: {
  amountPaid: number;
  blocker: string | null;
}) {
  const fetcher = useFetcher<ActionData>();
  const [isDeclining, setIsDeclining] = useState(false);
  const isSubmitting = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if (fetcher.data.ok) {
      toast.success("Refund Request resolved.");
    } else {
      toast.error(fetcher.data.error);
    }
  }, [fetcher.state, fetcher.data]);

  if (blocker) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {blocker}
        </CardContent>
      </Card>
    );
  }

  const approveLabel = `Record refund of ${formatPrice(amountPaid)}`;

  return (
    <Card>
      <CardHeader>
        <h2 className="font-semibold">Decide</h2>
        <p className="text-sm text-muted-foreground">
          Both decisions are final. Approving records the Refund and ends the
          learner's access straight away; their progress is kept. Return the
          money by hand.
        </p>
      </CardHeader>
      <CardContent>
        {isDeclining ? (
          <fetcher.Form
            method="post"
            className="space-y-3"
            onSubmit={(event) => {
              if (!window.confirm("Decline this Refund Request? This is final.")) {
                event.preventDefault();
              }
            }}
          >
            <input type="hidden" name="intent" value="decline" />
            <label htmlFor="declineReason" className="text-sm font-medium">
              Reason for the learner
            </label>
            <Textarea
              id="declineReason"
              name="declineReason"
              required
              minLength={DECLINE_REASON_MIN_LENGTH}
              maxLength={DECLINE_REASON_MAX_LENGTH}
              rows={4}
              placeholder="This is shown to the learner on the course page and in their email."
            />
            <div className="flex gap-2">
              <Button type="submit" variant="destructive" disabled={isSubmitting}>
                {isSubmitting ? "Declining..." : "Decline"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsDeclining(false)}
                disabled={isSubmitting}
              >
                Back
              </Button>
            </div>
          </fetcher.Form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <fetcher.Form
              method="post"
              onSubmit={(event) => {
                if (
                  !window.confirm(
                    `${approveLabel}? The learner loses access to the course now. This is final.`
                  )
                ) {
                  event.preventDefault();
                }
              }}
            >
              <input type="hidden" name="intent" value="approve" />
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Approving..." : approveLabel}
              </Button>
            </fetcher.Form>
            <Button
              variant="outline"
              onClick={() => setIsDeclining(true)}
              disabled={isSubmitting}
            >
              Decline…
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading this Refund Request.";

  if (isRouteErrorResponse(error)) {
    title =
      error.status === 401
        ? "Sign in required"
        : error.status === 403
          ? "Access denied"
          : `Error ${error.status}`;
    message = typeof error.data === "string" ? error.data : error.statusText;
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <Link to="/admin/refunds">
          <Button>Back to Refund Requests</Button>
        </Link>
      </div>
    </div>
  );
}
