"use client";

import { FormEvent, useState } from "react";
import {
  classifyLookupValue,
  normalizeLookupValue,
  type LookupKind,
} from "@/lib/crypto/lookup-digest";

type LookupItem = {
  id: string;
  status: "ACTIVE" | "RELEASED";
  createdAt: string;
  releasedAt: string | null;
  precinctNumber: string;
  pollingPlace: {
    name: string;
    address: string;
    cityQuarter: { name: string };
  };
};

export function ApplicationLookupExport({
  status,
  municipalPartCode,
  pollingPlaceId,
}: {
  status: "ALL" | "ACTIVE" | "RELEASED";
  municipalPartCode: string | null;
  pollingPlaceId: string | null;
}) {
  const [lookupValue, setLookupValue] = useState("");
  const [items, setItems] = useState<LookupItem[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function prepareLookup(): Promise<{
    kind?: LookupKind;
    value?: string;
  }> {
    if (!lookupValue.trim()) return {};
    const kind = classifyLookupValue(lookupValue);
    const normalized = normalizeLookupValue(kind, lookupValue);
    if (!normalized)
      throw new Error("Zadej platný e-mail nebo telefonní číslo.");
    return { kind, value: normalized };
  }

  async function submitLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    try {
      const lookup = await prepareLookup();
      if (!lookup.kind || !lookup.value)
        throw new Error("Zadej e-mail nebo telefonní číslo.");
      const response = await fetch("/api/admin/applications/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          municipalPartCode: municipalPartCode ?? undefined,
          pollingPlaceId: pollingPlaceId ?? undefined,
          lookupKind: lookup.kind,
          lookupValue: lookup.value,
        }),
      });
      if (!response.ok) throw new Error("Vyhledání se nepodařilo dokončit.");
      const payload = (await response.json()) as { items: LookupItem[] };
      setItems(payload.items);
    } catch (error) {
      setItems(null);
      setMessage(
        error instanceof Error
          ? error.message
          : "Vyhledání se nepodařilo dokončit.",
      );
    }
  }

  return (
    <>
      <section className="panel dashboard-card section">
        <h2>Přesné vyhledání</h2>
        <p>
          Vyhledá pouze záznamy odpovídající zadanému e-mailu nebo telefonu.
          Hodnota se neukládá do adresy stránky.
        </p>
        <form className="admin-filter-grid" onSubmit={submitLookup}>
          <label>
            E-mail nebo telefon
            <input
              value={lookupValue}
              onChange={(event) => setLookupValue(event.target.value)}
              autoComplete="off"
              type="search"
            />
          </label>
          <button className="cta" type="submit">
            Vyhledat
          </button>
        </form>
        {message ? (
          <p className="status-error" role="alert">
            {message}
          </p>
        ) : null}
        {items ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Stav</th>
                  <th>Okrsek</th>
                  <th>Volební místo</th>
                  <th>Vytvořeno</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.status === "ACTIVE" ? "Aktivní" : "Uvolněná"}</td>
                    <td>{item.precinctNumber}</td>
                    <td>
                      {item.pollingPlace.name} — {item.pollingPlace.address}
                    </td>
                    <td>{formatDate(item.createdAt)}</td>
                  </tr>
                ))}
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={4}>
                      Nenalezli jsme žádnou odpovídající přihlášku.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
      <section className="panel dashboard-card section">
        <h2>Export přihlášek</h2>
        <p>Stáhne zašifrovaný balíček aktivních přihlášek.</p>
        <form
          action="/api/admin/applications/export"
          className="admin-filter-grid"
          method="post"
        >
          <button className="cta" type="submit">
            Stáhnout šifrovaný balíček
          </button>
        </form>
      </section>
    </>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
