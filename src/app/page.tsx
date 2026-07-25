import Link from "next/link";

const operationalAreas = [
  {
    title: "Veřejný shell",
    description:
      "Veřejná stránka zatím ukazuje kontrakt v1. Reálný formulář, reCAPTCHA a submit flow přijdou v dalších krocích.",
  },
  {
    title: "PII hranice",
    description:
      "Applicant payload encryption, lookup hashování a active-only duplicate pravidla jsou připravené jako serverové moduly.",
  },
  {
    title: "Admin a provoz",
    description:
      "Credentials auth, admin shell a remote-first deploy jsou oddělené a připravené na postupné doplnění skutečných workflow.",
  },
];

const scopeChecklist = [
  "Public registration uses a reCAPTCHA checkbox challenge.",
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
          <span className="brand-title">OVK 2026 v1</span>
        </div>
        <Link className="ghost-button" href="/admin/login">
          Přihlásit se
        </Link>
      </header>

      <section className="hero">
        <article className="panel hero-copy">
          <span className="eyebrow">Scaffold baseline</span>
          <h1>OVK 2026 se překlápí ze scopy do skutečného produktu.</h1>
          <p>
            Tohle je zatím kontraktový shell, ne hotová registrace. Public form, submit path,
            admin list, import, outbox a exporty se doplňují v následujících krocích.
          </p>
          <div className="hero-actions">
            <Link className="cta" href="/admin/login">
              Otevřít admin shell
            </Link>
            <a className="ghost-button" href="#scope">
              Co je uvnitř
            </a>
          </div>
        </article>

        <aside className="panel hero-side">
          <div className="meta-strip">
            <div className="meta-pill">
              <strong>Public</strong>
              <span>Form shell only</span>
            </div>
            <div className="meta-pill">
              <strong>Data</strong>
              <span>Prisma + PostgreSQL</span>
            </div>
            <div className="meta-pill">
              <strong>Deploy</strong>
              <span>ssh + scp + Compose</span>
            </div>
          </div>

          <div>
            <p className="meta-note">
              Tohle je kontraktová mezistanice. UI a docs říkají pravdu o tom, co je už hotové a co
              se teprve doplní, aby se později nerozbila důvěra v deployment a datový model.
            </p>
          </div>
        </aside>
      </section>

      <section className="section" id="scope">
        <h2>Co je v kontraktu v1</h2>
        <p>
          Repo zatím drží jen ty body, které musí být stabilní pro další vývoj: public registraci,
          admin správu, import, export, audit a jasný remote-first ops model.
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
          <h2>V1 kontrakt</h2>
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
