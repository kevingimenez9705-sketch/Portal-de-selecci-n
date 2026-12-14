// ══════════════════════════════════════════════
//  STORAGE.GS — PDFs de las búsquedas en Google Drive
//  (reemplaza al bucket "Busquedas-pdfs" de Supabase Storage)
//  Cada archivo se guarda en la carpeta del portal con nombre = ruta
//  (la misma que queda en archivos.url), así se encuentra por nombre.
// ══════════════════════════════════════════════

function bucketFolder_(bucket) {
  const root = getFolder_();
  const it = root.getFoldersByName(bucket);
  return it.hasNext() ? it.next() : root.createFolder(bucket);
}

function findFile_(bucket, path) {
  const it = bucketFolder_(bucket).getFilesByName(path);
  return it.hasNext() ? it.next() : null;
}

function storageUpload(token, bucket, path, base64, mime) {
  try {
    requireUser_(token);
    if (findFile_(bucket, path)) throw dbError_('The resource already exists', '409');
    const blob = Utilities.newBlob(Utilities.base64Decode(base64), mime || 'application/pdf', path);
    const f = bucketFolder_(bucket).createFile(blob);
    return JSON.stringify({ data: { path: path, id: f.getId() }, error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

function storageRemove(token, bucket, paths) {
  try {
    requireUser_(token);
    (paths || []).forEach(p => { const f = findFile_(bucket, p); if (f) f.setTrashed(true); });
    return JSON.stringify({ data: paths || [], error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

// Devuelve el link de Drive del archivo. Quien lo abra necesita acceso a la
// carpeta del portal (compartirla con el equipo, ver README).
function storageSignedUrl(token, bucket, path) {
  try {
    requireUser_(token);
    const f = findFile_(bucket, path);
    if (!f) throw dbError_('Object not found', '404');
    return JSON.stringify({ data: { signedUrl: f.getUrl() }, error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}
