/** A made-up PDF with words on it, for the tests of reading charts from PDFs */

/** A PDF of one page with text at places on it (y is up the page, as a PDF has it) */
export function pdfOf(texts: [string, number, number, size?: number][]): ArrayBuffer {
  const content = texts
    .map(([text, x, y, size = 10]) => `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`)
    .join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ]
  const body = objects.map((object, i) => `${i + 1} 0 obj\n${object}\nendobj\n`).join('')
  const file = `%PDF-1.4\n${body}trailer\n<< /Root 1 0 R /Size 6 >>\n%%EOF`
  return new TextEncoder().encode(file).buffer as ArrayBuffer
}

/** A PDF of a chart: its lines down the page, a chord to be drawn over a letter as many spaces along as it is typed */
export function chartPdf(lines: string[]): ArrayBuffer {
  // (Helvetica's letters are of many widths: each word is placed by itself, so that a chord is over what it is typed over)
  return pdfOf(
    lines.flatMap((line, i) =>
      [...line.matchAll(/\S+/g)].map((word): [string, number, number] => [
        word[0],
        40 + word.index * 9,
        760 - i * 14,
      ])
    )
  )
}
