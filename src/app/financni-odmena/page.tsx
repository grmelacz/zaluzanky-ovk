import type { Metadata } from "next";
import {
  PublicSiteFooter,
  PublicSiteHeader,
} from "@/components/public-site-chrome";
import { brnoMunicipalPartMetadata } from "@/lib/brno-municipal-parts";
import { isHighlightedMunicipalPart } from "@/lib/election-2026";

export const metadata: Metadata = {
  title: "Finanční odměna | OVK 2026",
  description:
    "Přehled odměn pro členy okrskových volebních komisí v Brně v roce 2026.",
};

const senateParts = brnoMunicipalPartMetadata.municipalParts.filter(
  (part) => part.senateDistrict2026 === 60,
);
const otherParts = brnoMunicipalPartMetadata.municipalParts.filter(
  (part) => part.senateDistrict2026 === null,
);

function RewardTable({
  title,
  amounts,
}: {
  title: string;
  amounts: [string, string, string];
}) {
  return (
    <section className="reward-card">
      <h2>{title}</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Funkce v komisi</th>
              <th>Odměna</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Předseda nebo zapisovatel</td>
              <td>{amounts[0]}</td>
            </tr>
            <tr>
              <td>Místopředseda</td>
              <td>{amounts[1]}</td>
            </tr>
            <tr>
              <td>Člen komise</td>
              <td>{amounts[2]}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CampaignNote() {
  return (
    <p className="campaign-note">
      V{" "}
      <span aria-hidden="true" className="campaign-star">
        ★
      </span>{" "}
      označených městských částech Brna kandidujeme nebo podporujeme místní
      nezávislou kandidátku.
    </p>
  );
}

function MunicipalPartList({
  title,
  parts,
}: {
  title: string;
  parts: typeof senateParts;
}) {
  return (
    <section className="municipal-part-list">
      <h2>{title}</h2>
      <ul>
        {parts.map((part) => {
          const isHighlighted = isHighlightedMunicipalPart(part.code);
          return (
            <li
              className={
                isHighlighted ? "highlighted-municipal-part" : undefined
              }
              key={part.code}
            >
              <strong>
                {isHighlighted ? (
                  <span aria-hidden="true" className="campaign-star">
                    ★{"\u00a0"}
                  </span>
                ) : null}
                {part.name}
              </strong>
              <span>{part.cityQuarters.join(", ")}</span>
            </li>
          );
        })}
      </ul>
      <CampaignNote />
    </section>
  );
}

export default function FinancialRewardPage() {
  return (
    <main className="public-shell">
      <PublicSiteHeader />
      <section className="info-hero">
        <span className="eyebrow">Komunální volby 2026</span>
        <h1>Finanční odměna za práci v OVK</h1>
        <p>
          Výše odměny závisí na funkci v komisi a na tom, zda se ve tvé městské
          části konají také senátní volby.
        </p>
      </section>
      <section className="reward-grid">
        <RewardTable
          title="Bez senátních voleb"
          amounts={["4 500 Kč", "4 000 Kč", "3 500 Kč"]}
        />
        <RewardTable
          title="Senát: první kolo"
          amounts={["5 300 Kč", "4 800 Kč", "4 300 Kč"]}
        />
        <RewardTable
          title="Senát: první a druhé kolo"
          amounts={["6 800 Kč", "6 000 Kč", "5 300 Kč"]}
        />
      </section>
      <section className="info-section">
        <h2>Kde se konají senátní volby</h2>
        <p>
          Komunální volby se konají v celém Brně 9. a 10. října 2026. V
          městských částech volebního obvodu č. 60 se ve stejném termínu volí
          také do Senátu. Pokud bude potřeba druhé kolo, proběhne 16. a 17.
          října 2026.
        </p>
      </section>
      <section className="info-section">
        <h2>Náplň práce v okrskové volební komisi</h2>
        <p>
          Před hlasováním komise připraví volební místnost a potřebné materiály.
          Ve dnech voleb zajišťuje řádný průběh hlasování: ověřuje oprávnění
          voličů, vydává úřední obálky a hlasovací lístky, dohlíží na jejich
          správné odevzdání a na pořádek ve volební místnosti. V případech
          stanovených zákonem zajišťuje také hlasování s přenosnou volební
          schránkou.
        </p>
        <p>
          Po uzavření hlasování komise společně posuzuje platnost hlasovacích
          lístků, sečte hlasy, vyhotoví zápis o průběhu a výsledku hlasování a
          předá jej k dalšímu zpracování. V okrscích volebního obvodu č. 60 jde
          vedle komunálních voleb také o první kolo voleb do Senátu; pokud se
          koná druhé kolo, komise zajišťuje stejný postup také 16. a 17. října.
        </p>
      </section>
      <section className="info-section">
        <MunicipalPartList
          title="Městské části se senátními volbami"
          parts={senateParts}
        />
        <MunicipalPartList title="Ostatní městské části" parts={otherParts} />
      </section>
      <section className="info-section practical-rules">
        <h2>Co ještě můžeš očekávat</h2>
        <ul>
          <li>
            Jako zaměstnanec máš nárok na pracovní nebo služební volno v
            nezbytném rozsahu a náhradu mzdy či platu od zaměstnavatele.
          </li>
          <li>
            Pokud nejsi zaměstnanec, ale kvůli práci v komisi přicházíš o
            výdělek, můžeš mít nárok na paušální náhradu 112 Kč za hodinu,
            nejvýše 900 Kč za den.
          </li>
          <li>
            Zvláštní odměna je osvobozena od daně z příjmů. Neuvádíme
            individuální výpočet dalších odvodů; v nejasné situaci se obrať na
            úřad nebo účetní.
          </li>
          <li>
            Odměnu vyplácí příslušný úřad do 30 dnů po ukončení činnosti komise.
            Při neúčasti na jednáních se přiměřeně krátí.
          </li>
          <li>
            Účast na povinném školení je důležitá. Pokud se ho nezúčastní
            předseda, místopředseda nebo zapisovatel, jeho odměna se sníží na
            úroveň řadového člena.
          </li>
        </ul>
      </section>
      <section className="sources">
        <h2>Zdroje</h2>
        <p>
          Ověřeno dne{" "}
          {brnoMunicipalPartMetadata.verifiedAt.split("-").reverse().join(".")}.
          Informace se mohou před volbami upřesnit.
        </p>
        <ul>
          <li>
            <a
              href="https://mv.gov.cz/clanek/volby-do-zastupitelstev-obci-a-senatu-2026.aspx"
              rel="noreferrer"
              target="_blank"
            >
              Ministerstvo vnitra: volby do zastupitelstev obcí a Senátu 2026
            </a>
          </li>
          <li>
            <a
              href="https://mv.gov.cz/SCRIPT/ViewFile.aspx?docid=22560191"
              rel="noreferrer"
              target="_blank"
            >
              Ministerstvo vnitra: odměny OVK v roce 2026
            </a>
          </li>
          <li>
            <a
              href="https://www.brno.cz/w/volby"
              rel="noreferrer"
              target="_blank"
            >
              Statutární město Brno: volby 2026
            </a>
          </li>
          <li>
            <a
              href="https://www.senat.cz/senat/volby/hledani/o_obvodu.php?O=4&ke_dni=27.06.2026&kod=60"
              rel="noreferrer"
              target="_blank"
            >
              Senát: volební obvod č. 60 Brno-město
            </a>
          </li>
        </ul>
      </section>
      <PublicSiteFooter />
    </main>
  );
}
