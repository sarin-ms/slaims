import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Printer, Tags } from "lucide-react";
import type {
  Asset,
  AssetDetail,
  Condition,
  LabelPreview,
  LookupInput,
  Session,
} from "../shared/contracts";
import { ApiError, request } from "./api";
import { dateLabel } from "./format";
import { Modal, Problem, Status } from "./ui";

const conditions: Record<Condition, string> = {
  working: "Working",
  in_repair: "In repair",
  faulty: "Faulty",
};

export function Badge({ condition }: { condition: Condition }) {
  return (
    <span className={"badge " + condition}>
      <i />
      {conditions[condition]}
    </span>
  );
}

export function Picture({ asset }: { asset: Pick<Asset, "kind"> }) {
  return (
    <img className="equipment" alt="" src={`/equipment/${asset.kind}.svg`} />
  );
}

type Source = LookupInput | { kind: "id"; labId: string; value: string };

export function AssetRecord({
  source,
  session,
}: {
  source: Source;
  session: Session;
}) {
  const [preview, setPreview] = useState(false);
  const result = useQuery({
    queryKey: ["asset", session.college.id, session.user.id, source],
    queryFn: ({ signal }) =>
      source.kind === "id"
        ? request<AssetDetail>(
            `/labs/${encodeURIComponent(source.labId)}/assets/${encodeURIComponent(source.value)}`,
            { signal },
          )
        : request<AssetDetail>("/lookup", {
            signal,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(source),
          }),
    staleTime: 0,
    gcTime: 0,
  });
  if (result.isPending) return <Status>Loading asset…</Status>;
  if (
    result.error instanceof ApiError &&
    [404, 422].includes(result.error.status)
  ) {
    return (
      <div className="state" role="alert">
        <h2>
          {result.error.status === 404
            ? "Asset not found"
            : "Check the asset identifier"}
        </h2>
        <p>
          {source.kind === "id"
            ? "Check the record link and laboratory."
            : result.error.message}
        </p>
      </div>
    );
  }
  if (result.error)
    return <Problem error={result.error} retry={result.refetch} />;

  const { asset, history } = result.data;
  const lab = session.labs.find((entry) => entry.id === asset.labId);
  return (
    <>
      <div className="asset-detail">
        <Picture asset={asset} />
        <h2>{asset.name}</h2>
        <p>
          {asset.model} · {asset.tag}
        </p>
        <Badge condition={asset.condition} />
      </div>
      <dl>
        <div>
          <dt>Laboratory</dt>
          <dd>{lab?.name ?? asset.labId}</dd>
        </div>
        <div>
          <dt>Position</dt>
          <dd>{asset.location}</dd>
        </div>
        <div>
          <dt>Asset ID</dt>
          <dd>{asset.id}</dd>
        </div>
        <div>
          <dt>Catalogue item</dt>
          <dd>{asset.itemCode ?? "Unknown"}</dd>
        </div>
        <div>
          <dt>Serial number</dt>
          <dd>{asset.serialNumber ?? "Unknown"}</dd>
        </div>
        <div>
          <dt>Purchase date</dt>
          <dd>{dateLabel(asset.purchasedOn)}</dd>
        </div>
      </dl>
      <section className="asset-history">
        <h2>History</h2>
        {history.length ? (
          <ol>
            {history.map((event) => (
              <li key={event.id}>
                <strong>{event.title}</strong>
                <small>
                  {event.occurredOn
                    ? dateLabel(event.occurredOn)
                    : "Date unknown"}
                </small>
                <p>{event.notes}</p>
                {event.registerReference && (
                  <p>
                    <Link
                      to="/stock"
                      search={{ lab: asset.labId, stock: asset.id }}
                      hash="register-history"
                    >
                      Register reference {event.registerReference}
                    </Link>
                  </p>
                )}
                {event.archiveReference && (
                  <p>Archive reference {event.archiveReference}</p>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p>No history recorded for this asset.</p>
        )}
      </section>
      <div className="record-actions">
        <Link
          className="button"
          to="/stock"
          search={{ lab: asset.labId, stock: asset.id }}
        >
          Stock register
        </Link>
        {lab?.canPreviewLabels && (
          <button className="button" onClick={() => setPreview(true)}>
            <Tags /> Preview label
          </button>
        )}
        {source.kind !== "id" && (
          <Link
            className="button"
            to="/inventory/$labId/$assetId"
            params={{ labId: asset.labId, assetId: asset.id }}
          >
            Open asset record
          </Link>
        )}
      </div>
      {preview && lab?.canPreviewLabels && (
        <Modal title="Preview label" close={() => setPreview(false)}>
          <Label session={session} labId={asset.labId} assetId={asset.id} />
        </Modal>
      )}
    </>
  );
}

export function Label({
  session,
  labId,
  assetId,
}: {
  session: Session;
  labId: string;
  assetId: string;
}) {
  const result = useQuery({
    queryKey: ["label", session.college.id, session.user.id, labId, assetId],
    queryFn: ({ signal }) =>
      request<LabelPreview>(`/labs/${labId}/labels/${assetId}`, { signal }),
    gcTime: 0,
    staleTime: 0,
  });
  if (result.error)
    return <Problem error={result.error} retry={result.refetch} />;
  if (result.isPending) return <Status>Loading label…</Status>;
  const {
    asset: { name, model, tag },
    qr,
  } = result.data;
  const rows = qr?.modules.split("\n") ?? [];
  const size = rows.length + 8;
  const points = rows
    .flatMap((row, y) =>
      Array.from(row, (module, x) =>
        module === "1" ? `M${x + 4} ${y + 4}h1v1h-1z` : "",
      ),
    )
    .join("");
  return (
    <>
      <div className="label-preview">
        <span>
          <img alt="" src="/slaims.svg" width="22" />
          {session.college.name} · Synthetic sample
        </span>
        {qr && (
          <svg
            role="img"
            aria-label={`QR code for ${tag}`}
            width="152"
            height="152"
            viewBox={`0 0 ${size} ${size}`}
            shapeRendering="crispEdges"
          >
            <rect width={size} height={size} fill="white" />
            <path d={points} fill="black" />
          </svg>
        )}
        <strong>{tag}</strong>
        <span>
          {name} · {model}
        </span>
      </div>
      {qr && (
        <div className="record-actions">
          <button className="button" onClick={() => window.print()}>
            <Printer /> Print QR label
          </button>
          <Link className="button" to="/lookup" hash={qr.locator}>
            Open sample scan
          </Link>
        </div>
      )}
    </>
  );
}
