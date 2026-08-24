"use client";

import { useEffect, useMemo, useState } from "react";
import type { PublicMunicipalPartOption } from "@/server/public-registration/availability";
import { PublicRegistrationForm } from "@/components/public-registration-form";
import { PUBLIC_REGISTRATION_CLOSED_HOME_MESSAGE } from "@/server/registration/deadline";

export function czechCardinal(value: number, forms: [string, string, string]): string {
  const modulo100 = value % 100;
  if (modulo100 >= 11 && modulo100 <= 14) return forms[2];
  const modulo10 = value % 10;
  if (modulo10 === 1) return forms[0];
  if (modulo10 >= 2 && modulo10 <= 4) return forms[1];
  return forms[2];
}

export function formatRegistrationCountdown(milliseconds: number): string {
  const totalMinutes = Math.max(0, Math.ceil(milliseconds / 60_000));
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${czechCardinal(days, ["den", "dny", "dní"])}`);
  if (hours > 0) parts.push(`${hours} ${czechCardinal(hours, ["hodina", "hodiny", "hodin"])}`);
  parts.push(`${minutes} ${czechCardinal(minutes, ["minuta", "minuty", "minut"])}`);
  return parts.join(", ");
}

interface PublicRegistrationWindowProps {
  deadlineIso: string;
  serverNowIso: string;
  electionName: string;
  electionYear: number;
  recaptchaSiteKey: string;
  municipalParts: PublicMunicipalPartOption[];
}

export function PublicRegistrationWindow({ deadlineIso, serverNowIso, electionName, electionYear, recaptchaSiteKey, municipalParts }: PublicRegistrationWindowProps) {
  const deadlineMs = useMemo(() => new Date(deadlineIso).getTime(), [deadlineIso]);
  const serverNowMs = useMemo(() => new Date(serverNowIso).getTime(), [serverNowIso]);
  const [nowMs, setNowMs] = useState(serverNowMs);
  useEffect(() => {
    const browserStartMs = Date.now();
    const update = () => setNowMs(serverNowMs + Date.now() - browserStartMs);
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [serverNowMs]);
  if (nowMs > deadlineMs) return <section className="panel empty-state" aria-live="polite"><p>{PUBLIC_REGISTRATION_CLOSED_HOME_MESSAGE}</p></section>;
  return <><p className="registration-deadline" aria-live="polite">Do konce přihlašování zbývá: {formatRegistrationCountdown(deadlineMs - nowMs)}.</p><PublicRegistrationForm electionName={electionName} electionYear={electionYear} recaptchaSiteKey={recaptchaSiteKey} municipalParts={municipalParts} /></>;
}
