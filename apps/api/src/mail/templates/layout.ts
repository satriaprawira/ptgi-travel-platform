import { CONTACT, ORG } from './copy.js';

/** What a template produces. */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

// The site's colors and fonts. Email clients need them inline, on every element.
const C = {
  bg: '#FAFAF6',
  paper: '#FFFFFF',
  ink: '#14213D',
  soft: '#5A6B85',
  faint: '#93A1B8',
  accent: '#C9462C',
  accentSoft: '#F5E1DC',
  indigo: '#2B4570',
  indigoSoft: '#EAF0F8',
  line: '#E1E5EC',
  dark: '#232427',
  yellow: '#F5C84C',
  muted: '#C9C9C4',
  green: '#25D366',
  greenInk: '#0B2E17',
};
const FONT = "'IBM Plex Sans','Helvetica Neue',Helvetica,Arial,sans-serif";
const DISPLAY = "'Space Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "'IBM Plex Mono',Menlo,Consolas,monospace";

export const esc = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const escBr = (value: string) => esc(value).replace(/\r?\n/g, '<br>');

/** A subject is a header: customer-typed places must not be able to add a line to it. */
export const oneLine = (value: string): string => value.replace(/\s*[\r\n]+\s*/g, ' ').trim();

export type RichItem = string | { ref: string } | { br: true };

function rich(items: RichItem[]): { html: string; text: string } {
  let html = '';
  let text = '';
  for (const item of items) {
    if (typeof item === 'string') {
      html += escBr(item);
      text += item;
    } else if ('ref' in item) {
      html += `<span style="font-family:${MONO};font-weight:700;background:${C.accentSoft};color:${C.ink};padding:1px 7px;border-radius:6px;white-space:nowrap;">${esc(item.ref)}</span>`;
      text += item.ref;
    } else {
      html += '<br>';
      text += '\n';
    }
  }
  return { html, text };
}

/** Builds one email as table-based HTML (what email clients render) and its plain-text twin. */
export class EmailBuilder {
  private readonly rows: string[] = [];
  private readonly lines: string[] = [];

  private section(inner: string, padding = '8px 32px', extra = ''): void {
    this.rows.push(`<tr><td class="px" style="padding:${padding};${extra}">${inner}</td></tr>`);
  }

  label(value: string): this {
    this.section(
      `<div style="font-family:${MONO};font-size:11px;line-height:16px;letter-spacing:.08em;text-transform:uppercase;color:${C.accent};font-weight:700;">${esc(value)}</div>`,
      '28px 32px 0',
    );
    this.lines.push(value.toUpperCase(), '');
    return this;
  }

  title(value: string): this {
    this.section(
      `<h1 class="h1" style="margin:0;font-family:${DISPLAY};font-size:26px;line-height:1.25;color:${C.ink};font-weight:700;">${esc(value)}</h1>`,
      '8px 32px 6px',
    );
    this.lines.push(value, '');
    return this;
  }

  p(items: RichItem[], { size = 15, color = C.ink, padding = '6px 32px' } = {}): this {
    const { html, text } = rich(items);
    this.section(`<p style="margin:0;font-family:${FONT};font-size:${size}px;line-height:1.6;color:${color};">${html}</p>`, padding);
    this.lines.push(text, '');
    return this;
  }

  details(rows: [string, string][]): this {
    const cells = rows
      .map(
        ([label, value], i) => `
      <tr><td style="padding:9px 0;${i < rows.length - 1 ? `border-bottom:1px solid ${C.line};` : ''}">
        <div style="font-family:${FONT};font-size:12px;line-height:16px;color:${C.soft};">${esc(label)}</div>
        <div style="font-family:${FONT};font-size:15px;line-height:1.45;color:${C.ink};margin-top:2px;">${escBr(value)}</div>
      </td></tr>`,
      )
      .join('');
    this.section(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${cells}</table>`, '8px 32px 4px');
    for (const [label, value] of rows) this.lines.push(`${label}: ${value.replace(/\r?\n/g, ' · ')}`);
    this.lines.push('');
    return this;
  }

  price({ label, amount, sub, note }: { label: string; amount?: string; sub: string; note?: string }): this {
    const amountHtml = amount
      ? `<div style="font-family:${DISPLAY};font-size:24px;line-height:1.2;font-weight:700;color:${C.ink};margin-top:2px;">${esc(amount)}</div>`
      : '';
    const noteHtml = note
      ? `<div style="font-family:${FONT};font-size:12.5px;line-height:1.5;color:${C.soft};margin-top:6px;">${esc(note)}</div>`
      : '';
    this.section(
      `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};border:1px solid ${C.line};border-radius:12px;border-collapse:separate;">
        <tr><td style="padding:14px 16px;">
          <div style="font-family:${FONT};font-size:12px;line-height:16px;color:${C.soft};">${esc(label)}</div>
          ${amountHtml}
          <div style="font-family:${FONT};font-size:14px;line-height:1.5;color:${C.ink};margin-top:2px;">${esc(sub)}</div>
          ${noteHtml}
        </td></tr>
      </table>`,
      '12px 32px 6px',
    );
    this.lines.push(`${label}: ${[amount, sub].filter(Boolean).join(' · ')}`);
    if (note) this.lines.push(note);
    this.lines.push('');
    return this;
  }

  box(title: string, body: string, tone: 'indigo' | 'accent' = 'indigo'): this {
    const bg = tone === 'accent' ? C.accentSoft : C.indigoSoft;
    const bar = tone === 'accent' ? C.accent : C.indigo;
    this.section(
      `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${bg};border-left:3px solid ${bar};border-radius:10px;border-collapse:separate;">
        <tr><td style="padding:12px 16px;">
          <div style="font-family:${FONT};font-size:13px;line-height:18px;font-weight:700;color:${C.ink};">${esc(title)}</div>
          <div style="font-family:${FONT};font-size:14.5px;line-height:1.6;color:${C.ink};margin-top:3px;">${escBr(body)}</div>
        </td></tr>
      </table>`,
      '12px 32px 6px',
    );
    this.lines.push(`${title}: ${body}`, '');
    return this;
  }

  button({ text, href, kind = 'primary', textLine }: { text: string; href: string; kind?: 'primary' | 'whatsapp'; textLine?: string }): this {
    const colors =
      kind === 'whatsapp'
        ? `background:${C.green};color:${C.greenInk};border:1px solid ${C.green};`
        : `background:${C.accent};color:#FFFFFF;border:1px solid ${C.accent};`;
    this.section(
      `<a href="${esc(href)}" target="_blank" style="display:inline-block;${colors}font-family:${FONT};font-size:14px;line-height:20px;font-weight:600;text-decoration:none;padding:10px 16px;border-radius:12px;">${esc(text)}</a>`,
      '8px 32px 6px',
    );
    this.lines.push(textLine ?? `${text}: ${href}`, '');
    return this;
  }

  /** Customers: one line and the WhatsApp button. Replying to the email reaches staff. */
  contact(): this {
    this.section('', '14px 32px 0', `border-top:1px solid ${C.line};`);
    this.p([CONTACT.question], { size: 14, color: C.soft, padding: '0 32px 2px' });
    return this.button({
      kind: 'whatsapp',
      text: CONTACT.whatsappButton,
      href: ORG.whatsappUrl,
      textLine: `WhatsApp: ${ORG.whatsapp} (${ORG.whatsappShortUrl})`,
    });
  }

  render({ subject, preheader, footer }: { subject: string; preheader: string; footer: string }): RenderedEmail {
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title>
<style>@media (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}.h1{font-size:22px!important}.outer{padding:12px 6px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};">
<tr><td class="outer" align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:${C.paper};border:1px solid ${C.line};border-radius:14px;border-collapse:separate;">
    <tr><td class="px" style="background:${C.dark};padding:18px 32px;border-radius:13px 13px 0 0;">
      <div style="font-family:${DISPLAY};font-size:17px;line-height:22px;font-weight:700;letter-spacing:.14em;color:${C.yellow};">GOAL INTERNATIONAL</div>
      <div style="font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};letter-spacing:.03em;">Airport transfers · Tokyo &amp; Osaka</div>
    </td></tr>
    ${this.rows.join('\n')}
    <tr><td style="padding:0 0 20px;font-size:0;line-height:0;">&nbsp;</td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
    <tr><td class="px" style="padding:14px 32px 0;font-family:${FONT};font-size:11.5px;line-height:1.6;color:${C.faint};text-align:center;">${esc(footer)}</td></tr>
  </table>
</td></tr></table>
</body></html>`;
    const text = [...this.lines, '--', footer].join('\n').replace(/\n{3,}/g, '\n\n');
    return { subject, html, text };
  }
}
