import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueries } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  PackageCheck,
} from "lucide-react";
import type { Lab, Session } from "../shared/contracts";
import {
  operationNames,
  outstandingIssues,
  type Delivery,
  type Operation,
  type Register,
  type StockPosition,
} from "../shared/stock";
import { client, request } from "./api";
import { dateLabel, unitLabel } from "./format";
import { Problem, Status } from "./ui";
import { StockForm } from "./StockForm";
import "./stock.css";

export function Stock({
  session,
  labs,
  stockId,
  labId,
}: {
  session: Session;
  labs: Lab[];
  stockId?: string;
  labId?: string;
}) {
  const navigate = useNavigate();
  const registers = useQueries({
    queries: labs.map((lab) => ({
      queryKey: ["stock", session.college.id, session.user.id, lab.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        request<Register>(`/labs/${encodeURIComponent(lab.id)}/stock`, {
          signal,
        }),
      staleTime: 0,
    })),
  });
  const failed = registers.find((result) => result.error);
  if (failed?.error)
    return <Problem error={failed.error} retry={failed.refetch} />;
  if (registers.some((result) => result.isPending))
    return <Status>Loading register…</Status>;
  const entries = registers.flatMap(
    (query, index) =>
      query.data?.positions.map((position) => ({
        position,
        lab: labs[index],
      })) ?? [],
  );
  const selected =
    stockId === undefined
      ? (entries.find(
          ({ position }) => position.kind !== "lot" && position.delivery,
        ) ?? entries[0])
      : entries.find((entry) => entry.position.id === stockId);
  return (
    <>
      <h1>Stock register</h1>
      <p>Synthetic pilot · The college register remains authoritative.</p>
      {entries.length ? (
        <label className="stock-field stock-select">
          Item and location
          <select
            value={selected?.position.id ?? ""}
            onChange={(event) => {
              void navigate({
                to: "/stock",
                search: { lab: labId, stock: event.target.value },
              });
            }}
          >
            {!selected && (
              <option value="" disabled>
                Select an item
              </option>
            )}
            {labs.map((lab, index) => (
              <optgroup key={lab.id} label={lab.name}>
                {registers[index].data?.positions.map((position) => (
                  <option key={position.id} value={position.id}>
                    {position.name} · {position.code} · {position.location}
                    {position.delivery &&
                      position.delivery.state !== "accepted" &&
                      " · Awaiting receipt"}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      ) : (
        <div className="state">
          <BookOpen />
          No stock registered in this laboratory.
        </div>
      )}
      {selected ? (
        <RegisterView
          key={selected.position.id}
          session={session}
          {...selected}
        />
      ) : (
        entries.length > 0 && (
          <p role="alert">Choose an item in the selected laboratories.</p>
        )
      )}
    </>
  );
}

function RegisterView({
  position,
  lab,
  session,
}: {
  position: StockPosition;
  lab: Lab;
  session: Session;
}) {
  const [action, setAction] = useState<Operation>();
  const { kind, history, balance, unit, delivery, registerFrom } = position;
  const awaiting = delivery && delivery.state !== "accepted";
  const totals = { opening: 0, receipt: 0, issue: 0, return: 0 };
  for (const row of history) {
    const carried =
      registerFrom && row.effectiveOn && row.effectiveOn < registerFrom;
    totals[carried ? "opening" : row.operation] += row.delta;
  }
  const issues = outstandingIssues(history);
  return (
    <>
      <section className="panel stock-summary">
        <div className="stock-title">
          <div>
            <small>
              {lab.name} · {position.location}
            </small>
            <h2>{position.name}</h2>
            <p>
              {kind === "lot" ? "Lot" : "Tag"} {position.code} ·{" "}
              {position.itemCode}
            </p>
          </div>
          <div className="on-hand">
            <small>On hand</small>
            <strong>{balance}</strong> {unitLabel(balance, unit)}
          </div>
        </div>
        {registerFrom && (
          <small className="period">
            From {dateLabel(registerFrom)} · Earlier movements are included in
            opening.
          </small>
        )}
        <div className="stock-totals">
          {Object.entries(totals).map(([key, quantity]) => (
            <div key={key}>
              <small>{operationNames[key as keyof typeof totals]}</small>
              <strong>
                {key !== "opening" && quantity > 0 ? "+" : ""}
                {quantity}
              </strong>
            </div>
          ))}
        </div>
        {!position.reconciled && (
          <p role="alert">
            The register and inventory disagree. Ask Stores to reconcile this
            position before posting.
          </p>
        )}
        {kind === "asset" && (
          <Link
            className="button"
            to="/inventory/$labId/$assetId"
            params={{ labId: lab.id, assetId: position.id }}
          >
            View asset record <ArrowUpRight />
          </Link>
        )}
        {lab.canPostStock && position.reconciled && awaiting && (
          <DeliveryReview
            key={delivery.revision}
            lab={lab}
            position={position}
            delivery={delivery}
            accept={() => setAction("receipt")}
          />
        )}
        {lab.canPostStock &&
          position.reconciled &&
          kind !== "asset" &&
          !awaiting && (
            <div className="record-actions">
              {kind === "lot" && (
                <>
                  <button
                    className="button primary"
                    disabled={balance === 0}
                    onClick={() => setAction("issue")}
                  >
                    <ArrowUpRight /> Issue
                  </button>
                  <button
                    className="button"
                    disabled={!issues.size}
                    onClick={() => setAction("return")}
                  >
                    <ArrowDownLeft /> Return
                  </button>
                </>
              )}
              {!delivery && (
                <button
                  className={kind === "incoming" ? "button primary" : "button"}
                  onClick={() => setAction("receipt")}
                >
                  <PackageCheck /> Receive
                </button>
              )}
            </div>
          )}
      </section>
      <section id="register-history" className="panel movements">
        <h2>Register history</h2>
        {history.length ? (
          <ol>
            {history.map((row) => (
              <li key={row.reference}>
                <div>
                  <strong>
                    {operationNames[row.operation]} · {row.reference}
                  </strong>
                  <small>
                    {row.effectiveOn
                      ? dateLabel(row.effectiveOn)
                      : "Date unknown"}
                  </small>
                  {row.issueReference && (
                    <small>Against {row.issueReference}</small>
                  )}
                </div>
                <div>
                  {row.reason}
                  <small>
                    {row.actor} · {row.location}
                  </small>
                  {row.evidence && <small>Evidence {row.evidence}</small>}
                  {delivery && row.reference === delivery.folio && (
                    <small>Invoice {delivery.invoice}</small>
                  )}
                </div>
                <div className="stock-delta">
                  <strong className={row.delta < 0 ? "outgoing" : "incoming"}>
                    {row.delta > 0 ? "+" : ""}
                    {row.delta} {unitLabel(row.delta, unit)}
                  </strong>
                  <small>Balance {row.balance}</small>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p>Awaiting verified receipt. No movements posted.</p>
        )}
      </section>
      {action && (
        <StockForm
          position={position}
          lab={lab}
          actor={session.user.name}
          operation={action}
          issues={issues}
          close={() => setAction(undefined)}
        />
      )}
    </>
  );
}

function DeliveryReview({
  lab,
  position,
  delivery,
  accept,
}: {
  lab: Lab;
  position: StockPosition;
  delivery: Delivery;
  accept: () => void;
}) {
  const [invoice, setInvoice] = useState("");
  const { state, revision, quantity } = delivery;
  const check = useMutation({
    mutationFn: (next: "matched" | "quarantined" | "pending") =>
      request(`/labs/${lab.id}/stock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "check",
          stockId: position.id,
          locationId: position.locationId,
          revision,
          state: next,
          invoice: state === "pending" ? invoice : delivery.invoice,
        }),
      }),
    onSettled: () => client.invalidateQueries({ queryKey: ["stock"] }),
  });
  return (
    <section className="delivery">
      <h2>Goods receipt</h2>
      <p>
        {dateLabel(delivery.receivedOn)} · {quantity}{" "}
        {unitLabel(quantity, position.unit)} · {delivery.folio}
        {delivery.serialNumber && ` · ${delivery.serialNumber}`}
      </p>
      {state === "pending" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            check.mutate("matched");
          }}
        >
          <label className="stock-field">
            Invoice reference
            <input
              required
              maxLength={64}
              autoComplete="off"
              value={invoice}
              placeholder={delivery.invoice}
              onChange={(event) => setInvoice(event.target.value)}
            />
          </label>
          <button className="button primary" disabled={check.isPending}>
            Save match
          </button>
          <small>
            Match the sample invoice {delivery.invoice}. Saving adds no stock.
          </small>
        </form>
      ) : (
        <>
          <p role="status">
            {delivery.invoice} ·{" "}
            {state === "quarantined"
              ? `Quarantined ${quantity} · Accepted 0`
              : "Invoice matched · Awaiting verification"}
          </p>
          <div className="record-actions">
            {state === "matched" ? (
              <>
                <button
                  className="button primary"
                  disabled={check.isPending}
                  onClick={accept}
                >
                  <PackageCheck /> Receive
                </button>
                <button
                  className="button"
                  disabled={check.isPending}
                  onClick={() => check.mutate("quarantined")}
                >
                  Quarantine all
                </button>
              </>
            ) : (
              <button
                className="button"
                disabled={check.isPending}
                onClick={() => check.mutate("pending")}
              >
                Reset example
              </button>
            )}
            <Link
              className="button"
              to="/stock"
              search={{ lab: lab.id, stock: position.id }}
              hash="register-history"
            >
              View register
            </Link>
          </div>
        </>
      )}
      {check.error && (
        <p className="validation" role="alert">
          {check.error.message}
        </p>
      )}
    </section>
  );
}
