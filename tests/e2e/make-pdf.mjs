// Writes a small portrait PDF with one coloured block per page, so the
// end-to-end test has a second document that differs from the sample slides in
// page count and shape. Only shapes are drawn: no fonts, no images.
const COLOURS = ['0.12 0.23 0.54', '0.70 0.20 0.20', '0.15 0.50 0.30', '0.55 0.40 0.10'];

export function portraitPdf(pageCount, { width = 360, height = 480 } = {}) {
  const objects = [];
  const add = body => objects.push(body); // the new length is the object number
  const catalog = add('');
  const pages = add('');
  const kids = [];
  for (let index = 0; index < pageCount; index++) {
    // Each page has one more stripe than the one before, so they look different.
    const stripes = Array.from({ length: index + 1 }, (_, i) => `${40 + i * 30} 40 20 ${height - 80} re f`).join('\n');
    const stream = `${COLOURS[index % COLOURS.length]} rg\n${stripes}\n`;
    const content = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
    kids.push(add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << >> /Contents ${content} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objects[pages - 1] = `<< /Type /Pages /Kids [${kids.map(n => `${n} 0 R`).join(' ')}] /Count ${pageCount} >>`;

  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = Buffer.byteLength(out);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
