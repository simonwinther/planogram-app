import { NextRequest, NextResponse } from 'next/server';
import { getDb, MAX_MACHINES, PlanogramImage } from '@/lib/db';
import { v4 as uuid } from 'uuid';
import fs from 'fs';
import path from 'path';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const db = getDb();
  const planogram = db.prepare('SELECT * FROM planograms WHERE id = ?').get(params.id);
  if (!planogram) {
    return NextResponse.json({ error: 'not found' }, { status: 404 });
  }

  const formData = await req.formData();
  const monthStart = formData.get('month_start') as string | null;
  const monthEnd = formData.get('month_end') as string | null;

  if (monthStart && monthEnd) {
    db.prepare('UPDATE planograms SET month_start = ?, month_end = ? WHERE id = ?').run(
      monthStart, monthEnd, params.id
    );
  }

  const imgDir = path.join(process.cwd(), 'data', 'images');
  if (!fs.existsSync(imgDir)) fs.mkdirSync(imgDir, { recursive: true });

  for (let i = 0; i < MAX_MACHINES; i++) {
    const file = formData.get(`image_${i}`) as File | null;
    const remove = formData.get(`remove_${i}`) === '1';
    const hasNewFile = !!file && file.size > 0;

    if (!remove && !hasNewFile) continue;

    // Removing or replacing: drop the existing image (and its drawing via cascade)
    const existing = db.prepare(
      'SELECT * FROM planogram_images WHERE planogram_id = ? AND position = ?'
    ).get(params.id, i) as PlanogramImage | undefined;

    if (existing) {
      const filepath = path.join(imgDir, existing.filename);
      if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
      db.prepare('DELETE FROM planogram_images WHERE id = ?').run(existing.id);
    }

    if (hasNewFile) {
      const imageId = uuid();
      const ext = path.extname(file.name) || '.jpg';
      const filename = `${imageId}${ext}`;
      const buffer = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(path.join(imgDir, filename), buffer);

      db.prepare(
        'INSERT INTO planogram_images (id, planogram_id, position, filename, original_name) VALUES (?, ?, ?, ?, ?)'
      ).run(imageId, params.id, i, filename, file.name);

      db.prepare(
        'INSERT INTO drawings (id, image_id, strokes) VALUES (?, ?, ?)'
      ).run(uuid(), imageId, '[]');
    }
  }

  return NextResponse.json({ ok: true });
}
