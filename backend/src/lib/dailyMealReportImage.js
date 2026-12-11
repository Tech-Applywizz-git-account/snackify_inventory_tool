import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const FONT = fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const WIDTH = 1800;
const MARGIN = 40;
const COLUMN_WIDTH = (WIDTH - MARGIN * 2) / 5;
const CHOICES = { veg: 'Veg', non_veg: 'Non-veg', egg: 'Egg' };

function escapeXml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]
  );
}

// A conservative character bound keeps even wide glyphs inside a column.
function wrap(value, maxChars = 30) {
  const words = String(value || '')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Strip control characters before emitting XML text.
    .replace(/[\u0000-\u001f]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const chars = Array.from(word);
    const pieces = [];
    for (let offset = 0; offset < chars.length; offset += maxChars)
      pieces.push(chars.slice(offset, offset + maxChars).join(''));
    for (const piece of pieces) {
      if (Array.from(`${line} ${piece}`.trim()).length > maxChars) {
        if (line) lines.push(line);
        line = piece;
      } else line = `${line} ${piece}`.trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function dailyMealReportSvg(report) {
  const columns = [
    {
      key: 'booked',
      title: 'Total booked',
      subtitle: 'Food meals only · excludes Skip',
      color: '#e3f2e9',
    },
    {
      key: 'booked_served',
      title: 'Booked & served',
      subtitle: 'Successful QR check-in',
      color: '#d8f0e5',
    },
    {
      key: 'booked_not_served',
      title: report.service_closed ? 'Booked & not served' : 'Booked & not served yet',
      subtitle: 'No recorded QR check-in',
      color: '#fff0d5',
    },
    {
      key: 'not_booked',
      title: 'Not booked',
      subtitle: 'No booking or Skip selection',
      color: '#edf1f5',
    },
    { key: 'skipped', title: 'Skipped', subtitle: 'Explicitly selected Skip', color: '#eee8f8' },
  ];
  const parts = [];
  const rect = (x, y, width, height, fill, stroke = 'none') =>
    parts.push(
      `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" stroke="${stroke}"/>`
    );
  const text = (value, x, y, size = 16, color = '#18332e', weight = 400) =>
    parts.push(
      `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}">${escapeXml(value)}</text>`
    );
  const lines = (values, x, y, size = 16, color) =>
    values.forEach((line, index) => {
      text(line, x, y + index * (size + 7), size, color);
    });

  text('APPLYWIZZ · MEAL SERVICE', MARGIN, 48, 16, '#39715e', 700);
  text('Daily meal attendance', MARGIN, 91, 32, '#12392f', 700);
  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(`${report.date}T00:00:00+05:30`));
  text(
    `${dateLabel}  ·  ${report.shift === 'night' ? 'Night' : 'Day'} shift  ·  Eligible employees: ${report.counts.total_active}`,
    MARGIN,
    127,
    19
  );
  const generated = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(report.generated_at));
  text(
    `Generated ${generated} IST · ${report.service_closed ? 'Service closed' : 'Service ongoing; not served means not served yet'}`,
    MARGIN,
    156,
    15,
    '#52635d'
  );
  text(
    `Booked: ${report.counts.booked}     Served: ${report.counts.booked_served}     Not served: ${report.counts.booked_not_served}     Not booked: ${report.counts.not_booked}     Skipped: ${report.counts.skipped}`,
    MARGIN,
    193,
    19,
    '#12392f',
    700
  );
  text(
    'Booked includes only Veg, Non-veg and Egg. Skip is excluded from every booked count and meal total.',
    MARGIN,
    225,
    16,
    '#52635d'
  );

  const headerY = 253;
  columns.forEach((column, index) => {
    const x = MARGIN + index * COLUMN_WIDTH;
    rect(x, headerY, COLUMN_WIDTH, 100, column.color, '#d3dfd9');
    text(column.title, x + 15, headerY + 28, 18, '#163c31', 700);
    text(String(report.counts[column.key]), x + 15, headerY + 60, 24, '#163c31', 700);
    text(column.subtitle, x + 15, headerY + 84, 13, '#52635d');
  });

  const rowCount = Math.max(1, ...columns.map((column) => report.lists[column.key].length));
  if (rowCount > 2000)
    throw Object.assign(new Error('Report is too large for a single PNG image.'), { status: 422 });
  let y = headerY + 100;
  for (let row = 0; row < rowCount; row += 1) {
    const cells = columns.map((column) => {
      const person = report.lists[column.key][row];
      if (!person) return row === 0 ? ['No people'] : [];
      return [
        ...wrap(person.name, 18),
        ...(person.employee_code ? wrap(`ID: ${person.employee_code}`, 23) : []),
        ...(person.choice ? [CHOICES[person.choice]] : []),
      ];
    });
    const height = Math.max(68, ...cells.map((cell) => cell.length * 23 + 22));
    if (y + height > 15000)
      throw Object.assign(
        new Error('Report is too large for a single PNG image; no names have been truncated.'),
        { status: 422 }
      );
    cells.forEach((cell, index) => {
      const x = MARGIN + index * COLUMN_WIDTH;
      rect(x, y, COLUMN_WIDTH, height, row % 2 ? '#f3f7f4' : '#ffffff', '#dfe7e2');
      lines(cell, x + 15, y + 28);
    });
    y += height;
  }
  columns.forEach((column, index) => {
    const x = MARGIN + index * COLUMN_WIDTH;
    rect(x, y, COLUMN_WIDTH, 118, column.color, '#d3dfd9');
    const meals = report.meal_totals[column.key];
    if (meals) {
      lines(
        [
          `Veg: ${meals.veg}`,
          `Non-veg: ${meals.non_veg}`,
          `Egg: ${meals.egg}`,
          `Total: ${report.counts[column.key]}`,
        ],
        x + 15,
        y + 25,
        15
      );
    } else text(`Total: ${report.counts[column.key]}`, x + 15, y + 30, 17, '#163c31', 700);
  });
  y += 150;
  const notes = [
    ...report.notes,
    ...(report.has_checkins
      ? []
      : [
          'No successful employee check-ins recorded for this date and shift. Bookings are still included.',
        ]),
    'Served means a successful QR check-in is recorded. Missing check-ins do not independently prove a meal was not collected.',
  ];
  for (const note of notes) {
    const noteLines = wrap(note, 116);
    lines(noteLines, MARGIN, y, 14, '#52635d');
    y += noteLines.length * 21 + 9;
  }
  const height = y + 28;
  if (height > 16000 || WIDTH * height > 32000000)
    throw Object.assign(new Error('Report is too large for a single PNG image.'), { status: 422 });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}"><rect width="100%" height="100%" fill="#ffffff"/><g font-family="Noto Sans">${parts.join('')}</g></svg>`;
}

export function renderDailyMealReportImage(report) {
  const svg = dailyMealReportSvg(report);
  return new Resvg(svg, {
    font: { fontFiles: [FONT], loadSystemFonts: false, defaultFontFamily: 'Noto Sans' },
  })
    .render()
    .asPng();
}
