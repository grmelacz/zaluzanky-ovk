import Link from "next/link";
import type { Route } from "next";
import { ImportTriggerForm } from "@/components/admin/import-trigger-form";
import { triggerBrnoImportAction } from "@/server/admin/actions";
import { listBrnoImportRuns } from "@/server/imports/brno-precinct-import";
import { LocalizedTime } from "@/components/localized-time";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const statusLabels = {
  PENDING: "Čeká",
  RUNNING: "Probíhá",
  SUCCEEDED: "Dokončeno",
  FAILED: "Neúspěšné",
  CONFLICT: "Vyžaduje kontrolu",
} as const;
export default async function AdminImportsPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const imports = await listBrnoImportRuns((await searchParams).cursor);
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Volební místa a okrsky</span>
          <h1>Import okrsků</h1>
          <p>
            Načti aktuální volební místa. Pokud import upozorní na konflikt,
            nejdřív jej otevři a zkontroluj.
          </p>
        </div>
        <Link className="ghost-button" href={"/admin" as Route}>
          Zpět na dashboard
        </Link>
      </section>
      <section className="panel dashboard-card section">
        <ImportTriggerForm action={triggerBrnoImportAction} />
      </section>
      <section className="panel dashboard-card section">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Stav</th>
                <th>Vytvořeno</th>
                <th>Dokončeno</th>
                <th>Načteno</th>
                <th>Report</th>
              </tr>
            </thead>
            <tbody>
              {imports.items.map((run) => (
                <tr key={run.id}>
                  <td>
                    <span
                      className={`status-pill status-${run.status.toLowerCase()}`}
                    >
                      {statusLabels[run.status]}
                    </span>
                  </td>
                  <td>
                    <LocalizedTime iso={run.createdAt.toISOString()} />
                  </td>
                  <td>
                    <LocalizedTime
                      iso={run.finishedAt?.toISOString() ?? null}
                    />
                  </td>
                  <td>{run.summary?.fetchedRows ?? "—"}</td>
                  <td>
                    <Link
                      className="inline-button"
                      href={`/admin/imports/${run.id}` as Route}
                    >
                      Otevřít
                    </Link>
                  </td>
                </tr>
              ))}
              {imports.items.length === 0 ? (
                <tr>
                  <td colSpan={5}>Zatím nebyl spuštěn žádný import.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {imports.nextCursor ? (
          <p>
            <Link
              className="ghost-button"
              href={`/admin/imports?cursor=${imports.nextCursor}` as Route}
            >
              Další stránka
            </Link>
          </p>
        ) : null}
      </section>
    </main>
  );
}
