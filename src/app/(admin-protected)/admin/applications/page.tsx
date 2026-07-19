const rows = [
  {
    district: "Brno-střed",
    precinct: "142",
    status: "ACTIVE",
    lookup: "hash-only",
  },
  {
    district: "Královo Pole",
    precinct: "091",
    status: "RELEASED",
    lookup: "hash-only",
  },
];

export default function AdminApplicationsPage() {
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Applications</span>
          <h1>Seznam přihlášek</h1>
          <p>
            Tohle je zatím scaffold pro finální list. Filtry, exact lookup a detail se budou
            napojovat nad server moduly, ne přímo v komponentě.
          </p>
        </div>
      </section>

      <section className="panel dashboard-card">
        <table>
          <thead>
            <tr>
              <th>Městská část</th>
              <th>Okrsek</th>
              <th>Stav</th>
              <th>Lookup režim</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.district}-${row.precinct}-${row.status}`}>
                <td>{row.district}</td>
                <td>{row.precinct}</td>
                <td>{row.status}</td>
                <td>{row.lookup}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
