import { toSVG } from 'bwip-js';
import QRCode from 'qrcode';

const escape = (value: string) => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]!);

const rotor = 'M346 96l82-85-65 86-17-1-17 8-98-40zm0 0 20 10 30 77zM346 96l-7-14 16-76zm0 0 22-7 69 50z';
const wordmark = 'M0 0h9v15h24V0h9v39h-9V24H9v15H0zM52 0h42v39h-9V26H61v13h-9zm9 9v8h24V9zM104 0h42v9h-16v30h-10V9h-16zM156 0h42v9h-33v6h33v24h-42v-9h33v-6h-33zM208 0h42v39h-42zm9 9v21h24V9zM260 0h42v9h-33v6h33v9h-33v15h-9zM312 0h42v9h-33v6h33v9h-33v15h-9z';

interface Badge {
  name: string;
  company?: string;
  visitorType?: string;
  host: string;
  branch: string;
  badgeNo: string;
  visitId: string;
  expires: Date;
  qrToken: string;
  facePhoto?: string;
}

export async function renderPrintBadge(badge: Badge) {
  const qr = (await QRCode.toString(badge.qrToken, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' })).trim();
  const barcode = toSVG({ bcid: 'code128', text: badge.badgeNo, height: 10, paddingwidth: 10 });
  const facePhoto = badge.facePhoto && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(badge.facePhoto)
    ? `<div class="portrait"><img src="${badge.facePhoto}" alt="Visitor face"></div>` : '<div class="portrait" aria-hidden="true"></div>';
  const expires = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
  }).format(badge.expires);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>Visitor pass</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#edf0ef;color:#101a2b;font:16px Arial,Helvetica,sans-serif}
  .sheet{position:relative;container-type:inline-size;width:min(98vw,850px);margin:3vh auto;background:white;border-radius:24px;padding:2%;box-shadow:0 4px 18px #10223426}
  .marks{position:absolute;inset:2%;pointer-events:none;color:#748089}
  .marks i{position:absolute;width:1.15cqw;height:1.15cqw;border-top:1px solid;border-left:1px solid}
  .marks i:nth-child(1){top:0;left:0;transform:translate(-75%,-75%)}
  .marks i:nth-child(2){top:0;right:0;transform:translate(75%,-75%) rotate(90deg)}
  .marks i:nth-child(3){bottom:0;right:0;transform:translate(75%,75%) rotate(180deg)}
  .marks i:nth-child(4){bottom:0;left:0;transform:translate(-75%,75%) rotate(270deg)}
  .frame{position:relative;border:1.8cqw solid #101c2d;border-radius:4.1cqw;background:#101c2d;padding:1.2cqw;outline:1px solid #101c2d;aspect-ratio:1.30}
  .frame:before{content:"";position:absolute;inset:0;border:.34cqw solid #258976;border-radius:2.7cqw;pointer-events:none}
  .pass{position:relative;border:.3cqw solid #258976;isolation:isolate;border-radius:2.15cqw;height:100%;overflow:hidden;background:white;display:grid;grid-template-rows:29% 47% 7% 13% 4%}
  .watermark{position:absolute;inset:26% 16% 0 30%;width:54%;height:74%;z-index:-1;opacity:.11;fill:#305468}
  .header{display:grid;grid-template-columns:37% 63%;align-items:stretch;background:white}
  .logo{align-self:center;width:86%;margin-left:5%;height:96%;fill:#16354b}
  .heading{display:flex;flex-direction:column;background:#101a2b;text-align:center}
  h1{margin:auto 0;color:white;font-size:7.3cqw;letter-spacing:.012em;white-space:nowrap}
  .category{color:#101a2b;font-weight:800;letter-spacing:.15em;font-size:6.1cqw;line-height:1.12;background:#09aa81}
  .details{display:grid;grid-template-columns:minmax(0,1fr) 23% 21%;gap:1.4cqw;align-items:center;margin:0 6%}
  .name,.company,.facts{overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
  .name{font-size:9cqw;font-weight:800;line-height:1.02;-webkit-line-clamp:2}
  .company{font-size:4.2cqw;color:#364656;line-height:1.15;margin:.6cqw 0 1.4cqw;-webkit-line-clamp:1}
  .facts{font-size:3.5cqw;line-height:1.16;-webkit-line-clamp:3}.qr svg,.barcode svg{display:block;width:100%;height:auto}
  .qr{align-self:center}.portrait{display:grid;place-items:center;min-width:0;aspect-ratio:1;border:1px solid #d6e0e5;border-radius:50%;overflow:hidden;background:#edf3f5}.portrait img{display:block;width:100%;height:100%;object-fit:cover}.expiry,.serial{display:flex;align-items:center;justify-content:space-between;margin:0 6%;font-size:2.9cqw;min-width:0}
  .expiry{background:#101a2b;color:white;gap:.75cqw;white-space:nowrap;padding-right:.8cqw;font-size:2.75cqw}
  .expiry strong{display:grid;place-items:center;background:#bf3c15;padding:0 1.2cqw;height:100%}.expiry small{margin-left:auto;color:#e3e7ec}.serial{font-size:3.35cqw;gap:1cqw}
  .barcode{width:35%;flex:none}.side{position:absolute;writing-mode:vertical-rl;transform:rotate(180deg);color:white;font-weight:bold;font-size:2.25cqw;letter-spacing:.08em;padding:1.6cqw .55cqw}
  .side-left{left:0;top:39%;height:48%;border-radius:.9cqw 0 0 .9cqw;background:#e77520;text-align:center}
  .side-right{right:-3.7cqw;top:32%;height:32%;border-radius:.9cqw 0 0 .9cqw;background:#048c79;text-align:center}
  footer{text-align:center;font-size:1.7cqw;display:flex;align-items:center;gap:1.2cqw;margin:0 5%;white-space:nowrap}
  footer:before,footer:after{content:"";flex:1;border-top:1px dotted #31566b}
  @page{size:100mm 78mm;margin:2mm}
  @media print{*{print-color-adjust:exact;-webkit-print-color-adjust:exact}body{background:white}.sheet{width:96mm;margin:0;padding:1.25mm;border-radius:0;box-shadow:none;break-inside:avoid}.frame{aspect-ratio:auto;height:71mm}}
</style></head>
<body><main class="sheet"><div class="marks" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="frame"><article class="pass">
  <svg class="watermark" aria-hidden="true" viewBox="226 3 214 186"><path d="${rotor}"/></svg>
  <header class="header"><svg class="logo" role="img" aria-label="HATSOFF" viewBox="0 0 440 195"><path d="${wordmark}" transform="translate(0 117) scale(.92)"/><path d="${rotor}"/></svg>
  <div class="heading"><h1>VISITOR PASS</h1><div class="category">${escape(badge.visitorType ?? 'General')}</div></div></header>
  <div class="details"><div><div class="name">${escape(badge.name)}</div><div class="company">${escape(badge.company ?? '')}</div>
  <div class="facts"><strong>Host:</strong> ${escape(badge.host)}<br><strong>Location:</strong> ${escape(badge.branch)}</div></div>
  <div class="qr" role="img" aria-label="Visit QR code">${qr}</div>${facePhoto}</div>
  <div class="expiry"><strong>⚠︎ EXPIRY</strong><span><b>Until:</b> ${escape(expires)} IST</span><small>ID: ${escape(badge.visitId.slice(0, 8).toUpperCase())}</small></div>
  <div class="serial"><span><b>Badge:</b> ${escape(badge.badgeNo)}</span><div class="barcode" role="img" aria-label="Badge barcode">${barcode}</div></div>
  <footer>Security Verified / HATSOFF Aviation</footer><span class="side side-left" aria-hidden="true">VISITOR</span>
</article><span class="side side-right" aria-hidden="true">VISITOR</span></div></main></body></html>`;
}
