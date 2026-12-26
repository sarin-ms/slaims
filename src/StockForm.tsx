import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleCheck } from "lucide-react";
import type { Lab } from "../shared/contracts";
import {
  stockInput,
  type Operation,
  type PostingReceipt,
  type StockCommand,
  type StockPosition,
} from "../shared/stock";
import { ApiError, client, request } from "./api";
import { dateLabel, unitLabel } from "./format";
import { Modal } from "./ui";

const titles = {
  receipt: "Receive goods",
  issue: "Issue stock",
  return: "Return unused stock",
};

export function StockForm({
  position,
  lab,
  actor,
  operation,
  issues,
  close,
}: {
  position: StockPosition;
  lab: Lab;
  actor: string;
  operation: Operation;
  issues: Map<string, number>;
  close: () => void;
}) {
  const line = operation === "receipt" ? position.delivery : undefined;
  const [amount, setAmount] = useState(
    line ? String(line.quantity) : position.kind === "incoming" ? "1" : "",
  );
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState(line?.archive ?? "");
  const [reference, setReference] = useState("");
  const [effectiveOn, setEffectiveOn] = useState("");
  const [verified, setVerified] = useState(false);
  const [issueReference, setIssue] = useState("");
  const [error, setError] = useState("");
  const [review, setReview] = useState<{
    command: StockCommand;
    before: number;
  }>();
  const refresh = () =>
    client.invalidateQueries({
      predicate: (query) =>
        ["stock", "inventory", "browse", "asset"].includes(
          String(query.queryKey[0]),
        ),
    });
  const post = useMutation({
    mutationFn: (command: StockCommand) =>
      request<PostingReceipt>(`/labs/${lab.id}/stock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      }),
    onSuccess: refresh,
    onError: async (cause) => {
      if (cause instanceof ApiError && cause.status < 500) {
        await refresh();
        setReview(undefined);
        setError(cause.message);
      } else {
        setError(
          "The posting result is unknown. Retry this submission to recover its receipt.",
        );
      }
    },
  });
  const { unit, balance } = position;
  const quantity = Number(amount);
  const limit =
    operation === "issue" ? balance : (issues.get(issueReference) ?? 0);
  const after =
    (review?.before ?? balance) +
    (operation === "issue" ? -quantity : quantity);
  const validQuantity = Number.isSafeInteger(quantity) && quantity > 0;
  function prepare(event: FormEvent) {
    event.preventDefault();
    if (operation === "return" && !issues.has(issueReference)) {
      setError("Choose an issue with units still outstanding.");
      return;
    }
    if (
      !validQuantity ||
      (operation !== "receipt" && quantity > limit) ||
      after > 2147483647
    ) {
      setError(
        operation === "receipt"
          ? "Enter a positive whole quantity within the stock limit."
          : limit === 0
            ? "No stock remains for this action."
            : `Enter a whole quantity between 1 and ${limit}.`,
      );
      return;
    }
    const result = stockInput.safeParse({
      commandId: crypto.randomUUID(),
      stockId: position.id,
      unit,
      quantity,
      operation,
      version: position.version,
      locationId: position.locationId,
      reason,
      evidence,
      ...(operation === "return" && { issueReference }),
      ...(operation === "receipt"
        ? {
            verified,
            ...(line && {
              delivery: {
                invoice: line.invoice,
                revision: line.revision,
                quarantined: 0,
              },
            }),
          }
        : {
            reference: reference || undefined,
            effectiveOn: effectiveOn || undefined,
          }),
    });
    if (!result.success) {
      setError(
        result.error.issues.some((issue) => issue.path[0] === "reference")
          ? "Use the operation prefix and 3 to 10 digits, or leave the reference blank."
          : "Enter a reason and a valid archive ID, such as LAB/26/104.",
      );
      return;
    }
    setError("");
    post.reset();
    setReview({ command: result.data, before: balance });
  }

  const receipt = post.data;
  return (
    <Modal
      title={receipt ? "Stock posted" : titles[operation]}
      close={() => {
        if (!post.isPending) close();
      }}
    >
      <p>
        {position.name} · {position.code}
        <br />
        {lab.name} · {position.location} · {actor}
      </p>
      {receipt ? (
        <>
          <div className="stock-confirmed" role="status">
            <CircleCheck />
            <strong>{receipt.reference}</strong>
            <span>
              Balance after posting · {receipt.balance}{" "}
              {unitLabel(receipt.balance, receipt.unit)}
            </span>
          </div>
          <Link
            className="button primary"
            to="/stock"
            search={{ lab: receipt.labId, stock: receipt.stockId }}
            onClick={close}
          >
            View register
          </Link>
        </>
      ) : review ? (
        <>
          <dl>
            {line && (
              <>
                <div>
                  <dt>Invoice</dt>
                  <dd>{line.invoice}</dd>
                </div>
                <div>
                  <dt>Folio</dt>
                  <dd>{line.folio}</dd>
                </div>
                <div>
                  <dt>Quarantined</dt>
                  <dd>0</dd>
                </div>
              </>
            )}
            {reference && (
              <div>
                <dt>Reference</dt>
                <dd>{reference}</dd>
              </div>
            )}
            {(line || effectiveOn) && (
              <div>
                <dt>Register date</dt>
                <dd>{dateLabel(line?.receivedOn ?? effectiveOn)}</dd>
              </div>
            )}
            <div>
              <dt>On hand before</dt>
              <dd>
                {review.before} {unitLabel(review.before, unit)}
              </dd>
            </div>
            <div>
              <dt>{line ? "Accepted" : "Quantity"}</dt>
              <dd>
                {quantity} {unitLabel(quantity, unit)}
              </dd>
            </div>
            {issueReference && (
              <div>
                <dt>Original issue</dt>
                <dd>{issueReference}</dd>
              </div>
            )}
            <div>
              <dt>Reason</dt>
              <dd>{review.command.reason}</dd>
            </div>
            <div>
              <dt>Evidence</dt>
              <dd>{review.command.evidence}</dd>
            </div>
            <div>
              <dt>Remaining after</dt>
              <dd>
                {after} {unitLabel(after, unit)}
              </dd>
            </div>
          </dl>
          <div className="record-actions">
            {!post.isError && (
              <button
                className="button"
                disabled={post.isPending}
                onClick={() => setReview(undefined)}
              >
                Edit
              </button>
            )}
            <button
              className="button primary"
              disabled={post.isPending}
              onClick={() => {
                setError("");
                post.mutate(review.command);
              }}
            >
              {post.isPending
                ? "Posting…"
                : post.isError
                  ? "Retry submission"
                  : "Confirm posting"}
            </button>
          </div>
        </>
      ) : (
        <form className="stock-form" onSubmit={prepare}>
          {operation === "return" && (
            <label className="stock-field">
              Original issue
              <select
                value={issueReference}
                required
                onChange={(event) => setIssue(event.target.value)}
              >
                <option value="">Select an issue</option>
                {Array.from(issues, ([ref, remaining]) => (
                  <option key={ref} value={ref}>
                    {ref} · {remaining} {unitLabel(remaining, unit)}
                  </option>
                ))}
              </select>
              {issueReference && (
                <small>
                  {limit} {unitLabel(limit, unit)} outstanding
                </small>
              )}
            </label>
          )}
          <label className="stock-field">
            {line ? "Accepted" : "Quantity"} ({unit})
            <input
              type="number"
              inputMode="numeric"
              step="1"
              min="1"
              required
              value={amount}
              readOnly={!!line || position.kind === "incoming"}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <div className="stock-preview" aria-live="polite">
            On hand · {balance} {unitLabel(balance, unit)}
            {validQuantity &&
              after >= 0 &&
              (operation !== "return" || quantity <= limit) && (
                <strong>
                  Remaining after · {after} {unitLabel(after, unit)}
                </strong>
              )}
            {validQuantity && after < 0 && (
              <strong>Quantity exceeds available stock.</strong>
            )}
            {operation === "return" && issueReference && quantity > limit && (
              <strong>
                Quantity exceeds this issue’s outstanding balance.
              </strong>
            )}
            {line && (
              <small>
                Quarantined 0 · {line.invoice} · {line.folio}
              </small>
            )}
          </div>
          {operation !== "receipt" && (
            <>
              <label className="stock-field">
                Register date
                <input
                  type="date"
                  min={position.history.at(-1)?.effectiveOn ?? undefined}
                  value={effectiveOn}
                  onChange={(event) => setEffectiveOn(event.target.value)}
                />
                <small>Leave blank for today.</small>
              </label>
              <label className="stock-field">
                Register reference
                <input
                  maxLength={13}
                  placeholder={operation === "issue" ? "IS-017" : "RT-034"}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
                <small>Leave blank to generate a reference.</small>
              </label>
            </>
          )}
          <label className="stock-field">
            Reason
            <input
              required
              maxLength={160}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <small>Visible to everyone with register access.</small>
          </label>
          <label className="stock-field">
            Evidence ID
            <input
              required
              maxLength={64}
              placeholder="LAB/26/104"
              readOnly={!!line}
              value={evidence}
              onChange={(event) => setEvidence(event.target.value)}
            />
            <small>Archive ID with letters, numbers, slashes or hyphens.</small>
          </label>
          {operation === "receipt" && (
            <label className="verify-stock">
              <input
                type="checkbox"
                required
                checked={verified}
                onChange={(event) => setVerified(event.target.checked)}
              />
              I verified the delivery, condition and accepted quantity.
            </label>
          )}
          <button
            className="button primary"
            type="submit"
            disabled={
              !position.reconciled ||
              position.kind === "asset" ||
              (!!line && line.state !== "matched")
            }
          >
            Review {operation}
          </button>
        </form>
      )}
      {error && (
        <p className="validation" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
