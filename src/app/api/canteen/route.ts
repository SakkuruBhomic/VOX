import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import {
  deleteMenuItem,
  getCanteens,
  listMenuItems,
  queryItemPrice,
  upsertMenuItem,
} from "@/services/canteen/canteenService";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function GET(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  const collegeId =
    req.nextUrl.searchParams.get("collegeId") ||
    profile?.collegeId ||
    getDefaultCollegeId();
  const canteenId = req.nextUrl.searchParams.get("canteenId") || undefined;
  const q = req.nextUrl.searchParams.get("q");

  if (q && q.trim()) {
    return NextResponse.json({
      canteens: getCanteens(collegeId),
      comparison: queryItemPrice(collegeId, q.trim()),
    });
  }

  return NextResponse.json({
    canteens: getCanteens(collegeId),
    items: listMenuItems(collegeId, canteenId),
  });
}

export async function POST(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!profile || profile.role !== "canteen" || !profile.canteenId) {
    return NextResponse.json(
      { error: "Only signed-in canteen accounts can modify menu items." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const item = upsertMenuItem(profile.collegeId, profile.canteenId, {
      id: body?.id,
      itemName: body?.itemName,
      price: Number(body?.price),
      available: body?.available,
      category: body?.category,
      aliases: Array.isArray(body?.aliases) ? body.aliases : undefined,
    });
    return NextResponse.json({
      success: true,
      item,
      items: listMenuItems(profile.collegeId, profile.canteenId),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save item." },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}

export async function DELETE(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!profile || profile.role !== "canteen" || !profile.canteenId) {
    return NextResponse.json(
      { error: "Only signed-in canteen accounts can delete menu items." },
      { status: 403 }
    );
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Item id is required." }, { status: 400 });
  }

  const removed = deleteMenuItem(profile.collegeId, profile.canteenId, id);
  if (!removed) {
    return NextResponse.json({ error: "Menu item not found." }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    items: listMenuItems(profile.collegeId, profile.canteenId),
  });
}
