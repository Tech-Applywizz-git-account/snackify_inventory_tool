const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const CHOICE_LABELS = {
  veg: 'Veg',
  non_veg: 'Non-Veg',
  egg: 'Egg',
};

function choiceLabel(choice) {
  return CHOICE_LABELS[choice] || String(choice || '').toUpperCase();
}

function wrapEmailLayout({ badge, title, subtitle, bodyHtml, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6f9;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background-color:#0f172a;padding:22px 28px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#38bdf8;margin-bottom:6px;">${esc(badge)}</div>
              <div style="font-size:20px;font-weight:700;color:#ffffff;line-height:1.3;">${esc(title)}</div>
              ${subtitle ? `<div style="font-size:13px;color:#cbd5e1;margin-top:4px;">${esc(subtitle)}</div>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;font-size:14px;line-height:1.6;color:#334155;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;padding:16px 28px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#64748b;">
              ${footerNote}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildVendorInvitationEmail({ link }) {
  const safeLink = esc(link);
  const html = wrapEmailLayout({
    badge: 'Snackify · Vendor Portal',
    title: 'Welcome to Snackify Vendor Access',
    subtitle: 'Complete your account setup to view meal counts and manage services',
    bodyHtml: `
      <p style="margin:0 0 14px;">Hello,</p>
      <p style="margin:0 0 18px;">You have been invited as a vendor owner on the <strong>Snackify Vendor Portal</strong>. Click the button below to accept your invitation and create your password.</p>
      <table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0;">
        <tr>
          <td style="border-radius:8px;background-color:#2563eb;">
            <a href="${safeLink}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">Accept Invitation &amp; Set Password</a>
          </td>
        </tr>
      </table>
      <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin:18px 0 0;">
        <div style="font-size:12px;font-weight:600;color:#475569;margin-bottom:4px;">Button not working? Copy and paste this link into your browser:</div>
        <div style="font-size:12px;word-break:break-all;color:#2563eb;">${safeLink}</div>
      </div>`,
    footerNote:
      'This invitation link is <strong>single-use</strong> and expires in <strong>24 hours</strong>. If you were not expecting this invitation, you can safely ignore this email.',
  });

  return {
    subject: 'Your Snackify Vendor Portal Invitation',
    html,
  };
}

export function buildVendorMealCountEmail({ job, appUrl }) {
  const snapshot = job.snapshot;
  const revised = Number(snapshot.revision_no) > 1;
  const shiftLabel = snapshot.shift === 'day' ? 'Lunch' : 'Dinner';
  const subject = `${revised ? 'Revised meal count' : 'Meal count'} · ${snapshot.meal_date} · ${shiftLabel} · revision ${snapshot.revision_no}`;
  const link = new URL('/vendor/services', appUrl).toString();
  const safeLink = esc(link);

  const lines = snapshot.lines.map(
    (l) =>
      `${choiceLabel(l.choice)}: ${l.final_qty} meals (booked ${l.booked_qty} + extras ${l.extra_qty})`
  );
  const totalMeals = snapshot.lines.reduce((sum, l) => sum + Number(l.final_qty || 0), 0);

  const text = [
    subject,
    snapshot.vendor_name,
    ...lines,
    `Total meals: ${totalMeals}`,
    `Count revision ${snapshot.revision_no}`,
    job.audience === 'owner'
      ? `View your services: ${link}`
      : 'Internal copy of the published vendor preparation count.',
  ].join('\n');

  const tableRows = snapshot.lines
    .map(
      (l) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${esc(choiceLabel(l.choice))}</td>
          <td align="right" style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#475569;">${esc(l.booked_qty)}</td>
          <td align="right" style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#475569;">${esc(l.extra_qty)}</td>
          <td align="right" style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">${esc(l.final_qty)}</td>
        </tr>`
    )
    .join('');

  const actionHtml =
    job.audience === 'owner'
      ? `
        <table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0 8px;">
          <tr>
            <td style="border-radius:8px;background-color:#2563eb;">
              <a href="${safeLink}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">Review &amp; Confirm in Vendor Portal</a>
            </td>
          </tr>
        </table>
        <div style="font-size:12px;color:#64748b;">Or open: <a href="${safeLink}" style="color:#2563eb;word-break:break-all;">${safeLink}</a></div>`
      : '<p style="margin:16px 0 0;font-size:13px;color:#475569;">Internal copy of the published vendor preparation count.</p>';

  const html = wrapEmailLayout({
    badge: revised ? 'Snackify · Revised Meal Count' : 'Snackify · Published Meal Count',
    title: `${snapshot.vendor_name} — ${shiftLabel}`,
    subtitle: `Service Date: ${snapshot.meal_date} · Revision ${snapshot.revision_no}`,
    bodyHtml: `
      <p style="margin:0 0 16px;">${
        revised
          ? 'An updated meal preparation count has been published for your upcoming service:'
          : 'The meal preparation count for your upcoming service has been published:'
      }</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        <thead>
          <tr style="background-color:#f8fafc;">
            <th align="left" style="padding:10px 12px;font-size:12px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;">Category</th>
            <th align="right" style="padding:10px 12px;font-size:12px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;">Booked</th>
            <th align="right" style="padding:10px 12px;font-size:12px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;">Extras</th>
            <th align="right" style="padding:10px 12px;font-size:12px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows}
          <tr style="background-color:#f8fafc;">
            <td colspan="3" style="padding:11px 12px;font-weight:700;color:#0f172a;">Total Meals to Prepare</td>
            <td align="right" style="padding:11px 12px;font-weight:700;font-size:15px;color:#0f172a;">${esc(totalMeals)}</td>
          </tr>
        </tbody>
      </table>
      ${actionHtml}`,
    footerNote:
      job.audience === 'owner'
        ? 'Please review and respond before the configured confirmation deadline in the Snackify Vendor Portal.'
        : 'Automated internal copy from Snackify.',
  });

  return { subject, text, html };
}
