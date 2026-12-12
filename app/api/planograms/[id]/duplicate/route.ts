import { NextResponse } from 'next/server';
import { getDb, Planogram, PlanogramImage } from '@/lib/db';
import { v4 as uuid } from 'uuid';
import fs from 'fs';
import path from 'path';

function shiftPeriod(start: string, end: string): { start: string; end: string } {
  const toIndex = (v: string) => {
    const [y, m] = v.split('-').map(Number);
    return y * 12 + (m - 1);
  };
  const toStr = (idx: number) => `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;

  const length = toIndex(end) - toIndex(start);
  const newStart = toIndex(end) + 1;
  return { start: toStr(newStart), end: toStr(newStart + length) };
}

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const db = getDb();
  const source = db.prepare('SELECT * FROM planograms WHERE id = ?').get(params.id) as Planogram | undefined;
  if (!source) {
    return NextResponse.json({ error: 'not found' }, { status: 404 });
  }

  const period = shiftPeriod(source.month_start, source.month_end);
  const newId = uuid();
  db.prepare('INSERT INTO planograms (id, month_start, month_end) VALUES (?, ?, ?)').run(
    newId, period.start, period.end
  );

  const imgDir = path.join(process.cwd(), 'data', 'images');
  const images = db.prepare(
    'SELECT * FROM planogram_images WHERE planogram_id = ? ORDER BY position'
  ).all(params.id) as PlanogramImage[];

  for (const img of images) {
    const imageId = uuid();
    const filename = `${imageId}${path.extname(img.filename) || '.jpg'}`;
    const src = path.join(imgDir, img.filename);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(imgDir, filename));

    db.prepare(
      'INSERT INTO planogram_images (id, planogram_id, position, filename, original_name) VALUES (?, ?, ?, ?, ?)'
    ).run(imageId, newId, img.position, filename, img.original_name);

    const drawing = db.prepare('SELECT strokes FROM drawings WHERE image_id = ?').get(img.id) as { strokes: string } | undefined;
    db.prepare('INSERT INTO drawings (id, image_id, strokes) VALUES (?, ?, ?)').run(
      uuid(), imageId, drawing?.strokes ?? '[]'
    );
  }

  return NextResponse.json({ id: newId }, { status: 201 });
}
