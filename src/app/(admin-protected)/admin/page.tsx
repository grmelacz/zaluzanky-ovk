import Link from "next/link";

const stats = [
  { label: "Obsazené okrsky", value: "0", note: "active reservations only" },
  { label: "Volné okrsky", value: "0", note: "odvodit z importovaných precincts" },
  { label: "Import runy", value: "0", note: "idempotentní ruční import z ArcGIS" },
];

const testCases = [
  "duplicitní e-mail",
  "duplicitní telefon",
  "dva submitty na stejný okrsek",
  "uvolnění rezervace adminem",
];

export default function AdminDashboardPage() {
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Admin dashboard</span>
          <h1>Admin kontrakt je daný. Teď už jen doplnit data.</h1>
          <p>
            V1 počítá s listem přihlášek, exact lookupem, detailním pohledem, release flow
            zachovávajícím historii a create/list admin správou.
          </p>
        </div>
        <Link className="ghost-button" href="/admin/applications">
          Přejít na přihlášky
        </Link>
      </section>

      <section className="stats-grid">
        {stats.map((item) => (
          <article className="panel stats-card" key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
            <p>{item.note}</p>
          </article>
        ))}
      </section>

      <section className="dashboard-grid section">
        <article className="panel dashboard-card">
          <span className="dashboard-label">Quality gates</span>
          <h2>Contract gates</h2>
          <table>
            <thead>
              <tr>
                <th>Scénář</th>
                <th>Stav</th>
              </tr>
            </thead>
            <tbody>
              {testCases.map((item) => (
                <tr key={item}>
                  <td>{item}</td>
                  <td>baseline coverage</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>

        <aside className="panel dashboard-card">
          <span className="dashboard-label">Deploy</span>
          <h2>scp + ssh + Docker Compose</h2>
          <p>
            Aktivní runtime contract je laptop-initiated sync na `ovk-dev` a `ovk-prod`, plus
            on-host build a migration krok bez registry pipeline.
          </p>
          <ul className="status-list">
            <li>`ovk-dev` a `ovk-prod` jsou oddělené účty na `host.example.org`.</li>
            <li>Traefik zůstává mimo tenhle repo stack.</li>
            <li>Admin scope v1 je create + list, ne deactivate/reactivate.</li>
          </ul>
        </aside>
      </section>
    </main>
  );
}
