import Link from "next/link";
import type { Route } from "next";
import { listAdminApplications } from "@/server/admin/applications";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SearchParams = Record<string, string | string[] | undefined>;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function formatDate(value: Date | null): string {
  if (!value) {
    return "—";
  }
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const applications = await listAdminApplications({
    status: firstValue(params.status),
    pollingPlaceId: firstValue(params.pollingPlaceId),
    cityQuarterId: firstValue(params.cityQuarterId),
    cursor: firstValue(params.cursor),
  });
  const { filters } = applications;

  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Registrace</span>
          <h1>Správa aplikací</h1>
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
            Stav
            <select defaultValue={filters.status} name="status">
              <option value="ALL">Všechny</option>
              <option value="ACTIVE">Aktivní</option>
              <option value="RELEASED">Uvolněné</option>
            </select>
          </label>
          <label>
            Městská čtvrť
            <select defaultValue={filters.cityQuarterId ?? ""} name="cityQuarterId">
              <option value="">Všechny městské čtvrti</option>
              {applications.cityQuarters.map((quarter) => (
                <option key={quarter.id} value={quarter.id}>{quarter.name}</option>
              ))}
            </select>
          </label>
          <label>
            Volební místo
            <select defaultValue={filters.pollingPlaceId ?? ""} name="pollingPlaceId">
              <option value="">Všechna volební místa</option>
              {applications.pollingPlaces.filter((pollingPlace) => !filters.cityQuarterId || pollingPlace.cityQuarterId === filters.cityQuarterId).map((pollingPlace) => (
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

      <section className="panel dashboard-card section">
        <h2>Export aplikací</h2>
        <p>
          Export obsahuje všechny záznamy odpovídající filtru, ne pouze aktuální stránku.
          Přesný e-mail nebo telefon se posílá pouze v těle zabezpečeného požadavku.
        </p>
        <form action="/api/admin/applications/export" className="admin-filter-grid" method="post">
          <input name="status" type="hidden" value={filters.status === "ALL" ? "ACTIVE" : filters.status} />
          {filters.cityQuarterId ? <input name="cityQuarterId" type="hidden" value={filters.cityQuarterId} /> : null}
          {filters.pollingPlaceId ? <input name="pollingPlaceId" type="hidden" value={filters.pollingPlaceId} /> : null}
          <label>
            Přesný e-mail nebo telefon (nepovinné)
            <input name="lookup" type="search" autoComplete="off" />
          </label>
          <label>
            Formát
            <select defaultValue="csv" name="format">
              <option value="csv">CSV</option>
              <option value="xlsx">XLSX</option>
            </select>
          </label>
          <button className="cta" type="submit">Stáhnout export</button>
        </form>
      </section>

      <section className="panel dashboard-card section">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Stav</th>
                <th>Městská čtvrť</th>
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
                  <td>{application.pollingPlace.cityQuarter.name}</td>
                  <td>
                    {application.pollingPlace.name}
                    <br />
                    <small>{application.pollingPlace.address}</small>
                  </td>
                  <td>
                    {application.precinctNumber}
                  </td>
                  <td>{formatDate(application.createdAt)}</td>
                  <td>{formatDate(application.releasedAt)}</td>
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
                  <td colSpan={7}>Tomuto filtru neodpovídá žádná aplikace.</td>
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
                ...(filters.status !== "ALL" ? { status: filters.status } : {}),
                ...(filters.pollingPlaceId
                  ? { pollingPlaceId: filters.pollingPlaceId }
                  : {}),
                ...(filters.cityQuarterId ? { cityQuarterId: filters.cityQuarterId } : {}),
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
