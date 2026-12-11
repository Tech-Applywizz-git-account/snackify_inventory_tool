import { fileURLToPath } from 'node:url';
import { openSync } from 'fontkit';
import PDFDocument from 'pdfkit';

const FONT = fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const FALLBACK_FONTS = [
  'NotoSansTelugu-Regular.ttf',
  'NotoSansDevanagari-Regular.ttf',
  'NotoSansCJKsc-Regular.otf',
].map((name) => fileURLToPath(new URL(`../assets/fonts/${name}`, import.meta.url)));
const fontFaces = new Map();
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

export function dailyPdfFontRuns(value) {
  const runs = [];
  for (const { segment } of graphemes.segment(String(value))) {
    const codepoints = Array.from(segment)
      .filter((char) => !/\s/u.test(char) && !['\u200c', '\u200d', '\ufe0f'].includes(char))
      .map((char) => char.codePointAt(0));
    const font = codepoints.length
      ? [FONT, ...FALLBACK_FONTS].find((path) => {
          if (!fontFaces.has(path)) fontFaces.set(path, openSync(path));
          return codepoints.every((point) => fontFaces.get(path).hasGlyphForCodePoint(point));
        })
      : runs.at(-1)?.font || FONT;
    if (!font)
      throw Object.assign(
        new Error(
          'An employee name contains characters not supported by the daily PDF fonts. No name was replaced or omitted.'
        ),
        { status: 422 }
      );
    if (runs.at(-1)?.font === font) runs.at(-1).text += segment;
    else runs.push({ font, text: segment });
  }
  return runs;
}

const PAGE = { width: 420, height: 595, margin: 28 };
const WIDTH = PAGE.width - PAGE.margin * 2;
const CHOICES = { veg: 'Veg', non_veg: 'Non-veg', egg: 'Egg' };
const GROUPS = [
  { key: 'booked', title: 'Total booked', hint: 'Food bookings only. Skip is excluded.' },
  {
    key: 'booked_served',
    title: 'Booked & served',
    hint: 'Food bookings with a successful QR check-in.',
  },
  {
    key: 'booked_not_served',
    title: 'Booked & not served',
    hint: 'Food bookings with no successful QR check-in recorded.',
  },
  {
    key: 'not_booked',
    title: 'Not booked',
    hint: 'No booking or Skip selection for the selected meal date.',
  },
  {
    key: 'skipped',
    title: 'Skipped',
    hint: 'Explicitly selected Skip. Excluded from booked and meal totals.',
  },
];

export function renderDailyMealReportPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      autoFirstPage: false,
      size: [PAGE.width, PAGE.height],
      margin: PAGE.margin,
      font: FONT,
      info: {
        Title: `Daily meal report - ${report.date} - ${report.shift}`,
        Author: 'ApplyWizz Meal Service',
      },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    try {
      let page = 0;
      const limit = PAGE.height - 53;
      const text = (value, x, y, size = 13, options = {}) => {
        const runs = dailyPdfFontRuns(value);
        // Preserve logical character order when Indic shaping reorders glyphs.
        const marked = runs.some((run) => run.font !== FONT);
        if (marked) doc.markContent('Span', { actual: String(value) });
        runs.forEach((run, index) => {
          doc.fillColor('#18332e').font(run.font).fontSize(size);
          const settings = { width: WIDTH, ...options, continued: index < runs.length - 1 };
          if (index === 0) doc.text(run.text, x, y, settings);
          else doc.text(run.text, settings);
        });
        if (marked) doc.endMarkedContent();
      };
      // Measuring runs separately is conservative: mixed scripts can share a line,
      // but their full measured height is reserved so following rows never overlap.
      const measureText = (value, size, width, lineGap = 0) =>
        dailyPdfFontRuns(value).reduce(
          (height, run) =>
            height + doc.font(run.font).fontSize(size).heightOfString(run.text, { width, lineGap }),
          0
        );
      const dateLabel = new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'long',
        timeZone: 'Asia/Kolkata',
      }).format(new Date(`${report.date}T00:00:00+05:30`));
      const shiftLabel = report.shift === 'night' ? 'Night shift' : 'Day shift';
      const generated = new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
      }).format(new Date(report.generated_at));
      const addPage = () => {
        page += 1;
        if (page > 400)
          throw Object.assign(
            new Error('Daily report is too large for one PDF. No names were truncated.'),
            { status: 422 }
          );
        doc.addPage();
        text('APPLYWIZZ MEAL SERVICE', PAGE.margin, 22, 9);
        text(`${dateLabel} | ${shiftLabel}`, PAGE.margin, 39, 10);
        doc
          .moveTo(PAGE.margin, 558)
          .lineTo(PAGE.width - PAGE.margin, 558)
          .strokeColor('#dbe6df')
          .stroke();
        doc.page.margins.bottom = 0;
        text(`${report.date} | ${shiftLabel}`, PAGE.margin, 566, 9, {
          width: WIDTH - 65,
          lineBreak: false,
        });
        text(`Page ${page}`, PAGE.width - PAGE.margin - 60, 566, 9, {
          width: 60,
          align: 'right',
          lineBreak: false,
        });
        doc.page.margins.bottom = PAGE.margin;
      };
      const paragraph = (value, y, size = 10) => {
        const height = measureText(value, size, WIDTH, 2);
        text(value, PAGE.margin, y, size, { lineGap: 2 });
        return y + height + 9;
      };
      addPage();
      text('Daily meal attendance', PAGE.margin, 68, 23);
      text(
        `${report.counts.total_active} eligible ${report.counts.total_active === 1 ? 'employee' : 'employees'} | Generated ${generated} IST`,
        PAGE.margin,
        103,
        9
      );
      let y = paragraph(
        report.service_closed
          ? 'Service closed. Not served means no successful QR check-in was recorded.'
          : 'Service ongoing. Not served yet can change as people collect meals.',
        126,
        10
      );
      if (!report.has_checkins)
        y = paragraph(
          'No successful employee check-ins recorded. All food bookings are still included.',
          y,
          10
        );
      for (const group of GROUPS) {
        doc.rect(PAGE.margin, y, WIDTH, 27).fill('#eef6f1');
        text(
          group.key === 'booked_not_served' && !report.service_closed
            ? 'Booked & not served yet'
            : group.title,
          PAGE.margin + 10,
          y + 5,
          12,
          { width: WIDTH - 70 }
        );
        text(report.counts[group.key], PAGE.width - PAGE.margin - 54, y + 4, 14, {
          width: 42,
          align: 'right',
        });
        y += 29;
      }
      y += 9;
      text('Meal-type totals (Skip excluded)', PAGE.margin, y, 13);
      y += 23;
      // The summary compares each food choice across all three booking groups.
      const widths = [118, 80, 80, 86];
      const drawSummaryRow = (values, rowY, header = false) => {
        let x = PAGE.margin;
        if (header) doc.rect(x, rowY, WIDTH, 25).fill('#dceee3');
        values.forEach((value, index) => {
          text(value, x + 5, rowY + 5, header ? 9 : 12, {
            width: widths[index] - 10,
            align: index ? 'right' : 'left',
          });
          x += widths[index];
        });
      };
      drawSummaryRow(['Meal', 'Booked', 'Served', 'Not served'], y, true);
      y += 26;
      for (const [choice, label] of Object.entries(CHOICES)) {
        drawSummaryRow(
          [
            label,
            report.meal_totals.booked[choice],
            report.meal_totals.booked_served[choice],
            report.meal_totals.booked_not_served[choice],
          ],
          y
        );
        y += 25;
      }
      y += 9;
      y = paragraph(
        'Booked counts include only Veg, Non-veg and Egg. Skip selections are excluded from all booked counts and shown separately under Skipped.',
        y,
        9
      );
      paragraph(
        'Employee report only; guests excluded. Current active roster and current shift assignments are used, including for past dates.',
        y,
        9
      );

      for (const group of GROUPS) {
        const people = report.lists[group.key];
        const meals = report.meal_totals[group.key];
        const nameWidth = meals ? 244 : 322;
        const title =
          group.key === 'booked_not_served' && !report.service_closed
            ? 'Booked & not served yet'
            : group.title;
        const sectionHeader = (continued = false) => {
          addPage();
          text(title, PAGE.margin, 67, 20);
          text(
            `${people.length} ${people.length === 1 ? 'person' : 'people'}${continued ? ' | Continued' : ''}`,
            PAGE.margin,
            98,
            11
          );
          const top = paragraph(group.hint, 119, 10);
          doc.rect(PAGE.margin, top, WIDTH, 27).fill('#dceee3');
          text('#', PAGE.margin + 6, top + 6, 10, { width: 22 });
          text('Name / employee code', PAGE.margin + 30, top + 6, 10, { width: nameWidth });
          if (meals) text('Meal choice', PAGE.margin + 280, top + 6, 10, { width: 78 });
          return top + 27;
        };
        y = sectionHeader();
        if (!people.length) y = paragraph('No people in this group.', y + 16, 13);
        people.forEach((person, index) => {
          const name = String(person.name || 'Unknown');
          const code = person.employee_code ? `ID: ${person.employee_code}` : '';
          const nameHeight = measureText(name, 13, nameWidth - 8, 2);
          const codeHeight = code ? measureText(code, 10, nameWidth - 8) + 4 : 0;
          const height = Math.max(39, nameHeight + codeHeight + 16);
          if (height > limit - 200)
            throw Object.assign(
              new Error(
                'An employee name is too long to fit in the daily PDF. No names were truncated.'
              ),
              { status: 422 }
            );
          if (y + height > limit) y = sectionHeader(true);
          if (index % 2 === 0) doc.rect(PAGE.margin, y, WIDTH, height).fill('#f2f7f4');
          text(index + 1, PAGE.margin + 6, y + 8, 10, { width: 22 });
          text(name, PAGE.margin + 30, y + 8, 13, { width: nameWidth - 8, lineGap: 2 });
          if (code) text(code, PAGE.margin + 30, y + 12 + nameHeight, 10, { width: nameWidth - 8 });
          if (meals) text(CHOICES[person.choice], PAGE.margin + 280, y + 8, 12, { width: 78 });
          y += height;
        });
        if (y + 60 > limit) y = sectionHeader(true);
        y += 14;
        text(`Total: ${people.length}`, PAGE.margin, y, 13);
        if (meals)
          text(
            `Veg: ${meals.veg}  |  Non-veg: ${meals.non_veg}  |  Egg: ${meals.egg}`,
            PAGE.margin,
            y + 24,
            12
          );
      }
      doc.end();
    } catch (error) {
      doc.destroy(error);
    }
  });
}
