import { Link, isRouteErrorResponse, useSearchParams } from "react-router";
import type { Route } from "./+types/admin.refunds";
import { requireAdmin } from "~/lib/access.server";
import { listRefundRequests } from "~/lib/refunds.server";
import { formatWatchTime } from "~/lib/refunds";
import { formatPrice } from "~/lib/utils";
import { Card, CardContent } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { AlertTriangle, ReceiptText } from "lucide-react";
import { RefundStatusBadge } from "~/components/refund-status-badge";

type View = "open" | "resolved";

function parseView(value: string | null): View {
  return value === "resolved" ? "resolved" : "open";
}

export function meta() {
  return [
    { title: "Refund Requests — Cadence" },
    { name: "description", content: "Approve or decline Refund Requests" },
  ];
}

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const view = parseView(new URL(request.url).searchParams.get("view"));
  return { view, requests: listRefundRequests(view) };
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const th =
  "px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground";

export default function AdminRefunds({ loaderData }: Route.ComponentProps) {
  const { view, requests } = loaderData;
  const [, setSearchParams] = useSearchParams();

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Refund Requests</span>
      </nav>

      <div className="mb-8">
        <h1 className="text-3xl font-bold">Refund Requests</h1>
        <p className="mt-1 text-muted-foreground">
          Approve or decline what learners have asked for. Approving records the
          Refund and ends the learner's access; return the money by hand.
        </p>
      </div>

      <div className="mb-4 flex gap-2">
        {(["open", "resolved"] as const).map((option) => (
          <Button
            key={option}
            size="sm"
            variant={view === option ? "default" : "outline"}
            onClick={() =>
              setSearchParams(option === "open" ? {} : { view: option })
            }
          >
            {option === "open" ? "Open" : "Resolved"}
          </Button>
        ))}
      </div>

      {requests.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <ReceiptText className="mx-auto mb-3 size-8 text-muted-foreground/50" />
            <p className="text-muted-foreground">
              {view === "open"
                ? "No open Refund Requests."
                : "No resolved Refund Requests yet."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className={th}>Learner</th>
                    <th className={th}>Course</th>
                    <th className={th}>Paid</th>
                    <th className={th}>Requested</th>
                    <th className={th}>Lessons completed</th>
                    <th className={th}>Watched</th>
                    {view === "resolved" && <th className={th}>Outcome</th>}
                  </tr>
                </thead>
                <tbody>
                  {requests.map((request) => (
                    <tr
                      key={request.id}
                      className="border-b border-border last:border-0 hover:bg-muted/30"
                    >
                      <td className="px-4 py-3 text-sm">
                        <Link
                          to={`/admin/refunds/${request.id}`}
                          className="font-medium hover:underline"
                        >
                          {request.learnerName}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {request.learnerEmail}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {request.courseTitle}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {formatPrice(request.amountPaid)}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {formatDate(request.requestedAt)}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {request.usageNow.lessonsCompleted} of{" "}
                        {request.usageNow.lessonCount}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {formatWatchTime(request.usageNow.watchedSeconds)}
                      </td>
                      {view === "resolved" && (
                        <td className="px-4 py-3 text-sm">
                          <RefundStatusBadge status={request.status} />
                          <div className="mt-1 text-xs text-muted-foreground">
                            {formatDate(request.resolvedAt)}
                            {request.resolvedByName &&
                              ` by ${request.resolvedByName}`}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading Refund Requests.";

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
        <Link to="/">
          <Button>Go Home</Button>
        </Link>
      </div>
    </div>
  );
}
