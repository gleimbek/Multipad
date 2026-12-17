import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, x-client-info, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
const clean = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

function safeEqual(a: string, b: string) {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const teacherPassword = Deno.env.get('MULTIPAD_TEACHER_PASSWORD') ?? '';
  // MULTIPAD_TEACHER_PASSWORD es OPCIONAL: si no existe, Review Submissions no pide contraseña.
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Falta configurar SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno de la función.' }, 503);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Solicitud JSON inválida.' }, 400); }
  const action = clean(body.action, 20);
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  if (action === 'submit') {
    const assignmentId = clean(body.assignment_id, 100);
    const assignmentTitle = clean(body.assignment_title, 200);
    const studentId = clean(body.student_id, 100);
    const studentName = clean(body.student_name, 150);
    const fileName = clean(body.file_name, 180).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-') || 'entrega.zip';
    const parsedSubmittedAt = Date.parse(String(body.submitted_at ?? ''));
    const submittedAt = Number.isNaN(parsedSubmittedAt) ? new Date().toISOString() : new Date(parsedSubmittedAt).toISOString();
    const encoded = String(body.zip_base64 ?? '');
    if (!assignmentId || !assignmentTitle || !studentId || !studentName || !encoded) {
      return json({ error: 'Faltan datos obligatorios de la entrega.' }, 400);
    }
    if (encoded.length > 21_000_000) return json({ error: 'El ZIP supera el límite permitido de 15 MB.' }, 413);
    let bytes: Uint8Array;
    try {
      const binary = atob(encoded);
      bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } catch { return json({ error: 'El archivo ZIP no tiene una codificación válida.' }, 400); }
    if (bytes.length < 22 || bytes.length > 15 * 1024 * 1024) return json({ error: 'El ZIP está vacío o supera 15 MB.' }, 400);
    // Verificación básica de firma ZIP (local file header o empty archive EOCD).
    const sig = new TextDecoder().decode(bytes.slice(0, 4));
    const tail = new TextDecoder().decode(bytes.slice(Math.max(0, bytes.length - 22), Math.max(0, bytes.length - 18)));
    if (sig !== 'PK\u0003\u0004' && tail !== 'PK\u0005\u0006') return json({ error: 'El archivo recibido no parece ser un ZIP válido.' }, 400);

    const requestedId = clean(body.submission_id, 50);
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const submissionId = uuidRe.test(requestedId) ? requestedId.toLowerCase() : crypto.randomUUID();
    // Idempotencia: si un reintento llega con el mismo ID, no se duplica la entrega.
    const { data: existing } = await supabase.from('multipad_submissions').select('id').eq('id', submissionId).maybeSingle();
    if (existing) return json({ ok: true, submission_id: existing.id, duplicate: true });
    const storagePath = `${encodeURIComponent(assignmentId)}/${submissionId}.zip`;
    const { error: uploadError } = await supabase.storage.from('multipad-submissions').upload(storagePath, bytes, {
      contentType: 'application/zip', upsert: false,
    });
    if (uploadError) return json({ error: `No se pudo guardar el ZIP: ${uploadError.message}` }, 500);

    const { data, error: insertError } = await supabase.from('multipad_submissions').insert({
      id: submissionId, assignment_id: assignmentId, assignment_title: assignmentTitle,
      student_id: studentId, student_name: studentName, submitted_at: submittedAt,
      file_name: fileName, storage_path: storagePath, file_size: bytes.length,
    }).select('id').single();
    if (insertError) {
      await supabase.storage.from('multipad-submissions').remove([storagePath]);
      return json({ error: `No se pudo registrar la entrega: ${insertError.message}` }, 500);
    }
    return json({ ok: true, submission_id: data.id });
  }

  if (teacherPassword) {
    const suppliedPassword = String(body.teacher_password ?? '');
    if (!safeEqual(suppliedPassword, teacherPassword)) return json({ error: 'Contraseña docente incorrecta.' }, 401);
  }

  if (action === 'list') {
    const { data, error } = await supabase.from('multipad_submissions')
      .select('id,assignment_id,assignment_title,student_id,student_name,submitted_at,created_at,file_name,file_size')
      .order('created_at', { ascending: false }).limit(1000);
    if (error) return json({ error: `No se pudieron consultar las entregas: ${error.message}` }, 500);
    return json({ submissions: data ?? [] });
  }

  if (action === 'download') {
    const submissionId = clean(body.submission_id, 50);
    const { data: row, error: rowError } = await supabase.from('multipad_submissions')
      .select('storage_path').eq('id', submissionId).maybeSingle();
    if (rowError || !row) return json({ error: 'No se encontró la entrega solicitada.' }, 404);
    const { data, error } = await supabase.storage.from('multipad-submissions').createSignedUrl(row.storage_path, 120);
    if (error || !data?.signedUrl) return json({ error: `No se pudo generar el enlace de descarga: ${error?.message ?? 'error desconocido'}` }, 500);
    return json({ signed_url: data.signedUrl });
  }

  return json({ error: 'Acción desconocida.' }, 400);
});
