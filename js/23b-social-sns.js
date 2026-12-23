// ============================================================================
// 23b-social-sns.js
// プレイヤーの SNS のID（データ）。画面は 28-sns-window.js
//  - 渡すのは直接会った相手だけ。プレイヤーカードとは別の記録（store.sns[ID]）にし、友人の友人へは中継しない
//    （buildSocialPackage は渡す本人の記録しか入れず、mergeSocialPackage は渡した本人の記録しか受け取らない）
//  - 通信するのはIDの文字だけ。URL はこちらで組み立て、受け取った URL は使わない（怪しいサイトへ誘導されないようにする）
//  - IDは本人の申告。署名で分かるのは「そのプレイヤーが登録した」ことだけで、SNS の持ち主かどうかは確かめられない
//  - 公開をやめると、空の記録が新しい番号で渡り、次に会ったときに相手の端末からも消える（それまでは残る）
//  - 自分の入力は localStorage bm.sns.v1（{ 種類: { id, on } }。on = 公開。既定は非公開）
// 主な定義: SNS_SERVICES, normalizeSnsId, snsUrl, cleanSnsRecord, loadOwnSns, saveOwnSns, publicOwnSns, refreshOwnSnsRecord
// ============================================================================
'use strict';

const OWN_SNS_KEY = 'bm.sns.v1';
// at: 表示で @ を付けるか。url が無いものは、IDのコピーだけ（Discord はユーザー名から開けない）
const SNS_SERVICES = {
  x: { name: 'X', at: true, re: /^[A-Za-z0-9_]{1,15}$/, hosts: ['x.com', 'twitter.com'], url: (id) => 'https://x.com/' + id },
  instagram: { name: 'Instagram', at: true, re: /^[A-Za-z0-9_.]{1,30}$/, hosts: ['instagram.com'], url: (id) => 'https://www.instagram.com/' + id + '/' },
  youtube: { name: 'YouTube', at: true, re: /^[\p{L}\p{N}_.\-·]{3,30}$/u, hosts: ['youtube.com'], url: (id) => 'https://www.youtube.com/@' + encodeURIComponent(id) },
  tiktok: { name: 'TikTok', at: true, re: /^[A-Za-z0-9_.]{2,24}$/, hosts: ['tiktok.com'], url: (id) => 'https://www.tiktok.com/@' + id },
  twitch: { name: 'Twitch', at: false, re: /^[A-Za-z0-9_]{3,25}$/, hosts: ['twitch.tv'], url: (id) => 'https://www.twitch.tv/' + id },
  bluesky: { name: 'Bluesky', at: true, re: /^(?=.{4,100}$)([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]*$/, hosts: ['bsky.app'], url: (id) => 'https://bsky.app/profile/' + id },
  discord: { name: 'Discord', at: false, re: /^[a-z0-9_.]{2,32}$/, hosts: [], url: null }
};
// 人のページではなく、設定やログアウトなどの画面になる名前。IDとして受け付けない
const SNS_RESERVED = new Set(['home', 'explore', 'settings', 'logout', 'login', 'signup', 'i', 'intent', 'share', 'search', 'messages', 'notifications', 'compose', 'account', 'accounts', 'direct', 'reels', 'reel', 'stories', 'p', 'directory', 'downloads', 'jobs', 'turbo', 'wallet', 'subscriptions', 'inventory', 'drops', 'friends', 'prime', 'privacy', 'tos', 'about', 'hashtag', 'developer', 'store']);

function isValidSnsId(kind, id) {
  const s = Object.prototype.hasOwnProperty.call(SNS_SERVICES, kind) ? SNS_SERVICES[kind] : null;
  return Boolean(s && typeof id === 'string' && s.re.test(id) && !/^\.+$/.test(id) && !SNS_RESERVED.has(id.toLowerCase()));
}
// 入力をIDにそろえる。先頭の @ や、貼り付けたプロフィールの URL からも取り出す。使えなければ ''
function normalizeSnsId(kind, text) {
  const s = SNS_SERVICES[kind];
  let v = String(text || '').normalize('NFKC').replace(/\s+/g, '');
  if (!s || !v) return '';
  if (v.includes('/')) {
    let u;
    try { u = new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v); } catch (_) { return ''; }
    if (!s.hosts.includes(u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, ''))) return '';
    const parts = u.pathname.split('/').filter(Boolean);
    try { v = decodeURIComponent((kind === 'bluesky' ? parts[1] : parts[0]) || ''); } catch (_) { return ''; }
    // YouTube と TikTok のプロフィールは必ず @ から始まる（動画などの URL を取り違えない）
    if ((kind === 'youtube' || kind === 'tiktok') && !v.startsWith('@')) return '';
  }
  v = v.replace(/^@/, '');
  if (kind === 'bluesky' && v && !v.includes('.')) v += '.bsky.social';
  if (kind === 'discord') v = v.toLowerCase();
  return isValidSnsId(kind, v) ? v : '';
}
function snsUrl(kind, id) { return isValidSnsId(kind, id) && SNS_SERVICES[kind].url ? SNS_SERVICES[kind].url(id) : ''; }
function snsLabel(kind, id) { return (SNS_SERVICES[kind].at ? '@' : '') + id; }

// ---------------------------------------------------------------- 渡す記録 { id, links: { 種類: ID }, rev, updated, sig }
// 知らない種類も形だけ確かめて残す（新しい版の相手の署名が合わなくならないように）。表示は知っている種類だけ
function cleanSnsRecord(r) {
  if (!r || typeof r !== 'object' || !SOCIAL_ID_RE.test(r.id) || !Number.isInteger(r.rev) || r.rev < 0 || !SOCIAL_DATE_RE.test(r.updated)) return null;
  if (!r.links || typeof r.links !== 'object' || Array.isArray(r.links)) return null;
  const keys = Object.keys(r.links);
  if (keys.length > 16) return null;
  const links = {};
  for (const k of keys) {
    if (!/^[a-z]{1,16}$/.test(k) || typeof r.links[k] !== 'string' || r.links[k].length > 100) return null;
    links[k] = r.links[k];
  }
  const out = { id: r.id, links, rev: r.rev, updated: r.updated };
  if (typeof r.sig === 'string' && r.sig.length <= 120) out.sig = r.sig;
  return out;
}
function snsRecordText(r) {
  return JSON.stringify(['sns', 1, r.id, Object.keys(r.links).sort().map((k) => [k, r.links[k]]), r.rev, r.updated]);
}
// 表示できるものだけ [[種類, ID]]（並びは SNS_SERVICES の順）
function visibleSnsLinks(links) {
  return Object.keys(SNS_SERVICES).filter((k) => links && isValidSnsId(k, links[k])).map((k) => [k, links[k]]);
}

// ---------------------------------------------------------------- 自分の登録
function loadOwnSns() {
  const out = {};
  try {
    const d = JSON.parse(localStorage.getItem(OWN_SNS_KEY) || '{}');
    for (const k of Object.keys(SNS_SERVICES)) if (d[k] && isValidSnsId(k, d[k].id)) out[k] = { id: d[k].id, on: d[k].on === true };
  } catch (_) {}
  return out;
}
function saveOwnSns(own) { try { localStorage.setItem(OWN_SNS_KEY, JSON.stringify(own)); } catch (_) {} }
function publicOwnSns() {
  const own = loadOwnSns(), out = {};
  for (const k of Object.keys(own)) if (own[k].on) out[k] = own[k].id;
  return out;
}
// 公開しているものを署名つきの記録にする。変わったときだけ番号を上げる。一度も公開していなければ作らない
async function refreshOwnSnsRecord() {
  if (!socialSelf) return null;
  const store = socialSelf.store, id = store.meId, links = publicOwnSns(), cur = store.sns[id];
  if (!cur && !Object.keys(links).length) return null;
  const same = cur && JSON.stringify(Object.entries(cur.links).sort()) === JSON.stringify(Object.entries(links).sort());
  if (same && cur.sig) return cur;
  const rec = { id, links, rev: cur ? cur.rev + (same ? 0 : 1) : 1, updated: socialToday() };
  rec.sig = await socialSign(snsRecordText(rec), socialSelf.priv);
  store.sns[id] = rec;
  saveSocialData();
  return rec;
}
