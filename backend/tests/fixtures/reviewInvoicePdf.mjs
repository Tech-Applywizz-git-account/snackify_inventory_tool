import PDFDocument from 'pdfkit';

// Fictional, memory-only review fixture. Never an accounting document.
export function createReviewInvoicePdf({ number, date, totalPaise }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, compress: false });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.fontSize(20).text('FICTIONAL LOCAL REVIEW');
    doc.moveDown().fontSize(12).text('NOT A REAL INVOICE - no payment is requested.');
    doc.moveDown().text(`Invoice: ${number}`).text(`Service date: ${date}`);
    doc.moveDown().text(`Published billed total: INR ${(totalPaise / 100).toFixed(2)}`);
    doc.text('Fixture: 3 booked meals plus 2 extras.');
    doc.moveDown().text('Office and vendor scans are reconciliation records. Billing uses the published count snapshot.');
    doc.end();
  });
}
