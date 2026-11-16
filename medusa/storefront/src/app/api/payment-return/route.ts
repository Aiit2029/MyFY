import { NextResponse } from "next/server"
export async function GET() { return NextResponse.json({ error: "Payment redirects are not enabled in TEST manual payment mode" }, { status: 404 }) }
