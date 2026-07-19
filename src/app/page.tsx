import Link from "next/link";

const operationalAreas = [
  {
    title: "Veřejná registrace",
    description:
      "Jednoduchý formulář s okamžitou rezervací okrsku, reCAPTCHA kontrolou a validací duplicit podle e-mailu a telefonu.",
  },
  {
    title: "Bezpečné zpracování PII",
    description:
      "Applicant payload se připravuje pro šifrované uložení a lookupy běží přes stabilní HMAC hash nad normalizovanými hodnotami.",
  },
  {
    title: "Admin a provoz",
    description:
      "Samostatná admin část, import okrsků z Brna, exporty, outbox pro e-maily a self-hosted deploy přes Docker Compose + Traefik.",
  },
];

const scopeChecklist = [
  "Next.js App Router ve `src/app` a server moduly mimo route handlery.",
  "Prisma 7 + PostgreSQL s první doménovou kostrou a migračním SQL.",
  "Auth.js Credentials se základem pro bootstrap admin účtu a chráněné admin routy.",
  "Vitest a Playwright s baseline scénáři místo prázdných TODO testů.",
];

const roadmap = [
  "Doplnit skutečný public submit flow a transakční create/release servis.",
  "Napojit ArcGIS import na ruční admin trigger a conflict reporty.",
  "Dokončit reCAPTCHA verifikaci, rate limiting a worker zpracování outboxu.",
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
          <span className="eyebrow">Scaffold ready</span>
          <h1>Registrace OVK postavená jako produkční základ, ne demo hračka.</h1>
          <p>
            Tohle je startovní kostra pro bezpečný sběr přihlášek členů okrskových volebních
            komisí. Repo už má připravené routingové hranice, Prisma doménu, admin login flow,
            worker entrypoint i deploy kostru pro test a produkci.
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
              <span>Next.js 16</span>
            </div>
            <div className="meta-pill">
              <strong>Prisma 7</strong>
              <span>PostgreSQL</span>
            </div>
            <div className="meta-pill">
              <strong>CI/CD</strong>
              <span>GHCR + SSH</span>
            </div>
          </div>

          <div>
            <p className="meta-note">
              Vizuál schválně drží sportovní tón a zeleno-pískovou paletu, aby to nezabil sterilní
              SaaS look a přitom to pořád zůstalo použitelné pro formulář i administraci.
            </p>
          </div>
        </aside>
      </section>

      <section className="section" id="scope">
        <h2>Co scaffold pokrývá</h2>
        <p>
          Repo není nafouknuté kravinama navíc. Jsou tu jen hranice a moduly, které tenhle produkt
          fakt potřebuje, aby se dal bezpečně dostavět.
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
          <h2>Hotovo teď</h2>
          <ul>
            {scopeChecklist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>

        <article className="panel list-card">
          <h2>První další kroky</h2>
          <ul>
            {roadmap.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>
      </section>
    </main>
  );
}
