import Link from "next/link";
import { PublicRegistrationForm } from "@/components/public-registration-form";
import { getServerEnv } from "@/server/config/env";
import { getPublicRegistrationReadModel } from "@/server/public-registration/availability";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function HomePage() {
  const env = getServerEnv();
  const readModel = await getPublicRegistrationReadModel();
  const availablePrecinctCount = readModel.districts.reduce(
    (sum, district) => sum + district.availablePrecinctCount,
    0,
  );

  return (
    <main className="registration-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-kicker">Za Lužánky</span>
          <span className="brand-title">OVK 2026</span>
        </div>
        <Link className="ghost-button" href="/admin/login">
          Přihlásit se
        </Link>
      </header>

      <section className="registration-hero">
        <article className="panel hero-copy">
          <span className="eyebrow">Veřejná registrace</span>
          <h1>Vyber si volný obvod, dokonči registraci a hned vidíš dostupnost podle aktivních rezervací.</h1>
          <p>
            Tohle je veřejná registrační cesta pro OVK 2026. Nabízí jen volné obvody a okrsky,
            počítá dostupnost z aktivních aplikací v databázi, používá reCAPTCHA Enterprise
            checkbox ověření při odeslání a po úspěchu vrací transakční potvrzení.
          </p>
          <div className="hero-actions">
            <a className="cta" href="#registrace">
              Přeskočit na formulář
            </a>
            <a className="ghost-button" href="#dostupnost">
              Zobrazit přehled
            </a>
          </div>
        </article>

        <aside className="panel hero-side">
          <div className="meta-strip">
            <div className="meta-pill">
              <strong>{readModel.districts.length}</strong>
              <span>volných obvodů</span>
            </div>
            <div className="meta-pill">
              <strong>{availablePrecinctCount}</strong>
              <span>volných okrsků</span>
            </div>
            <div className="meta-pill">
              <strong>{readModel.election?.year ?? "?"}</strong>
              <span>{readModel.election?.name ?? "Bez volebního cyklu"}</span>
            </div>
          </div>

          <p className="meta-note">
            Server vrací jen okrsky bez aktivní aplikace. Jakmile někdo podá registraci, ten okrsek
            zmizí z nabídky po revalidaci.
          </p>
        </aside>
      </section>

      <div id="registrace" />
      {readModel.election ? (
        <PublicRegistrationForm
          districts={readModel.districts}
          electionName={readModel.election.name}
          electionYear={readModel.election.year}
          recaptchaSiteKey={env.RECAPTCHA_SITE_KEY}
          initialDistrictId={readModel.selectedDistrictId}
          initialPrecincts={readModel.precincts}
          initialSelectedPrecinctId={readModel.selectedPrecinctId}
        />
      ) : (
        <section className="panel empty-state">
          <span className="eyebrow">Chybí data</span>
          <h2>Pro veřejnou registraci zatím není založený žádný volební cyklus.</h2>
          <p>
            Spusť bootstrap databáze a vlož výchozí election s district/precinct fixturey, aby se
            public read model mohl vykreslit.
          </p>
        </section>
      )}

      <section className="section" id="dostupnost">
        <h2>Dostupnost okrsků</h2>
        <p>
          Obvody i okrsky se počítají z aktuálních aplikací. Tady není žádný ruční status flag,
          který by se dal rozjet do bordelu.
        </p>
        <div className="kpi-grid">
          <article className="panel kpi-card">
            <span>Aktivní obvody</span>
            <strong>{readModel.districts.length}</strong>
          </article>
          <article className="panel kpi-card">
            <span>Aktivní okrsky</span>
            <strong>{availablePrecinctCount}</strong>
          </article>
          <article className="panel kpi-card">
            <span>Vybraný okrsek</span>
            <strong>{readModel.selectedPrecinct?.precinctNumber ?? "—"}</strong>
          </article>
        </div>
      </section>
    </main>
  );
}
