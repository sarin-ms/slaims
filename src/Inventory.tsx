import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  ArrowRight,
  Box,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  ScanLine,
  Search,
  SlidersHorizontal,
  Tags,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import type {
  Condition,
  ConditionCounts,
  ConsumableLot,
  InventoryPage,
  Lab,
  Session,
} from "../shared/contracts";
import { AssetRecord, Badge, Label, Picture } from "./AssetRecord";
import { dateLabel } from "./format";
import { Lookup } from "./Lookup";
import { request, useInventory, type Equipment } from "./api";
import { Modal, Problem, Status } from "./ui";

const states = {
  all: { title: "Registered assets", Icon: Box },
  working: { title: "Working", Icon: CircleCheck },
  in_repair: { title: "In repair", Icon: Wrench },
  faulty: { title: "Faulty", Icon: TriangleAlert },
};
type Filter = "all" | Condition;
const filters = Object.keys(states) as Filter[];
type Collection = { assets: Equipment[]; labs: Lab[] };

function Summary({
  counts,
  active,
  select,
}: {
  counts: ConditionCounts;
  active?: Filter;
  select?: (value: Filter) => void;
}) {
  return (
    <div className="summary">
      {filters.map((key) => {
        const { title, Icon } = states[key];
        const content = (
          <>
            <span>{title}</span>
            <b>{counts[key]}</b>
            <span className={"tile " + key}>
              <Icon />
            </span>
          </>
        );
        return select ? (
          <button
            key={key}
            className="metric"
            aria-pressed={active === key}
            onClick={() => select(active === key ? "all" : key)}
          >
            {content}
          </button>
        ) : (
          <div key={key} className="metric">
            {content}
          </div>
        );
      })}
    </div>
  );
}

const features = tableFeatures({});
const column = createColumnHelper<typeof features, Equipment>();
const columns = column.columns([
  column.accessor("name", {
    header: "Equipment",
    cell: ({ row: { original: a } }) => (
      <div className="equipment-name">
        <Picture asset={a} />
        <span>
          <button className="view" aria-label={"View " + a.name + " " + a.tag}>
            {a.name}
          </button>
          <small>{a.model}</small>
        </span>
      </div>
    ),
  }),
  column.accessor("tag", { header: "Asset ID" }),
  column.accessor((a) => a.lab.name, {
    id: "lab",
    header: "Laboratory",
    cell: ({ row: { original: a } }) => (
      <span className="location">
        {a.lab.name}
        <small>{a.location}</small>
      </span>
    ),
  }),
  column.accessor("condition", {
    header: "Condition",
    cell: ({ row }) => <Badge condition={row.original.condition} />,
  }),
]);

function EquipmentList({
  rows,
  view,
}: {
  rows: Equipment[];
  view: (asset: Equipment) => void;
}) {
  const table = useTable({
    features,
    columns,
    data: rows,
    getRowId: (asset) => asset.id,
  });
  return (
    <table aria-label="Equipment records">
      <thead>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id}>
            {group.headers.map((header) => (
              <th key={header.id} scope="col">
                <table.FlexRender header={header} />
              </th>
            ))}
            <th aria-label="Details" />
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id} onClick={() => view(row.original)}>
            {row.getAllCells().map((cell) => (
              <td key={cell.id}>
                <table.FlexRender cell={cell} />
              </td>
            ))}
            <td aria-hidden="true">
              <ChevronRight />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Inventory({
  session,
  labs,
  labId,
}: {
  session: Session;
  labs: Lab[];
  labId?: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [type, setType] = useState<"assets" | "lots">("assets");
  const [sort, setSort] = useState("default");
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Equipment>();
  const [dialog, setDialog] = useState<"labels" | "lookup">();
  const search = useRef<HTMLInputElement>(null);
  const invalid = text.length > 80;
  const searching = text.trim() !== debounced;
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(text.trim()), 200);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.target instanceof HTMLInputElement ||
        document.querySelector("dialog[open]")
      )
        return;
      event.preventDefault();
      search.current?.focus();
    };
    document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, []);
  const query = new URLSearchParams({
    type,
    sort,
    page: String(page),
    q: debounced,
  });
  if (type === "assets") query.set("condition", filter);
  if (labId) query.set("lab", labId);
  const records = useQuery({
    queryKey: ["browse", session.college.id, session.user.id, query.toString()],
    queryFn: ({ signal }) =>
      request<InventoryPage>("/inventory?" + query, { signal }),
    enabled: !invalid && !searching,
  });
  const chooseFilter = (condition: Filter) => {
    setType("assets");
    setFilter(condition);
    setPage(1);
  };
  const reset = () => {
    setText("");
    setFilter("all");
    setSort("default");
    setPage(1);
  };
  const data = records.data;
  const maxPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const rows =
    data?.assets.flatMap((asset) => {
      const lab = labs.find((entry) => entry.id === asset.labId);
      return lab ? [{ ...asset, lab }] : [];
    }) ?? [];

  return (
    <>
      <div className="heading">
        <div>
          <h1>Inventory</h1>
          <p>Browse the register or look up a tagged asset.</p>
        </div>
        <div className="record-actions">
          {labs.some((lab) => lab.canPreviewLabels) && (
            <button className="button" onClick={() => setDialog("labels")}>
              <Tags /> Preview labels
            </button>
          )}
          <button
            className="button primary"
            onClick={() => setDialog("lookup")}
          >
            <ScanLine /> Find by tag or QR
          </button>
        </div>
      </div>
      {data && (
        <Summary
          counts={data.counts}
          active={type === "assets" ? filter : undefined}
          select={chooseFilter}
        />
      )}
      <section className="panel records">
        <header>
          <h2>Inventory records</h2>
          <small>
            {labs.length > 1 ? "All assigned laboratories" : labs[0].name}
          </small>
        </header>
        <div
          className="record-actions record-type"
          role="group"
          aria-label="Record type"
        >
          <button
            className="button"
            aria-pressed={type === "assets"}
            onClick={() => chooseFilter("all")}
          >
            Tagged assets
          </button>
          <button
            className="button"
            aria-pressed={type === "lots"}
            onClick={() => {
              setType("lots");
              setPage(1);
            }}
          >
            Consumable lots
          </button>
        </div>
        <div className="controls">
          <label className="search">
            <Search />
            <input
              ref={search}
              type="search"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setPage(1);
              }}
              placeholder={
                type === "assets"
                  ? "Search name, ID, tag or serial"
                  : "Search name or lot code"
              }
              aria-label={
                type === "assets"
                  ? "Search equipment"
                  : "Search consumable lots"
              }
              aria-invalid={invalid}
              aria-describedby={invalid ? "validation" : undefined}
            />
            {!text && <kbd>/</kbd>}
          </label>
          {type === "assets" && (
            <label className="select">
              <SlidersHorizontal />
              <select
                value={filter}
                aria-label="Filter by condition"
                onChange={(e) => chooseFilter(e.target.value as Filter)}
              >
                {filters.map((key) => (
                  <option key={key} value={key}>
                    {key === "all" ? "All statuses" : states[key].title}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </label>
          )}
          <label className="select">
            <select
              value={sort}
              aria-label="Sort by"
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              <option value="default">Default order</option>
              <option value="name">Name A–Z</option>
              <option value="tag">
                {type === "assets" ? "Asset tag" : "Lot code"}
              </option>
            </select>
            <ChevronDown />
          </label>
        </div>
        {invalid ? (
          <p className="validation" id="validation" role="alert">
            Use 80 characters or fewer.
          </p>
        ) : searching || records.isPending ? (
          <Status>Loading inventory…</Status>
        ) : records.error ? (
          <Problem error={records.error} retry={records.refetch} />
        ) : (
          data && (
            <>
              {rows.length ? (
                <EquipmentList rows={rows} view={setDetail} />
              ) : data.lots.length ? (
                <LotList lots={data.lots} labs={labs} />
              ) : (
                <div className="state">
                  <Box />
                  <h2>
                    {type === "assets"
                      ? "No matching equipment"
                      : "No matching consumable lots"}
                  </h2>
                  <button className="button" onClick={reset}>
                    Clear filters
                  </button>
                </div>
              )}
              <footer className="pagination">
                <span role="status">
                  {data.total} {data.total === 1 ? "record" : "records"}
                </span>
                {maxPage > 1 && (
                  <nav aria-label="Inventory pages">
                    <button
                      className="button"
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Previous
                    </button>
                    <span>
                      Page {page} of {maxPage}
                    </span>
                    <button
                      className="button"
                      disabled={page >= maxPage}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </button>
                  </nav>
                )}
              </footer>
            </>
          )
        )}
      </section>
      {detail && (
        <Modal title="Asset details" close={() => setDetail(undefined)}>
          <AssetRecord
            source={{ kind: "id", labId: detail.lab.id, value: detail.id }}
            session={session}
          />
        </Modal>
      )}
      {dialog === "labels" && (
        <Modal title="Preview labels" close={() => setDialog(undefined)}>
          <LabelPicker session={session} labs={labs} />
        </Modal>
      )}
      {dialog === "lookup" && (
        <Modal title="Find by tag or QR" close={() => setDialog(undefined)}>
          <Lookup session={session} labId={labId} />
        </Modal>
      )}
    </>
  );
}

function LotList({ lots, labs }: { lots: ConsumableLot[]; labs: Lab[] }) {
  return (
    <table className="lot-table">
      <thead>
        <tr>
          <th>Consumable</th>
          <th>Lot code</th>
          <th>Laboratory</th>
          <th>On hand</th>
          <th>Received</th>
        </tr>
      </thead>
      <tbody>
        {lots.map((lot) => (
          <tr key={lot.code}>
            <td>
              <span className="equipment-name">
                <img className="equipment" src="/equipment/supply.svg" alt="" />
                <span>
                  <Link
                    className="view"
                    to="/stock"
                    search={{ lab: lot.labId, stock: lot.code }}
                  >
                    {lot.name}
                  </Link>
                  <small>{lot.itemCode}</small>
                </span>
              </span>
            </td>
            <td>{lot.code}</td>
            <td>
              <span className="location">
                {labs.find((lab) => lab.id === lot.labId)?.name}
                <small>{lot.location}</small>
              </span>
            </td>
            <td>
              {lot.quantity} {lot.unit}
            </td>
            <td>
              <span className="lot-date-label">Received </span>
              {dateLabel(lot.receivedOn)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LabelPicker({ session, labs }: { session: Session; labs: Lab[] }) {
  const [choice, setChoice] = useState("");
  const records = useInventory(
    session,
    labs.filter((lab) => lab.canPreviewLabels),
  );
  if (records.pending) return <Status>Loading equipment…</Status>;
  if (records.error)
    return <Problem error={records.error} retry={records.retry} />;
  const asset =
    records.assets.find((entry) => entry.id === choice) ?? records.assets[0];
  if (!asset) return <p>No labels available in this laboratory.</p>;
  return (
    <>
      <label className="label-choice">
        Equipment
        <select
          value={asset.id}
          onChange={(event) => setChoice(event.target.value)}
        >
          {records.assets.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.tag} · {entry.name}
            </option>
          ))}
        </select>
      </label>
      <Label session={session} labId={asset.lab.id} assetId={asset.id} />
    </>
  );
}

export function Overview({ assets, labs }: Collection) {
  const attention = assets.filter((a) => a.condition !== "working");
  return (
    <>
      <section className="hero">
        <div>
          <h1>Lab overview</h1>
          <p>{labs.map((l) => l.name).join(" and ")}</p>
          <Link
            to="/inventory"
            search={{ lab: labs.length === 1 ? labs[0].id : undefined }}
            className="button primary"
          >
            View inventory <ArrowRight />
          </Link>
        </div>
        <img src="/equipment/bench.svg" alt="" />
      </section>
      <Summary
        counts={{
          all: assets.length,
          working: assets.filter((a) => a.condition === "working").length,
          in_repair: assets.filter((a) => a.condition === "in_repair").length,
          faulty: assets.filter((a) => a.condition === "faulty").length,
        }}
      />
      <section className="panel">
        <h2>Needs attention</h2>
        {attention.length ? (
          attention.map((a) => (
            <div className="option" key={a.id}>
              <Picture asset={a} />
              <span>
                {a.name}
                <small>
                  {a.tag} · {a.lab.name}
                </small>
              </span>
              <Badge condition={a.condition} />
            </div>
          ))
        ) : (
          <p>No equipment flagged.</p>
        )}
      </section>
    </>
  );
}
