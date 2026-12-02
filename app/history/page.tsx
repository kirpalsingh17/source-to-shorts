import { HistoryList } from "@/components/history/HistoryList";
import { listHistory } from "@/lib/services/historyService";

export default async function HistoryPage() {
  const history = await listHistory();
  const completedToday = history.batches
    .filter((b) => new Date(b.createdAt).toDateString() === new Date().toDateString())
    .reduce((n, b) => n + b.jobs.filter((j) => j.status === "COMPLETED").length, 0);

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">History</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Everything on this machine</h1>
        <p className="text-sm text-muted">
          {history.sources.length} source{history.sources.length === 1 ? "" : "s"} · {history.batches.length} batch{history.batches.length === 1 ? "" : "es"} ·{" "}
          {completedToday} video{completedToday === 1 ? "" : "s"} completed today. Stored locally in SQLite.
        </p>
      </div>
      <HistoryList sources={history.sources} batches={history.batches} />
    </div>
  );
}
