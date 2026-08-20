export const PUBLIC_REGISTRATION_ACKNOWLEDGEMENT_FOOTNOTE =
  "*Podle § 37 písm. b) zákona č. 88/2024 Sb., o správě voleb, můžeš být členem okrskové volební komise v kterékoli městské části - jen ne v té, kde sám/sama kandiduješ (za jakoukoli stranu nebo hnutí). Pokud kandiduješ jen do zastupitelstva města, účasti v komisi v městských částech to nebrání.";

export function getPublicRegistrationAcknowledgement(
  municipalPartName?: string | null,
): string {
  return municipalPartName
    ? `Prohlašuji, že v MČ ${municipalPartName} nekandiduji* a beru na vědomí`
    : "Prohlašuji, že ve vybrané městské části nekandiduji* a beru na vědomí";
}
