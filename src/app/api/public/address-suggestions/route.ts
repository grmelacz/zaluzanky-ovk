import { NextResponse } from "next/server";
import { z } from "zod";
import { searchMapyAddressSuggestionsFromEnv } from "@/server/public-registration/mapy-suggestions";

const suggestionQuerySchema = z.object({
  query: z.string().trim().min(3, "Zadej alespoň 3 znaky."),
});

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = suggestionQuerySchema.safeParse({
    query: url.searchParams.get("query"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Zadej alespoň 3 znaky.",
      },
      { status: 400 },
    );
  }

  const suggestions = await searchMapyAddressSuggestionsFromEnv(
    parsed.data.query,
  );

  return NextResponse.json({
    suggestions,
  });
}
