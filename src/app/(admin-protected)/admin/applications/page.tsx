const contractRows = [
  {
    label: "District filter",
    value: "planned",
    note: "Admin list will support filtering by district once the real data view lands.",
  },
  {
    label: "Exact lookup",
    value: "planned",
    note: "Lookup keys stay hashed and normalized; plaintext search stays out of v1.",
  },
  {
    label: "Release flow",
    value: "contract",
    note: "Released rows stay in history and do not block future registration.",
  },
  {
    label: "Detail view",
    value: "backend only",
    note: "PII never becomes plaintext in the DB.",
  },
];

export default function AdminApplicationsPage() {
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Applications</span>
          <h1>Applications workflow shell</h1>
          <p>
            Tohle je zatím jen shell pro budoucí list, lookup, detail a release workflow. Copy
            tady popisuje kontrakt, ale reálná práce s daty přijde až v pozdějších krocích.
          </p>
        </div>
      </section>

      <section className="panel dashboard-card">
        <table>
          <thead>
            <tr>
              <th>Funkce</th>
              <th>Hodnota</th>
              <th>Poznámka</th>
            </tr>
          </thead>
          <tbody>
            {contractRows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td>{row.value}</td>
                <td>{row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
