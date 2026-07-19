import Link from "next/link";

const stats = [
  { label: "Obsazené okrsky", value: "0", note: "napojit na active applications" },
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
          <h1>Provozní kostra je připravená.</h1>
          <p>
            Dashboard zatím drží místo pro skutečná data. Důležité je, že routing, auth hranice,
            doménové moduly a deploy flow už mají pevný základ.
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
          <h2>Baseline testy už jsou součástí repo</h2>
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
          <h2>GitHub + GHCR + SSH</h2>
          <p>
            Workflow kostra počítá s `develop` pro test a `main` pro produkci. Produkce má zvlášť
            workflow a environment approval, ne slepý push.
          </p>
          <ul className="status-list">
            <li>`ci.yml` pro lint, typecheck a Vitest.</li>
            <li>`deploy-test.yml` pro branch `develop`.</li>
            <li>`deploy-prod.yml` pro branch `main` a environment `production`.</li>
          </ul>
        </aside>
      </section>
    </main>
  );
}
