import Link from "next/link";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { getBrnoImportRun } from "@/server/imports/brno-precinct-import";
const statusLabels = {
  PENDING: "Čeká na spuštění",
  RUNNING: "Probíhá",
  SUCCEEDED: "Dokončeno",
  FAILED: "Nepodařilo se dokončit",
  CONFLICT: "Vyžaduje kontrolu",
} as const;
const summaryLabels: Record<string, string> = {
  fetchedRows: "Načtené záznamy",
  createdCityQuarters: "Nové městské čtvrti",
  updatedCityQuarters: "Upravené městské čtvrti",
  createdPollingPlaces: "Nová volební místa",
  updatedPollingPlaces: "Upravená volební místa",
  createdPrecincts: "Nové okrsky",
  updatedPrecincts: "Upravené okrsky",
  unchangedPrecincts: "Beze změny",
  missingSourceFeatures: "Chybí ve zdroji",
  conflicts: "Konflikty",
};
export const dynamic = "force-dynamic";
export const revalidate = 0;
export default async function ImportRunPage({
  params,
}: {
  params: Promise<{ importRunId: string }>;
}) {
  const run = await getBrnoImportRun((await params).importRunId);
  if (!run) notFound();
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Import okrsků</span>
          <h1>{statusLabels[run.status]}</h1>
          <p>{run.errorMessage ?? "Import byl dokončen."}</p>
        </div>
        <Link className="ghost-button" href={"/admin/imports" as Route}>
          Zpět na importy
        </Link>
      </section>
      <section className="panel dashboard-card section">
        <h2>Souhrn</h2>
        {run.summary ? (
          <dl className="detail-list">
            {Object.entries(run.summary)
              .filter(([key]) => key !== "version")
              .map(([key, value]) => (
                <div key={key}>
                  <dt>{summaryLabels[key] ?? key}</dt>
                  <dd>{String(value)}</dd>
                </div>
              ))}
          </dl>
        ) : (
          <p>Souhrn zatím není k dispozici.</p>
        )}
        {run.conflictReport?.conflicts.length ? (
          <>
            <h2>Konflikty vyžadující kontrolu</h2>
            <p>
              Zasažené údaje se nezměnily. Před dalším importem konflikt prověř.
            </p>
            <ul>
              {run.conflictReport.conflicts.map((conflict, index) => (
                <li key={`${conflict.kind}-${index}`}>
                  Okrsek {conflict.precinctNumber ?? "—"}
                  {conflict.changedFields?.length
                    ? ` · změněno: ${conflict.changedFields.join(", ")}`
                    : ""}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </main>
  );
}
