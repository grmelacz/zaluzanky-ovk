const contractRows = [
  {
    label: "District filter",
    value: "v1",
    note: "Admin list supports filtering by district.",
  },
  {
    label: "Exact lookup",
    value: "email + phone",
    note: "Lookup keys stay hashed and normalized.",
  },
  {
    label: "Release flow",
    value: "active-only",
    note: "Released rows stay in history and do not block future registration.",
  },
  {
    label: "Detail view",
    value: "decrypted backend only",
    note: "PII never becomes plaintext in the DB.",
  },
];

export default function AdminApplicationsPage() {
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Applications</span>
          <h1>Práce s přihláškami podle v1 kontraktu</h1>
          <p>
            Tohle je specifikace admin listu: district filtr, exact lookup přes e-mail nebo telefon,
            detail, release a auditovaná historie bez plaintext PII v databázi.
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
