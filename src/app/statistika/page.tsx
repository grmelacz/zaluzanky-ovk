import type { Metadata } from "next";
import {
  PublicSiteFooter,
  PublicSiteHeader,
} from "@/components/public-site-chrome";
import {
  ELECTION_2026_FACTS,
  senateDistrict60MunicipalParts,
} from "@/lib/election-2026";
import { getPublicElectionStatistics } from "@/server/public-registration/statistics";

export const metadata: Metadata = {
  title: "Statistika | OVK 2026",
  description: "Aktuální přehled voleb a dostupnosti okrsků v Brně-městě.",
};
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function StatisticsPage() {
  const statistics = await getPublicElectionStatistics();
  return (
    <main className="public-shell">
      <PublicSiteHeader />
      <section className="info-hero">
        <span className="eyebrow">Brno-město · 2026</span>
        <h1>Statistika</h1>
        <p>
          Aktuální provozní přehled registrace do okrskových volebních komisí.
        </p>
      </section>
      <section className="info-section">
        <h2>Termíny voleb</h2>
        <p>
          Komunální volby: 9.–10. října 2026. První kolo senátních voleb se v
          obvodu č. 60 koná ve stejném termínu. Případné druhé kolo: 16.–17.
          října 2026. V pátek jsou volební místnosti otevřené{" "}
          {ELECTION_2026_FACTS.fridayHours}, v sobotu{" "}
          {ELECTION_2026_FACTS.saturdayHours}.
        </p>
      </section>
      {statistics.election ? (
        <section className="kpi-grid" aria-label="Aktuální počty">
          {[
            ["Městské části", statistics.municipalPartCount],
            ["Volební místa", statistics.pollingPlaceCount],
            ["Okrsky celkem", statistics.precinctCount],
            ["Obsazené okrsky", statistics.activePrecinctCount],
            ["Volné okrsky", statistics.freePrecinctCount],
          ].map(([label, value]) => (
            <article className="panel kpi-card" key={label as string}>
              <span>{label}</span>
              <strong>{value}</strong>
            </article>
          ))}
        </section>
      ) : (
        <section className="panel empty-state">
          <h2>Statistika zatím není dostupná</h2>
          <p>Aktuální volební data ještě nebyla importována.</p>
        </section>
      )}
      <section className="info-section">
        <h2>Městské části v obvodu č. 60 Brno-město</h2>
        <ul>
          {senateDistrict60MunicipalParts().map((part) => (
            <li key={part.code}>{part.name}</li>
          ))}
        </ul>
      </section>
      <section className="sources">
        <h2>Oficiální zdroje</h2>
        <p>
          Ověřeno dne{" "}
          {ELECTION_2026_FACTS.verifiedAt.split("-").reverse().join(".")}.
        </p>
        <ul>
          {ELECTION_2026_FACTS.sources.map((source) => (
            <li key={source}>
              <a href={source} target="_blank" rel="noreferrer">
                {source}
              </a>
            </li>
          ))}
        </ul>
      </section>
      <PublicSiteFooter />
    </main>
  );
}
