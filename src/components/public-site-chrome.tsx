import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import logo from "../../assets/logo-zaluzanky.svg";

export function PublicSiteHeader() {
  return (
    <header className="public-header">
      <Link className="public-logo" href="/" aria-label="OVK 2026 – úvod">
        <Image alt="Za Lužánky" priority src={logo} />
        <span>OVK 2026</span>
      </Link>
      <nav aria-label="Hlavní navigace" className="public-nav">
        <Link href="/#registrace">Registrace</Link>
        <Link href={"/financni-odmena" as Route}>Finanční odměna</Link>
        <a
          href="https://www.za-luzanky.cz"
          rel="noopener noreferrer"
          target="_blank"
        >
          Hnutí Za Lužánky
        </a>
      </nav>
    </header>
  );
}

export function PublicSiteFooter() {
  return (
    <footer className="public-footer">
      <span>Za Lužánky, Skřivanova 337/7, 602 00 Brno, IČ 24070408.</span>
      <Link href={"/statistika" as Route}>Statistika</Link>
      <Link href={"/ochrana-osobnich-udaju" as Route}>
        Ochrana osobních údajů
      </Link>
      <Link href="/admin/login">Přihlášení administrátora</Link>
    </footer>
  );
}
