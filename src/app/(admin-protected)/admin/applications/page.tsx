import Link from "next/link";
import type { Route } from "next";
import { ApplicationLookupExport } from "@/components/admin/application-lookup-export";
import { LocalizedTime } from "@/components/localized-time";
import { listAdminApplications } from "@/server/admin/applications";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SearchParams = Record<string, string | string[] | undefined>;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const applications = await listAdminApplications({
    applicationId: firstValue(params.applicationId),
    status: firstValue(params.status),
    pollingPlaceId: firstValue(params.pollingPlaceId),
    municipalPartCode: firstValue(params.municipalPartCode),
    cursor: firstValue(params.cursor),
  });
  const { filters } = applications;

  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Registrace</span>
          <h1>Přehled přihlášek</h1>
          <p>
            {applications.election
              ? `${applications.election.name} ${applications.election.year}. Export pracuje jen s přesným e-mailem nebo telefonem.`
              : "Aktuální volby zatím nejsou připravené."}
          </p>
        </div>
        <Link className="ghost-button" href="/admin">
          Zpět na dashboard
        </Link>
      </section>

      <section className="panel dashboard-card section">
        <form className="admin-filter-grid" method="get">
          <label>
            Číslo přihlášky
            <input
              defaultValue={filters.applicationId ?? ""}
              name="applicationId"
              placeholder="Přesné celé číslo"
            />
          </label>
          <label>
            Stav
            <select defaultValue={filters.status} name="status">
              <option value="ALL">Všechny</option>
              <option value="ACTIVE">Aktivní</option>
              <option value="RELEASED">Uvolněné</option>
            </select>
          </label>
          <label>
            Městská část
            <select
              defaultValue={filters.municipalPartCode ?? ""}
              name="municipalPartCode"
            >
              <option value="">Všechny městské části</option>
              {applications.municipalParts.map((part) => (
                <option key={part.code} value={part.code}>
                  {part.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Volební místo
            <select
              defaultValue={filters.pollingPlaceId ?? ""}
              name="pollingPlaceId"
            >
              <option value="">Všechna volební místa</option>
              {applications.pollingPlaces
                .filter(
                  (pollingPlace) =>
                    !filters.municipalPartCode ||
                    pollingPlace.municipalPartCodes.includes(
                      filters.municipalPartCode,
                    ),
                )
                .map((pollingPlace) => (
                  <option key={pollingPlace.id} value={pollingPlace.id}>
                    {pollingPlace.name} — {pollingPlace.address}
                  </option>
                ))}
            </select>
          </label>
          <button className="cta" type="submit">
            Filtrovat
          </button>
        </form>
        {applications.lookupError ? (
          <p className="status-error">{applications.lookupError}</p>
        ) : null}
      </section>

      <ApplicationLookupExport
        status={filters.status ?? "ALL"}
        municipalPartCode={filters.municipalPartCode ?? null}
        pollingPlaceId={filters.pollingPlaceId ?? null}
      />

      <section className="panel dashboard-card section">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Stav</th>
                <th>Číslo přihlášky</th>
                <th>Městská část</th>
                <th>Volební místo</th>
                <th>Volební okrsek</th>
                <th>Vytvořeno</th>
                <th>Uvolněno</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {applications.items.map((application) => (
                <tr key={application.id}>
                  <td>
                    <span
                      className={`status-pill status-${application.status.toLowerCase()}`}
                    >
                      {application.status === "ACTIVE" ? "Aktivní" : "Uvolněná"}
                    </span>
                  </td>
                  <td aria-label={`Číslo přihlášky ${application.id}`}>
                    …{application.id.slice(-4)}
                  </td>
                  <td>{application.pollingPlace.municipalPart?.name ?? "—"}</td>
                  <td>
                    {application.pollingPlace.name}
                    <br />
                    <small>{application.pollingPlace.address}</small>
                  </td>
                  <td>{application.precinctNumber}</td>
                  <td>
                    <LocalizedTime iso={application.createdAt.toISOString()} />
                  </td>
                  <td>
                    <LocalizedTime
                      iso={application.releasedAt?.toISOString() ?? null}
                    />
                  </td>
                  <td>
                    <Link
                      className="inline-button"
                      href={`/admin/applications/${application.id}` as Route}
                    >
                      Otevřít
                    </Link>
                  </td>
                </tr>
              ))}
              {applications.items.length === 0 ? (
                <tr>
                  <td colSpan={8}>Tomuto filtru neodpovídá žádná přihláška.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {applications.nextCursor ? (
          <div className="pagination-row">
            <Link
              className="ghost-button"
              href={`/admin/applications?${new URLSearchParams({
                ...(filters.status && filters.status !== "ALL"
                  ? { status: filters.status }
                  : {}),
                ...(filters.pollingPlaceId
                  ? { pollingPlaceId: filters.pollingPlaceId }
                  : {}),
                ...(filters.municipalPartCode
                  ? { municipalPartCode: filters.municipalPartCode }
                  : {}),
                ...(filters.applicationId
                  ? { applicationId: filters.applicationId }
                  : {}),
                cursor: applications.nextCursor,
              }).toString()}`}
            >
              Další stránka
            </Link>
          </div>
        ) : null}
      </section>
    </main>
  );
}
