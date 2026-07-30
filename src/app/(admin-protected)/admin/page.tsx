import Link from "next/link";
import { getAdminApplicationStats } from "@/server/admin/applications";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminDashboardPage() {
  const stats = await getAdminApplicationStats();

  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Administrace</span>
          <h1>Přehled obsazenosti okrsků</h1>
          <p>
            {stats.election
              ? `${stats.election.name} ${stats.election.year}. Obsazenost vychází pouze z aktivních registrací.`
              : "Aktuální volby zatím nejsou připravené."}
          </p>
        </div>
        <div className="hero-actions">
          <Link className="cta" href="/admin/applications">
            Správa aplikací
          </Link>
          <Link className="ghost-button" href="/admin/users">
            Admin účty
          </Link>
        </div>
      </section>

      <section className="stats-grid section" aria-label="Souhrn obsazenosti">
        <article className="panel stats-card">
          <span>Obsazené okrsky</span>
          <strong>{stats.occupiedPrecincts}</strong>
          <p>Aktivní rezervace.</p>
        </article>
        <article className="panel stats-card">
          <span>Volné okrsky</span>
          <strong>{stats.freePrecincts}</strong>
          <p>Okamžitě dostupné pro další registraci.</p>
        </article>
        <article className="panel stats-card">
          <span>Celkem okrsků</span>
          <strong>{stats.occupiedPrecincts + stats.freePrecincts}</strong>
          <p>V aktuálních volbách.</p>
        </article>
      </section>

      <section className="panel dashboard-card section">
        <span className="dashboard-label">Obsazenost podle městské části</span>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Městská část</th>
                <th>Obsazeno</th>
                <th>Volno</th>
                <th>Celkem</th>
              </tr>
            </thead>
            <tbody>
              {stats.districts.map((district) => (
                <tr key={district.id}>
                  <td>{district.name}</td>
                  <td>{district.occupiedPrecincts}</td>
                  <td>{district.freePrecincts}</td>
                  <td>{district.totalPrecincts}</td>
                </tr>
              ))}
              {stats.districts.length === 0 ? (
                <tr>
                  <td colSpan={4}>Zatím nejsou k dispozici žádné okrsky.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
