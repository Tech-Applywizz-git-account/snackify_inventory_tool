import { useState } from 'react';
import { api } from '../lib/api.js';

const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2';
const button = 'rounded-lg border border-slate-300 px-3 py-2 font-medium disabled:opacity-50';

const targetPosterBytes = 500 * 1024;

function readPoster(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the poster file.'));
    reader.readAsDataURL(blob);
  });
}

async function optimizePoster(file) {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    try { await image.decode(); } catch { throw new Error('Could not open that image. Choose a valid PNG or JPG.'); }
    let scale = Math.min(1, 1200 / image.naturalWidth, 1600 / image.naturalHeight);
    if (scale === 1 && file.size <= targetPosterBytes) {
      return {
        contentType: file.type,
        contentBytes: (await readPoster(file)).split(',')[1],
        displayWidth: Math.min(600, image.naturalWidth),
      };
    }

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Your browser could not resize the poster.');
    for (const quality of [0.9, 0.84, 0.78, 0.74]) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob?.size && blob.size <= targetPosterBytes) {
        return {
          contentType: 'image/jpeg',
          contentBytes: (await readPoster(blob)).split(',')[1],
          displayWidth: Math.min(600, canvas.width),
        };
      }
      scale *= 0.8;
    }
    throw new Error('Could not reduce the poster to email size. Try a smaller image.');
  } finally {
    URL.revokeObjectURL(source);
  }
}

function pastedListText(html) {
  if (!html || !/<(?:ol|ul)\b/i.test(html)) return '';
  const template = document.createElement('template');
  template.innerHTML = html;

  function read(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return '';
    const tag = node.nodeName;
    if (['STYLE', 'SCRIPT', 'NOSCRIPT'].includes(tag)) return '';
    if (tag === 'BR') return '\n';
    if (tag === 'OL' || tag === 'UL') {
      let number = Number.parseInt(node.getAttribute('start'), 10) || 1;
      const lines = [];
      for (const child of node.children) {
        if (child.nodeName !== 'LI') continue;
        const value = Number.parseInt(child.getAttribute('value'), 10);
        if (Number.isFinite(value)) number = value;
        const prefix = tag === 'OL' ? `${number++}. ` : '- ';
        lines.push(prefix + read(child).trim().replace(/\s*\n\s*/g, ' '));
      }
      return `\n${lines.join('\n')}\n`;
    }
    const content = Array.from(node.childNodes, read).join('');
    if (tag === 'STRONG' || tag === 'B') return content.trim() ? `**${content}**` : content;
    if (tag === 'EM' || tag === 'I') return content.trim() ? `*${content}*` : content;
    return ['P', 'DIV', 'SECTION'].includes(tag) ? `${content}\n\n` : content;
  }

  return read(template.content).trim();
}

export default function EmailAnnouncements() {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [poster, setPoster] = useState(null);
  const [audience, setAudience] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const posterSource = poster ? `data:${poster.contentType};base64,${poster.contentBytes}` : '';
  const message = { subject, body, ...(poster && { poster }) };
  const ready = Boolean(subject.trim() && body.trim());

  function change(setter, value) {
    setter(value);
    setAudience(null);
    setStatus('');
    setError('');
  }

  async function run(action) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await action();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function pasteMessage(event) {
    const text = pastedListText(event.clipboardData.getData('text/html'));
    if (!text) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    const remaining = 12000 - (body.length - (selectionEnd - selectionStart));
    const inserted = text.slice(0, Math.max(0, remaining));
    change(setBody, body.slice(0, selectionStart) + inserted + body.slice(selectionEnd));
  }

  function uploadPoster(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    if (!['image/png', 'image/jpeg'].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) {
      setError('Choose a PNG or JPG poster up to 2 MB.');
      return;
    }
    run(async () => change(setPoster, await optimizePoster(file)));
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold">Email Announcements</h1>
        <p className="mt-1 text-sm text-slate-600">From noreply@applywizz.ai · To active Snackify employees</p>
      </div>
      <fieldset disabled={busy} className="space-y-4">
        <label className="block space-y-1">
          <span className="font-medium">Subject</span>
          <input className={field} maxLength={150} value={subject} onChange={(event) => change(setSubject, event.target.value)} />
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Message</span>
          <span className="block text-sm text-slate-600">Use **bold**, *italics*, or start lines with 1. or - for lists.</span>
          <textarea className={field} rows={12} maxLength={12000} value={body} onPaste={pasteMessage} onChange={(event) => change(setBody, event.target.value)} />
        </label>
        <div className="space-y-2">
          <label className="block space-y-1">
            <span className="font-medium">Upload poster</span>
            <span className="block text-sm text-slate-600">Optional. PNG or JPG, up to 2 MB. Snackify resizes large posters for email.</span>
            <input type="file" accept="image/png,image/jpeg" className={field} onChange={uploadPoster} />
          </label>
          {posterSource && (
            <div className="space-y-2">
              <img src={posterSource} alt="Poster preview" className="max-h-72 max-w-full rounded-lg object-contain" />
              <button type="button" className={button} onClick={() => change(setPoster, null)}>Remove poster</button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!ready} onClick={() => run(async () => {
            const result = await api.testEmailAnnouncement(message);
            setStatus(`Test accepted for ${result.email}. Check your inbox.`);
          })}>Send test to SaiKrishnaKodam@Applywizz.ai</button>
          <button type="button" className={button} disabled={!ready} onClick={() => run(async () => {
            setAudience(null);
            setAudience(await api.previewEmailAnnouncement({ subject, body }));
          })}>Review and send</button>
        </div>
        {audience && (
          <section className="space-y-3 rounded-lg border bg-slate-50 p-4">
            <h2 className="font-semibold">Review announcement</h2>
            <p>{audience.count} unique employee email addresses. Recipients’ addresses are hidden from one another.</p>
            {audience.missing > 0 && <p>{audience.missing} active account(s) without a valid email will be skipped.</p>}
            {audience.count > 450 && <p>This audience exceeds the 450-recipient limit for one send.</p>}
            <p className="font-medium">{subject.trim()}</p>
            {/* The server formatter escapes the draft before adding a fixed set of tags. */}
            <div className="break-words [&_p]:mb-3 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6"
              dangerouslySetInnerHTML={{ __html: audience.formattedBody }} />
            {posterSource && <img src={posterSource} alt="Poster in announcement" className="max-h-96 max-w-full rounded-lg object-contain" />}
            <button type="button" disabled={!audience.count || audience.count > 450}
              className="rounded-lg bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
              onClick={() => run(async () => {
                const { audienceVersion } = audience;
                setAudience(null);
                const result = await api.sendEmailAnnouncement({ ...message, audienceVersion });
                setStatus(`Announcement accepted for ${result.count} employee addresses.`);
              })}>Send to {audience.count} employees</button>
          </section>
        )}
      </fieldset>
      {busy && <p role="status">Working…</p>}
      {status && <p role="status" className="text-green-800">{status}</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
