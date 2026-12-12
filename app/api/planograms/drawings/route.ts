import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { v4 as uuid } from 'uuid';

export async function GET(req: NextRequest) {
  const imageId = req.nextUrl.searchParams.get('image_id');
  if (!imageId) return NextResponse.json({ error: 'image_id required' }, { status: 400 });

  const db = getDb();
  const drawing = db.prepare('SELECT * FROM drawings WHERE image_id = ?').get(imageId) as any;

  return NextResponse.json(
    drawing
      ? { strokes: JSON.parse(drawing.strokes), updated_at: drawing.updated_at }
      : { strokes: [], updated_at: null },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

async function save(req: NextRequest) {
  const { image_id, strokes } = await req.json();
  if (!image_id) return NextResponse.json({ error: 'image_id required' }, { status: 400 });

  const db = getDb();
  try {
    db.prepare(`
      INSERT INTO drawings (id, image_id, strokes, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(image_id) DO UPDATE SET
        strokes = excluded.strokes,
        updated_at = excluded.updated_at
    `).run(uuid(), image_id, JSON.stringify(strokes));
  } catch {
    // image no longer exists (deleted/replaced while a save was queued)
    return NextResponse.json({ error: 'image not found' }, { status: 410 });
  }

  return NextResponse.json({ ok: true });
}

export async function PUT(req: NextRequest) {
  return save(req);
}

// sendBeacon can only POST — same behavior as PUT
export async function POST(req: NextRequest) {
  return save(req);
}
