import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const pin = process.env.SCORER_PIN ?? "1234";
  const body = (await req.json()) as { pin?: string };
  if (body.pin === pin) {
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: false }, { status: 401 });
}