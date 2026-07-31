import { NextResponse } from "next/server";
import { z } from "zod";
import { listAvailablePrecincts } from "@/server/public-registration/availability";

const precinctQuerySchema = z.object({
  pollingPlaceId: z.string().trim().min(1),
});

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = precinctQuerySchema.safeParse({
    pollingPlaceId: url.searchParams.get("pollingPlaceId"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Zadej volební místo.",
      },
      {
        status: 400,
      },
    );
  }

  const precincts = await listAvailablePrecincts(
    undefined,
    undefined,
    parsed.data.pollingPlaceId,
  );

  return NextResponse.json({
    precincts,
  });
}
