import { NextRequest, NextResponse } from 'next/server';
import { getDb, MAX_MACHINES } from '@/lib/db';
import { v4 as uuid } from 'uuid';
import fs from 'fs';
import path from 'path';

export async function GET() {
  const db = getDb();
  const planograms = db.prepare(`
    SELECT p.*,
      json_group_array(
        json_object(
          'id', pi.id,
          'position', pi.position,
          'filename', pi.filename,
          'original_name', pi.original_name
        )
      ) as images
    FROM planograms p
    LEFT JOIN planogram_images pi ON pi.planogram_id = p.id
    GROUP BY p.id
    ORDER BY p.month_start DESC
  `).all();

  const result = planograms.map((p: any) => ({
    ...p,
    images: JSON.parse(p.images).filter((i: any) => i.id !== null)
      .sort((a: any, b: any) => a.position - b.position),
  }));

  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const monthStart = formData.get('month_start') as string;
  const monthEnd = formData.get('month_end') as string;

  if (!monthStart || !monthEnd) {
    return NextResponse.json({ error: 'month_start and month_end required' }, { status: 400 });
  }

  const db = getDb();
  const planogramId = uuid();

  db.prepare('INSERT INTO planograms (id, month_start, month_end) VALUES (?, ?, ?)').run(
    planogramId, monthStart, monthEnd
  );

  const imgDir = path.join(process.cwd(), 'data', 'images');
  if (!fs.existsSync(imgDir)) fs.mkdirSync(imgDir, { recursive: true });

  for (let i = 0; i < MAX_MACHINES; i++) {
    const file = formData.get(`image_${i}`) as File | null;
    if (file && file.size > 0) {
      const imageId = uuid();
      const ext = path.extname(file.name) || '.jpg';
      const filename = `${imageId}${ext}`;
      const buffer = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(path.join(imgDir, filename), buffer);

      db.prepare(
        'INSERT INTO planogram_images (id, planogram_id, position, filename, original_name) VALUES (?, ?, ?, ?, ?)'
      ).run(imageId, planogramId, i, filename, file.name);

      // Initialize empty drawing
      db.prepare(
        'INSERT INTO drawings (id, image_id, strokes) VALUES (?, ?, ?)'
      ).run(uuid(), imageId, '[]');
    }
  }

  return NextResponse.json({ id: planogramId }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const db = getDb();

  // Delete associated image files
  const images = db.prepare('SELECT filename FROM planogram_images WHERE planogram_id = ?').all(id) as any[];
  const imgDir = path.join(process.cwd(), 'data', 'images');
  for (const img of images) {
    const filepath = path.join(imgDir, img.filename);
    if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
  }

  db.prepare('DELETE FROM planograms WHERE id = ?').run(id);
  return NextResponse.json({ ok: true });
}
