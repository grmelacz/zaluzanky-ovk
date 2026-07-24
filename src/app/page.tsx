import Link from "next/link";

const operationalAreas = [
  {
    title: "Veřejná registrace",
    description:
      "Formulář s reCAPTCHA v2 checkbox, normalizací e-mailu a telefonu a kontrolou jen proti aktivním rezervacím.",
  },
  {
    title: "Bezpečné zpracování PII",
    description:
      "Applicant payload se připravuje pro šifrované uložení a lookupy běží přes stabilní HMAC hash nad normalizovanými hodnotami.",
  },
  {
    title: "Admin a provoz",
    description:
      "Samostatná admin část, import okrsků z Brna, exporty, outbox pro e-maily a laptop-initiated deploy přes ssh/scp + Docker Compose + Traefik.",
  },
];

const scopeChecklist = [
  "Public registration uses reCAPTCHA v2 checkbox.",
  "Duplicate blocking is active-only: released rows stay in history.",
  "Admins can create and list other admins in v1.",
  "Remote ops stay laptop-initiated over ssh/scp with on-host Docker Compose.",
];

export default function HomePage() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-kicker">Za Lužánky</span>
          <span className="brand-title">OVK 2026</span>
        </div>
        <Link className="ghost-button" href="/admin/login">
          Administrace
        </Link>
      </header>

      <section className="hero">
        <article className="panel hero-copy">
          <span className="eyebrow">V1 contract</span>
          <h1>Registrace OVK postavená pro reálný provoz, ne pro demo bullshit.</h1>
          <p>
            V1 počítá s veřejnou registrací přes reCAPTCHA v2 checkbox, active-only duplicitní
            kontrolou, admin create/list flow a remote-first provozem na host.example.org přes
            ssh/scp a Docker Compose.
          </p>
          <div className="hero-actions">
            <Link className="cta" href="/admin">
              Otevřít dashboard
            </Link>
            <a className="ghost-button" href="#scope">
              Co je uvnitř
            </a>
          </div>
        </article>

        <aside className="panel hero-side">
          <div className="meta-strip">
            <div className="meta-pill">
              <strong>App Router</strong>
              <span>Next.js 16 / TS</span>
            </div>
            <div className="meta-pill">
              <strong>Data</strong>
              <span>Prisma + PostgreSQL</span>
            </div>
            <div className="meta-pill">
              <strong>Deploy</strong>
              <span>scp + ssh + Compose</span>
            </div>
          </div>

          <div>
            <p className="meta-note">
              Vizuál drží sportovní tón a zeleno-pískovou paletu, aby to nepůsobilo jako generický
              SaaS klon a přitom pořád sedělo na formulář i administraci.
            </p>
          </div>
        </aside>
      </section>

      <section className="section" id="scope">
        <h2>Co v1 slibuje</h2>
        <p>
          Repo drží jen to, co v1 fakt potřebuje: public registraci, admin správu, import, export,
          audit a jasný remote-first ops model.
        </p>
        <div className="stats-grid">
          {operationalAreas.map((item) => (
            <article className="panel stats-card" key={item.title}>
              <span>{item.title}</span>
              <strong>{item.description}</strong>
            </article>
          ))}
        </div>
      </section>

      <section className="section split-grid">
        <article className="panel list-card">
          <h2>Součást v1</h2>
          <ul>
            {scopeChecklist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>

        <article className="panel list-card">
          <h2>Mimo v1</h2>
          <ul>
            <li>password reset</li>
            <li>invites</li>
            <li>2FA</li>
            <li>background schedulers</li>
            <li>plaintext applicant search</li>
          </ul>
        </article>
      </section>
    </main>
  );
}
