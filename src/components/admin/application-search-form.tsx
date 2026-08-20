"use client";

import { useState } from "react";
import { LocalizedTime } from "@/components/localized-time";

export function ApplicationSearchForm({
  action,
}: {
  action: (formData: FormData) => Promise<{
    ok: boolean;
    message: string | null;
    items: Array<{
      id: string;
      status: string;
      createdAt: string;
      precinctNumber: string;
      pollingPlace: { name: string; address: string };
    }>;
  }>;
}) {
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof action>
  > | null>(null);
  return (
    <>
      <form
        className="field-grid search-form"
        action={async (formData) => setResult(await action(formData))}
      >
        <label>
          <span>Číslo přihlášky</span>
          <input name="applicationId" autoComplete="off" />
        </label>
        <label>
          <span>E-mail nebo telefon</span>
          <input name="lookupValue" autoComplete="off" type="search" />
        </label>
        <button className="cta" type="submit">
          Vyhledat
        </button>
      </form>
      {result?.message ? (
        <p className="status-error" role="alert">
          {result.message}
        </p>
      ) : null}
      {result?.ok ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Vytvořeno</th>
                <th>Stav</th>
                <th>Okrsek</th>
                <th>Volební místo</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <LocalizedTime iso={item.createdAt} />
                  </td>
                  <td>{item.status === "ACTIVE" ? "Aktivní" : "Uvolněná"}</td>
                  <td>{item.precinctNumber}</td>
                  <td>
                    {item.pollingPlace.name} — {item.pollingPlace.address}
                  </td>
                  <td>
                    <a
                      className="inline-button"
                      href={`/admin/applications/${item.id}`}
                    >
                      Otevřít
                    </a>
                  </td>
                </tr>
              ))}
              {result.items.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    Nenalezli jsme žádnou odpovídající přihlášku.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
