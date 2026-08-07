"use client";

import { FormEvent, useRef, useState } from "react";
import {
  classifyLookupValue,
  createLookupDigest,
  normalizeLookupValue,
  type LookupKind,
} from "@/lib/crypto/lookup-digest";

type LookupItem = {
  id: string;
  status: "ACTIVE" | "RELEASED";
  createdAt: string;
  releasedAt: string | null;
  precinctNumber: string;
  pollingPlace: { name: string; address: string; cityQuarter: { name: string } };
};

export function ApplicationLookupExport({
  status,
  cityQuarterId,
  pollingPlaceId,
}: {
  status: "ALL" | "ACTIVE" | "RELEASED";
  cityQuarterId: string | null;
  pollingPlaceId: string | null;
}) {
  const exportForm = useRef<HTMLFormElement>(null);
  const exportLookupKind = useRef<HTMLInputElement>(null);
  const exportLookupDigest = useRef<HTMLInputElement>(null);
  const [lookupValue, setLookupValue] = useState("");
  const [format, setFormat] = useState<"csv" | "xlsx">("csv");
  const [items, setItems] = useState<LookupItem[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function prepareLookup(): Promise<{ kind?: LookupKind; digest?: string }> {
    if (!lookupValue.trim()) return {};
    const kind = classifyLookupValue(lookupValue);
    const normalized = normalizeLookupValue(kind, lookupValue);
    if (!normalized) throw new Error("Zadej platný e-mail nebo telefonní číslo.");
    const digest = await createLookupDigest(kind, normalized);
    return { kind, digest };
  }

  async function submitLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    try {
      const lookup = await prepareLookup();
      if (!lookup.kind || !lookup.digest) throw new Error("Zadej e-mail nebo telefonní číslo.");
      const response = await fetch("/api/admin/applications/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          cityQuarterId: cityQuarterId ?? undefined,
          pollingPlaceId: pollingPlaceId ?? undefined,
          lookupKind: lookup.kind,
          lookupDigest: lookup.digest,
        }),
      });
      if (!response.ok) throw new Error("Vyhledání se nepodařilo dokončit.");
      const payload = await response.json() as { items: LookupItem[] };
      setItems(payload.items);
    } catch (error) {
      setItems(null);
      setMessage(error instanceof Error ? error.message : "Vyhledání se nepodařilo dokončit.");
    }
  }

  async function submitExport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    try {
      const lookup = await prepareLookup();
      // Native submit intentionally bypasses this handler. Set the two opaque
      // inputs directly so React batching cannot submit stale state.
      if (exportLookupKind.current) exportLookupKind.current.value = lookup.kind ?? "";
      if (exportLookupDigest.current) exportLookupDigest.current.value = lookup.digest ?? "";
      exportForm.current?.submit();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Export se nepodařilo připravit.");
    }
  }

  return <>
    <section className="panel dashboard-card section">
      <h2>Přesné vyhledání</h2>
      <p>Vyhledá pouze záznamy odpovídající zadanému e-mailu nebo telefonu. Hodnota se neukládá do adresy stránky.</p>
      <form className="admin-filter-grid" onSubmit={submitLookup}>
        <label>
          E-mail nebo telefon
          <input value={lookupValue} onChange={(event) => setLookupValue(event.target.value)} autoComplete="off" type="search" />
        </label>
        <button className="cta" type="submit">Vyhledat</button>
      </form>
      {message ? <p className="status-error" role="alert">{message}</p> : null}
      {items ? <div className="table-wrap"><table><thead><tr><th>Stav</th><th>Okrsek</th><th>Volební místo</th><th>Vytvořeno</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.status === "ACTIVE" ? "Aktivní" : "Uvolněná"}</td><td>{item.precinctNumber}</td><td>{item.pollingPlace.name} — {item.pollingPlace.address}</td><td>{formatDate(item.createdAt)}</td></tr>)}{items.length === 0 ? <tr><td colSpan={4}>Nenalezli jsme žádnou odpovídající přihlášku.</td></tr> : null}</tbody></table></div> : null}
    </section>
    <section className="panel dashboard-card section">
      <h2>Export aplikací</h2>
      <p>Export obsahuje všechny záznamy odpovídající filtru, ne pouze aktuální stránku.</p>
      <form ref={exportForm} action="/api/admin/applications/export" className="admin-filter-grid" method="post" onSubmit={submitExport}>
        <input name="status" type="hidden" value={status === "ALL" ? "ACTIVE" : status} />
        {cityQuarterId ? <input name="cityQuarterId" type="hidden" value={cityQuarterId} /> : null}
        {pollingPlaceId ? <input name="pollingPlaceId" type="hidden" value={pollingPlaceId} /> : null}
        <input ref={exportLookupKind} name="lookupKind" type="hidden" defaultValue="" />
        <input ref={exportLookupDigest} name="lookupDigest" type="hidden" defaultValue="" />
        <label>
          E-mail nebo telefon pro přesný export (nepovinné)
          <input value={lookupValue} onChange={(event) => setLookupValue(event.target.value)} autoComplete="off" type="search" />
        </label>
        <label>
          Formát
          <select value={format} onChange={(event) => setFormat(event.target.value as "csv" | "xlsx")} name="format">
            <option value="csv">CSV</option><option value="xlsx">XLSX</option>
          </select>
        </label>
        <button className="cta" type="submit">Stáhnout export</button>
      </form>
    </section>
  </>;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("cs-CZ", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
