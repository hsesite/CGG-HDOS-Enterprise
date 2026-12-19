export interface ExtractedChecklistItem {
  question: string;
  standardRef: string;
  criticality: 'CRITICAL' | 'MAJOR' | 'MINOR';
  section?: 'GENERAL' | 'HD_CMT' | 'FUEL_LUBE' | 'WATER_TRUCK';
  hazardCode?: string;
}

export interface ExtractedDocumentContent {
  text: string;
  pageOrSheetCount: number;
  sourceType: 'PDF' | 'DOCX' | 'XLSX';
}

const normalizeText = (value: string): string =>
  value
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export async function extractDocumentText(
  file: Blob,
  fileName: string
): Promise<ExtractedDocumentContent> {
  const extension = fileName.split('.').pop()?.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (extension === 'pdf') {
    const [pdfjsLib, pdfWorker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker.default;
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
    });
    const pdf = await loadingTask.promise;
    const pages: string[] = [];

    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        // Preserve PDF visual rows instead of flattening the whole page into one
        // long line. Checklist extraction relies on row/line boundaries; flattening
        // makes an otherwise readable PDF look like one oversized noise line.
        const positionedItems = content.items
          .filter((item): item is typeof item & { str: string; transform: number[] } =>
            'str' in item && typeof item.str === 'string' && Boolean(item.str.trim()) &&
            'transform' in item && Array.isArray(item.transform)
          )
          .map((item) => ({
            text: item.str.trim(),
            x: Number(item.transform[4]) || 0,
            y: Number(item.transform[5]) || 0,
          }));
        const rows: Array<{ y: number; items: Array<{ text: string; x: number }> }> = [];
        for (const item of positionedItems) {
          // PDF coordinates can differ slightly between text runs on the same row.
          let row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= 3);
          if (!row) {
            row = { y: item.y, items: [] };
            rows.push(row);
          }
          row.items.push({ text: item.text, x: item.x });
        }
        const pageText = rows
          .sort((a, b) => b.y - a.y)
          .map((row) => row.items
            .sort((a, b) => a.x - b.x)
            .map((item) => item.text)
            .join(' ')
          )
          .filter(Boolean)
          .join('\n');
        pages.push(`Halaman ${pageNumber}\n${pageText}`);
      }
    } finally {
      await pdf.destroy();
    }

    const text = normalizeText(pages.join('\n\n'));
    if (!text) {
      throw new Error(
        'PDF tidak memiliki teks yang dapat dibaca. Jika PDF berupa hasil scan/gambar, OCR belum tersedia; gunakan PDF yang memiliki teks atau konversi ke DOCX/XLSX.'
      );
    }
    return { text, pageOrSheetCount: pages.length, sourceType: 'PDF' };
  }

  if (extension === 'docx') {
    const mammothModule = await import('mammoth/mammoth.browser');
    const result = await mammothModule.default.extractRawText({ arrayBuffer: buffer });
    const text = normalizeText(result.value || '');
    if (!text) {
      throw new Error('Teks DOCX tidak berhasil diekstrak atau dokumen kosong.');
    }
    return { text, pageOrSheetCount: 1, sourceType: 'DOCX' };
  }

  if (extension === 'xlsx' || extension === 'xls') {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array', cellText: true });
    const sections = workbook.SheetNames.map((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        raw: false,
        defval: '',
        blankrows: false,
      });

      const lines = rows
        .map((row) =>
          row
            .map((cell) => String(cell ?? '').trim())
            .filter(Boolean)
            .join(' | ')
        )
        .filter(Boolean);

      return `Sheet: ${sheetName}\n${lines.join('\n')}`;
    });

    const text = normalizeText(sections.join('\n\n'));
    if (!text) {
      throw new Error('Tidak ada isi sel yang dapat dibaca pada berkas XLSX.');
    }
    return {
      text,
      pageOrSheetCount: workbook.SheetNames.length,
      sourceType: 'XLSX',
    };
  }

  throw new Error('Format ekstraksi tidak didukung. Gunakan PDF, DOCX, atau XLSX.');
}

const cleanCandidate = (line: string): string =>
  line
    .replace(/^\s*(?:[-*•▪◦]+|\d{1,3}\s*[.)、]|[a-zA-Z]\s*[.)])\s*/, '')
    .replace(/^\s*\[[ xX✓✔]?\]\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/[|;:,.\s]+$/g, '')
    .trim();

const isNoiseLine = (line: string): boolean => {
  const value = line.trim().toLowerCase();
  if (value.length < 12 || value.length > 260) return true;
  if (/^(halaman|page|sheet|lembar)\s*[:#]?\s*\d*/i.test(value)) return true;
  if (/^(no\.?|nomor|tanggal|date|nama|name|jabatan|departemen|lokasi|location|paraf|tanda tangan)\s*[:|]/i.test(value)) return true;
  if (/^(cgg[-/]|sop[-/]|ik[-/]|wi[-/]|form[-/])[\w./-]{2,}$/i.test(value)) return true;
  return false;
};

const looksLikeChecklistItem = (rawLine: string): boolean => {
  const line = rawLine.trim();
  const cleaned = cleanCandidate(line);
  if (isNoiseLine(cleaned)) return false;

  const hasListPrefix =
    /^\s*(?:[-*•▪◦]+|\d{1,3}\s*[.)、]|[a-zA-Z]\s*[.)])\s+/.test(line) ||
    /^\s*\[[ xX✓✔]?\]\s*/.test(line);
  const hasQuestionMark = /[?？]\s*$/.test(cleaned);
  const hasCheckLanguage =
    /\b(apakah|pastikan|periksa|periksa(?:an)?|cek|diperiksa|memastikan|terpasang|berfungsi|tersedia|sesuai|lengkap|aman|layak|utuh|bebas|tanpa|kondisi|fungsi|inspeksi|pemeriksaan|verifikasi|wajib|check|inspect|ensure|verify|condition|function|available|complete|safe)\b/i.test(cleaned);

  return hasListPrefix || hasQuestionMark || hasCheckLanguage;
};

const inferCriticality = (
  text: string
): ExtractedChecklistItem['criticality'] => {
  if (/\b(kritis|critical|fatal|fatality|rem darurat|emergency brake|interlock|gas beracun|ledakan|kebakaran|jatuh dari ketinggian)\b/i.test(text)) {
    return 'CRITICAL';
  }
  if (/\b(major|tinggi|high risk|risiko tinggi|kebocoran|kerusakan|pengaman|proteksi|alat pelindung)\b/i.test(text)) {
    return 'MAJOR';
  }
  return 'MINOR';
};

const inferStandardRef = (line: string): string => {
  const match = line.match(
    /\b(?:Kepmen|Kepdirjen|Permen(?:aker| ESDM)?|SNI|ISO|SMKP|SOP|IK|WI|UU|PP)\s*[-./A-Za-z0-9 ]{0,48}\d[A-Za-z0-9./-]*/i
  );
  return match?.[0]?.trim() || 'Perlu diverifikasi saat review';
};

/**
 * Prefer actual numbered inspection rows in DOCX tables over headings,
 * risk matrices, instructions, and other text that merely looks like a checklist.
 */
type SourceTable = { name: string; rows: string[][] };

const normalizeCell = (value: unknown): string =>
  normalizeText(String(value ?? '')).replace(/\s+/g, ' ').trim();

const isChecklistHeader = (cells: string[]): boolean =>
  cells.some((cell) => /(hal.?hal yang diperiksa|hal yang diperiksa|item(?: pemeriksaan| yang diperiksa)?|uraian pemeriksaan|check.?list|inspection item)/i.test(cell));

const isHeaderNoise = (value: string): boolean =>
  /^(no\.?|nomor|item|hal.?hal yang diperiksa|hal yang diperiksa|item yang diperiksa|uraian pemeriksaan|checklist|kondisi|kondisi aktual|hasil|ok|not ok|yes|no|ya|tidak|kode bahaya|tingkat risiko|tingkat resiko|risiko|resiko|keterangan|catatan|remarks?)$/i.test(value.trim());

const buildItemsFromTables = (tables: SourceTable[]): ExtractedChecklistItem[] => {
  const output: ExtractedChecklistItem[] = [];
  for (const table of tables) {
    const rows = table.rows.map((row) => row.map(normalizeCell));
    const headerIndex = rows.findIndex((row, index) =>
      isChecklistHeader([...row, ...(rows[index + 1] || [])])
    );
    if (headerIndex < 0) continue;

    const header = rows[headerIndex];
    const nextHeader = rows[headerIndex + 1] || [];
    const combined = header.map((cell, index) => (cell + ' ' + (nextHeader[index] || '')).trim());
    const questionIndex = combined.findIndex((cell) =>
      /(hal.?hal yang diperiksa|hal yang diperiksa|item(?: pemeriksaan| yang diperiksa)?|uraian pemeriksaan|check.?list|inspection item|pertanyaan)/i.test(cell)
    );
    const numberIndex = combined.findIndex((cell) => /^(no\.?|nomor|no urut)$/i.test(cell));
    const hazardIndex = combined.findIndex((cell) => /(kode bahaya|tingkat risiko|tingkat resiko|risk level)/i.test(cell));
    const questionCol = questionIndex >= 0 ? questionIndex : (() => {
      let best = -1, score = -1;
      const width = Math.max(...rows.slice(headerIndex + 1).map((row) => row.length), header.length);
      for (let col = 0; col < width; col++) {
        const values = rows.slice(headerIndex + 1).map((row) => row[col] || '');
        const candidateScore = values.filter((value) => value.length >= 18 && !isHeaderNoise(value)).length;
        if (candidateScore > score) { score = candidateScore; best = col; }
      }
      return best;
    })();
    if (questionCol < 0) continue;

    // Join wrapped PDF/Office table rows back into one checklist item when
    // the source has a sequence-number column. Continuation rows have no number.
    const dataRows: string[][] = [];
    for (const sourceRow of rows.slice(headerIndex + 1)) {
      const row = [...sourceRow];
      const rowNumber = numberIndex >= 0 ? normalizeCell(row[numberIndex]) : '';
      const isNumbered = /^\d{1,3}[.)]?$/.test(rowNumber);
      const continuationText = normalizeCell(row[questionCol]);
      const previous = dataRows[dataRows.length - 1];
      if (numberIndex >= 0 && !isNumbered && previous && continuationText &&
          /^\d{1,3}[.)]?$/.test(normalizeCell(previous[numberIndex]))) {
        previous[questionCol] = [previous[questionCol], continuationText].filter(Boolean).join(' ');
        if (hazardIndex >= 0 && !previous[hazardIndex]) previous[hazardIndex] = row[hazardIndex] || '';
      } else {
        dataRows.push(row);
      }
    }

    for (const row of dataRows) {
      const question = normalizeCell(row[questionCol]);
      if (question.length < 8 || question.length > 1500 || isHeaderNoise(question)) continue;
      if (/^(jumlah|total|catatan|keterangan|disetujui|diperiksa|dibuat oleh|mengetahui)\b/i.test(question)) continue;
      const number = numberIndex >= 0 ? normalizeCell(row[numberIndex]) : '';
      const hazardCode = hazardIndex >= 0 ? normalizeCell(row[hazardIndex]) : '';
      const rowHasData = row.filter(Boolean).length;
      const hasSequence = /^\d{1,3}[.)]?$/.test(number) || /^\d{1,3}[.)]?$/.test(question);
      if (!hasSequence && rowHasData < 2 && questionIndex < 0) continue;
      const cleaned = cleanCandidate(question.replace(/^\d{1,3}[.)]\s*/, ''));
      if (!cleaned || isNoiseLine(cleaned)) continue;
      output.push({
        question: cleaned,
        standardRef: inferStandardRef(cleaned),
        criticality: /^(extreme|e|critical)$/i.test(hazardCode) ? 'CRITICAL'
          : /^(high|h|aa|major)$/i.test(hazardCode) ? 'MAJOR'
            : /^(moderate|medium|m|a|b|minor)$/i.test(hazardCode) ? 'MINOR'
              : inferCriticality(cleaned),
        section: 'GENERAL',
        hazardCode: /^[a-z]{1,3}$/i.test(hazardCode) ? hazardCode : undefined,
      });
    }
  }
  const seen = new Set<string>();
  return output.filter((item) => {
    const key = item.question.toLocaleLowerCase('id-ID').replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 200);
};


/**
 * Text-line fallback for PDFs whose table coordinates are fragmented by
 * embedded fonts/export settings. It only reads numbered rows after the
 * "Hal untuk diperiksa" heading and stops before totals/signature sections.
 */
const extractNumberedChecklistFromText = (text: string): ExtractedChecklistItem[] => {
  const lines = normalizeText(text).split('\n').map(line => line.trim()).filter(Boolean);
  const headerIndex = lines.findIndex(line => /hal.?hal\s+untuk\s+diperiksa|hal\s+yang\s+diperiksa|item\s+yang\s+diperiksa/i.test(line));
  if (headerIndex < 0) return [];
  const items: ExtractedChecklistItem[] = [];
  const seen = new Set<number>();
  for (const line of lines.slice(headerIndex + 1)) {
    if (/^(total\s+nilai|maksimal\s+poin|prosentase|persentase|diinspeksi|diinspeksi\s+ulang|note\s*:)/i.test(line)) break;
    // Some PDF exporters append the row number to the preceding visual cell
    // ("Tanda bahay10 Tanda Bahaya ..."). Recover that known boundary while
    // retaining only the text after the actual row number.
    const match = line.match(/^(?:.*?\b)?(\d{1,2})\s+(.+?)\s+(?:0\s+1\s+2)\s*$/i)
      || line.match(/^(\d{1,2})\s+(.+?)\s+(?:0\s+1\s+2)\s*$/i);
    if (!match) continue;
    const number = Number(match[1]);
    const question = cleanCandidate(match[2].replace(/\s+/g, ' '));
    if (number < 1 || number > 200 || seen.has(number) || question.length < 8 || question.length > 300) continue;
    if (/^(kode bahaya|tipe bahaya|tindakan diperlukan|batas waktu)$/i.test(question)) continue;
    seen.add(number);
    items.push({
      question,
      standardRef: inferStandardRef(question),
      criticality: inferCriticality(question),
      section: 'GENERAL',
    });
  }
  return items.sort((a, b) => {
    const getNumber = (item: ExtractedChecklistItem) => {
      const found = lines.find(line => line.includes(item.question));
      const match = found?.match(/(?:^|\D)(\d{1,2})\s+/);
      return match ? Number(match[1]) : 0;
    };
    return getNumber(a) - getNumber(b);
  });
};

const extractPdfTables = async (file: Blob): Promise<SourceTable[]> => {
  const [pdfjsLib, pdfWorker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker.default;
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const tables: SourceTable[] = [];
  let previousAnchors: number[] = [];
  try {
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const positioned = content.items.filter((item): item is typeof item & {str:string; transform:number[]} =>
        'str' in item && typeof item.str === 'string' && Boolean(item.str.trim()) &&
        'transform' in item && Array.isArray(item.transform)
      ).map(item => ({
        text: item.str.trim(),
        x: Number(item.transform[4]) || 0,
        y: Number(item.transform[5]) || 0,
      }));
      const visualRows: Array<{y:number; cells:Array<{text:string;x:number}>}> = [];
      for (const item of positioned) {
        let row = visualRows.find(candidate => Math.abs(candidate.y - item.y) <= 3);
        if (!row) { row = { y:item.y, cells:[] }; visualRows.push(row); }
        row.cells.push({text:item.text,x:item.x});
      }

      // Determine table columns from the header's horizontal anchors. This works
      // for portrait and landscape pages and avoids treating each PDF text run
      // as a separate spreadsheet-like cell.
      const headerTerms = [
        /^(no\.?|nomor)$/i,
        /(hal.?hal yang diperiksa|hal yang diperiksa|item yang diperiksa|uraian pemeriksaan)/i,
        /(kondisi|hasil|aktual)/i,
        /^(tingkat|kode)/i,
        /(keterangan|catatan|remarks?)/i,
      ];
      const anchors: number[] = [];
      const questionHeader = positioned.find(item =>
        /(hal.?hal yang diperiksa|hal yang diperiksa|item yang diperiksa|uraian pemeriksaan)/i.test(item.text.trim())
      );
      for (let column = 0; column < headerTerms.length; column++) {
        const candidates = positioned.filter(item =>
          headerTerms[column].test(item.text.trim()) &&
          (!questionHeader || Math.abs(item.y - questionHeader.y) <= 36)
        );
        const match = candidates.sort((a,b) =>
          Math.abs(a.y - (questionHeader?.y || a.y)) - Math.abs(b.y - (questionHeader?.y || b.y))
        )[0];
        if (match) anchors.push(match.x);
      }
      const detectedAnchors = [...new Set(anchors)].sort((a,b)=>a-b);
      if (detectedAnchors.length >= 2) previousAnchors = detectedAnchors;
      const sortedAnchors = detectedAnchors.length >= 2 ? detectedAnchors : previousAnchors;
      const hasUsefulColumns = sortedAnchors.length >= 2;
      const ordered = visualRows.sort((a,b)=>b.y-a.y).map(row => {
        const sorted = row.cells.sort((a,b)=>a.x-b.x);
        if (!hasUsefulColumns) return sorted.map(cell=>cell.text);
        const cells = Array.from({length:sortedAnchors.length},()=> '');
        for (const cell of sorted) {
          let column = 0;
          for (let index=0; index<sortedAnchors.length; index++) {
            if (cell.x >= sortedAnchors[index] - 4) column = index;
          }
          cells[column] = (cells[column] ? cells[column] + ' ' : '') + cell.text;
        }
        return cells;
      });
      const hasHeader = ordered.some(isChecklistHeader);
      const hasNumberedContinuation = ordered.some(row => row.some(cell => /^\s*\d{1,3}[.)]?\s*$/.test(cell)));
      if (hasHeader) {
        tables.push({name:'PDF page ' + pageNo,rows:ordered});
      } else if (hasUsefulColumns && hasNumberedContinuation && tables.length) {
        // A checklist often continues on the next page without repeating its header.
        tables[tables.length - 1].rows.push(...ordered);
      }
    }
  } finally {
    await pdf.destroy();
  }
  return tables;
};

/**
 * Extract numbered inspection rows directly from PDF text coordinates.
 * The source form uses a narrow number column, a wrapped question column,
 * and a short risk-code column. Rows are reconstructed until the next number,
 * so wrapped questions and page breaks do not become separate checklist items.
 */
const extractPdfNumberedChecklistItems = async (file: Blob): Promise<ExtractedChecklistItem[]> => {
  const [pdfjsLib, pdfWorker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker.default;
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const collected: Array<{ number: number; question: string; hazardCode?: string }> = [];

  try {
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const pageWidth = Math.abs(page.view[2] - page.view[0]) || 600;
      const positioned = content.items
        .filter((item): item is typeof item & { str: string; transform: number[] } =>
          'str' in item && typeof item.str === 'string' && Boolean(item.str.trim()) &&
          'transform' in item && Array.isArray(item.transform)
        )
        .map((item) => ({
          text: item.str.trim(),
          x: Number(item.transform[4]) || 0,
          y: Number(item.transform[5]) || 0,
        }));

      const visualRows: Array<{ y: number; items: Array<{ text: string; x: number }> }> = [];
      for (const item of positioned) {
        let row = visualRows.find((candidate) => Math.abs(candidate.y - item.y) <= 3.5);
        if (!row) {
          row = { y: item.y, items: [] };
          visualRows.push(row);
        }
        row.items.push({ text: item.text, x: item.x });
      }
      visualRows.sort((a, b) => b.y - a.y);
      const numberedRows: Array<{ rowIndex: number; number: number; numberX: number; y: number; inlineText: string }> = [];

      visualRows.forEach((row, rowIndex) => {
        const sorted = row.items.slice().sort((a, b) => a.x - b.x);
        for (const item of sorted) {
          // Normal row numbers belong to the narrow first column. Some PDF
          // exporters merge a row number into the final word of the question
          // cell (for example "Tanda Bahaya10"), so accept that suffix form
          // across the question column as well. Score cells contain standalone
          // 0/1/2 values and therefore cannot satisfy the suffix pattern.
          const leadingMatch = item.x <= pageWidth * 0.24
            ? item.text.match(/^\s*(\d{1,2})(?:[.)]\s*|\s+|$)(.*)$/)
            : null;
          const trailingMatch = !leadingMatch && item.x <= pageWidth * 0.68
            ? item.text.match(/^(.+?[A-Za-zÀ-ÿ)])\s*(\d{1,2})$/)
            : null;
          const match = leadingMatch
            ? { numberText: leadingMatch[1], inlineText: leadingMatch[2] || '' }
            : trailingMatch
              ? { numberText: trailingMatch[2], inlineText: trailingMatch[1].trim() }
              : null;
          if (!match) continue;
          const number = Number(match.numberText);
          if (number < 1 || number > 100) continue;
          // A number in the narrow first column is a row marker; metadata and
          // dates elsewhere on the page are deliberately ignored.
          numberedRows.push({
            rowIndex,
            number,
            numberX: item.x,
            y: row.y,
            inlineText: match.inlineText.trim(),
          });
          break;
        }
      });

      const uniqueRows = numberedRows.filter((entry, index, all) =>
        all.findIndex((candidate) => candidate.rowIndex === entry.rowIndex) === index
      );
      for (let index = 0; index < uniqueRows.length; index += 1) {
        const start = uniqueRows[index];
        const previousGap = index > 0 ? Math.abs(start.y - uniqueRows[index - 1].y) : undefined;
        const nextGap = index + 1 < uniqueRows.length ? Math.abs(uniqueRows[index + 1].y - start.y) : undefined;
        const adjacentGaps = [previousGap, nextGap].filter((gap): gap is number => gap !== undefined && gap > 0);
        const rowTolerance = adjacentGaps.length ? Math.min(...adjacentGaps) / 2 + 1.5 : 20;
        const questionParts: string[] = [];
        const seenParts = new Set<string>();
        let hazardCode: string | undefined;

        if (start.inlineText) {
          questionParts.push(start.inlineText);
          seenParts.add(start.inlineText.toLocaleLowerCase('id-ID'));
        }

        // The number is often vertically centered in a wrapped question rather
        // than aligned with its first text line. Assign each line to its nearest
        // numbered marker, then keep only the question-column text.
        for (const row of visualRows) {
          const nearestMarker = uniqueRows.reduce((nearest, candidate) =>
            Math.abs(candidate.y - row.y) < Math.abs(nearest.y - row.y) ? candidate : nearest
          , uniqueRows[0]);
          if (nearestMarker.number !== start.number || Math.abs(start.y - row.y) > rowTolerance) continue;

          for (const item of row.items.slice().sort((a, b) => a.x - b.x)) {
            const value = normalizeCell(item.text);
            if (!value) continue;
            if (/^(?:\d{1,2}[.)]?)$/.test(value)) continue;
            if (/^(?:yes|no|ya|tidak|ok|not ok)$/i.test(value)) continue;
            if (/^[HML]$/i.test(value)) {
              if (item.x > pageWidth * 0.5) hazardCode = value.toUpperCase();
              continue;
            }
            const leadingNumber = value.match(/^\s*(\d{1,2})(?:[.)]\s*|\s+|$)(.*)$/);
            const cleaned = leadingNumber ? leadingNumber[2].trim() : value;
            if (!cleaned || /^(?:shift|hari\s*&?\s*tanggal|inspektor|head department|project manager|ktt|nama)\b/i.test(cleaned)) continue;
            if (item.x < start.numberX + 8 || item.x >= pageWidth * 0.68) continue;
            const partKey = cleaned.toLocaleLowerCase('id-ID');
            if (!seenParts.has(partKey)) {
              questionParts.push(cleaned);
              seenParts.add(partKey);
            }
          }
        }

        const question = questionParts.join(' ').replace(/\s+/g, ' ').trim();
        // Short checklist labels can be valid source questions (e.g. item 10
        // "Tanda Bahaya"). Do not discard them using a long sentence threshold.
        if (question.length < 3 || question.length > 1200) continue;
        collected.push({ number: start.number, question, hazardCode });
      }
    }
  } finally {
    await pdf.destroy();
  }

  const byNumber = new Map<number, { number: number; question: string; hazardCode?: string }>();
  for (const item of collected) {
    const existing = byNumber.get(item.number);
    if (!existing || item.question.length > existing.question.length) byNumber.set(item.number, item);
  }
  return [...byNumber.values()]
    .sort((a, b) => a.number - b.number)
    .map((item) => ({
      question: cleanCandidate(item.question),
      standardRef: inferStandardRef(item.question),
      criticality: item.hazardCode === 'H' ? 'MAJOR'
        : item.hazardCode === 'M' ? 'MINOR'
          : item.hazardCode === 'L' ? 'MINOR'
            : inferCriticality(item.question),
      section: 'GENERAL' as const,
      hazardCode: item.hazardCode,
    }))
    // Keep concise but valid source checklist labels such as "Tanda Bahaya".
    .filter((item) => item.question.length >= 3);
};

/**
 * Unified structure-first checklist extraction for DOCX, XLSX and text-based PDF.
 * Table coordinates and row order are independent of page orientation.
 */
export async function extractChecklistItemsFromDocument(
  file: Blob,
  fileName: string,
  fallbackText: string
): Promise<ExtractedChecklistItem[]> {
  const extension = fileName.split('.').pop()?.toLowerCase();
  const tables: SourceTable[] = [];

  if (extension === 'docx') {
    const result = await (await import('mammoth/mammoth.browser')).default.convertToHtml({
      arrayBuffer: await file.arrayBuffer(),
    });
    if (typeof DOMParser !== 'undefined') {
      const parsed = new DOMParser().parseFromString(result.value || '', 'text/html');
      parsed.querySelectorAll('table').forEach((table, index) => {
        const rows = Array.from(table.querySelectorAll('tr')).map(row =>
          Array.from(row.querySelectorAll('th,td')).map(cell => normalizeCell(cell.textContent))
        );
        if (rows.length) tables.push({name:'DOCX table ' + (index + 1),rows});
      });
    }
  } else if (extension === 'xlsx' || extension === 'xls') {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(await file.arrayBuffer(), {type:'array',cellText:true,cellDates:true});
    workbook.SheetNames.forEach(name => {
      const sheet = workbook.Sheets[name];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet,{
        header:1,raw:false,defval:'',blankrows:false,
      }).map(row => row.map(normalizeCell));
      if (rows.length) tables.push({name,rows});
    });
  } else if (extension === 'pdf') {
    try {
      const numberedPdfItems = await extractPdfNumberedChecklistItems(file);
      const numberedTextFallback = extractNumberedChecklistFromText(fallbackText);
      // Coordinate extraction may recover most rows but miss one whose number
      // is merged into a neighboring PDF text run. Prefer the bounded text
      // reconstruction when it recovers more numbered checklist rows.
      if (numberedTextFallback.length > numberedPdfItems.length) return numberedTextFallback;
      if (numberedPdfItems.length) return numberedPdfItems;
      tables.push(...await extractPdfTables(file));
    } catch (error) {
      console.warn('[document-parser] PDF structured extraction failed; using text fallback.',error);
    }
  }

  const structured = buildItemsFromTables(tables);
  if (structured.length) return structured;
  if (extension === 'pdf') {
    // Coordinate extraction can fail on PDFs with fragmented text runs. Use
    // a conservative numbered-row fallback bounded by the checklist heading
    // and the totals/signature section; never promote unrelated page text.
    const numberedFallback = extractNumberedChecklistFromText(fallbackText);
    if (numberedFallback.length) return numberedFallback;
    // If a PDF explicitly contains the inspection-table heading but numbered
    // rows could not be reconstructed, do not publish unrelated headings or
    // signature labels as checklist questions.
    if (/hal\s+yang\s+diperiksa|hal-hal\s+yang\s+diperiksa|hal\s+untuk\s+diperiksa/i.test(fallbackText)) return [];
  }
  return extractChecklistItems(fallbackText);
}

/**
 * Extracts checklist candidates from actual document text.
 * This is deterministic parsing, not an AI judgment: all generated items
 * must be reviewed and edited by an authorized person before publication.
 */
export function extractChecklistItems(
  extractedText: string
): ExtractedChecklistItem[] {
  const lines = normalizeText(extractedText)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const candidates: string[] = [];
  for (const line of lines) {
    // Excel rows are joined with pipes. Split only where cells are clearly
    // separated; preserve the complete row if it reads as one checklist item.
    const possibleCells = line.includes(' | ')
      ? line.split(' | ').map((cell) => cell.trim()).filter(Boolean)
      : [line];

    for (const cell of possibleCells) {
      if (looksLikeChecklistItem(cell)) candidates.push(cleanCandidate(cell));
    }
  }

  const seen = new Set<string>();
  const unique = candidates
    .filter((item) => {
      const key = item.toLocaleLowerCase('id-ID');
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 100);

  return unique.map((question) => ({
    question,
    standardRef: inferStandardRef(question),
    criticality: inferCriticality(question),
  }));
}

/** Render original office documents for an in-app preview; source files remain unchanged. */
function escapePreviewHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character] || character));
}

/** Render office files as inert text/table markup; untrusted document HTML is never injected. */
export async function renderDocumentPreviewHtml(file: Blob, fileName: string): Promise<string> {
  const extension = fileName.split('.').pop()?.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (extension === 'docx') {
    const mammothModule = await import('mammoth/mammoth.browser');
    const result = await mammothModule.default.extractRawText({ arrayBuffer: buffer });
    if (!result.value.trim()) throw new Error('Isi DOCX tidak dapat ditampilkan.');
    return `<pre>${escapePreviewHtml(result.value)}</pre>`;
  }

  if (extension === 'xlsx') {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array', cellText: true });
    return workbook.SheetNames.map((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        raw: false,
        defval: '',
      }) as unknown[][];
      const visibleRows = rows.slice(0, 200);
      const table = visibleRows.map((row) =>
        `<tr>${row.slice(0, 20).map((cell) => `<td>${escapePreviewHtml(cell)}</td>`).join('')}</tr>`
      ).join('');
      const truncated = rows.length > 200 || rows.some((row) => row.length > 20);
      return `<section><h2>${escapePreviewHtml(sheetName)}</h2><table><tbody>${table}</tbody></table>${truncated ? '<p>Pratinjau dibatasi hingga 200 baris dan 20 kolom per sheet.</p>' : ''}</section>`;
    }).join('<hr />');
  }

  throw new Error('Pratinjau langsung hanya mendukung DOCX dan XLSX. PDF dibuka menggunakan penampil PDF.');
}
