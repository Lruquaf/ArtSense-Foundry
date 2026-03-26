/**
 * POST /api/auth/logout
 *
 * auth-token cookie'sini sıfırlayarak oturumu sonlandırır.
 * Response: { success: true }
 */

import { NextResponse } from "next/server";
import { AUTH_COOKIE_NAME } from "@/lib/auth/jwt";

export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  const res = NextResponse.json({ success: true });
  res.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
  });
  return res;
}
