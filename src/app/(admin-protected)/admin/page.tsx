import Link from "next/link";

const stats = [
  { label: "Protected route", value: "yes", note: "redirects to login without a session" },
  { label: "Applications data", value: "later", note: "list, detail and release land in step 6" },
  { label: "Import + outbox", value: "later", note: "ArcGIS sync and worker processing land later" },
];

const testCases = [
  "admin login redirect",
  "session-gated admin shell",
  "contract-only applications page",
  "no destructive delete path",
];

export default function AdminDashboardPage() {
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Admin dashboard</span>
          <h1>Admin shell je zamčený a zatím jen popisuje kontrakt.</h1>
          <p>
            Tohle není hotový provozní dashboard. Je to chráněný shell, který drží správné routy,
            redirecty a copy pro pozdější list, lookup, detail a release flow.
          </p>
        </div>
        <Link className="ghost-button" href="/admin/applications">
          Otevřít applications shell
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
