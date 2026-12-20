const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function formatInline(value) {
  return value
    .replace(/[&<>"']/g, (character) => entities[character])
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

export function formatAnnouncement(body) {
  const blocks = [];
  let lines = [];
  let list = null;

  function flushParagraph() {
    if (lines.length) blocks.push(`<p>${lines.join('<br>')}</p>`);
    lines = [];
  }
  function flushList() {
    if (list) {
      const start = list.tag === 'ol' && list.start !== '1' ? ` start="${list.start}"` : '';
      const marker = list.tag === 'ol' ? 'decimal' : 'disc';
      blocks.push(`<${list.tag}${start} style="list-style-type:${marker};list-style-position:outside;padding-left:28px">${list.items.join('')}</${list.tag}>`);
      list = null;
    }
  }

  for (const raw of body.trim().split(/\r\n|\n|\r/)) {
    const line = raw.trim().replace(/\\$/, '');
    const ordered = /^(\d{1,4})[.)]\s+(.+)$/.exec(line);
    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    if (ordered || bullet) {
      flushParagraph();
      const tag = ordered ? 'ol' : 'ul';
      if (list?.tag !== tag) {
        flushList();
        list = { tag, start: ordered?.[1], items: [] };
      }
      list.items.push(`<li>${formatInline(ordered ? ordered[2] : bullet[1])}</li>`);
    } else {
      flushList();
      if (line) lines.push(formatInline(line));
      else flushParagraph();
    }
  }

  flushList();
  flushParagraph();
  return blocks.join('');
}
