function bilibiliVideo(url, extractorId = '') {
  const parsed = new URL(url);
  if (parsed.hostname !== 'bilibili.com' && !parsed.hostname.endsWith('.bilibili.com')) return null;
  const id = /^\/video\/(BV[A-Za-z0-9]+|av\d+)\/?$/i.exec(parsed.pathname)?.[1];
  if (!id) return null;
  const part = /^\d+$/.test(parsed.searchParams.get('p') || '')
    ? Number(parsed.searchParams.get('p'))
    : Number(/_p(\d+)$/i.exec(extractorId)?.[1] || 1);
  return { url: parsed, id, part };
}

function partUrl(video, part) {
  const url = new URL(video.url);
  url.searchParams.set('p', String(part));
  return url.toString();
}

async function getBilibiliVideoDetails(video, request) {
  const numericId = /^av/i.test(video.id);
  const query = numericId ? `aid=${video.id.slice(2)}` : `bvid=${video.id}`;
  const view = await request(`https://api.bilibili.com/x/web-interface/view?${query}`).catch(() => null);
  const details = view?.code === 0 ? view.data : null;
  if (details?.pages?.length) return details;

  const list = await request(`https://api.bilibili.com/x/player/pagelist?${query}`).catch(() => null);
  if (list?.code !== 0 || !Array.isArray(list.data) || !list.data.length) return details;
  return { ...details, bvid: details?.bvid || (numericId ? undefined : video.id), pages: list.data };
}

function subtitleLanguage(language) {
  return String(language || '').replace(/^ai-/i, '').toLowerCase();
}

function isEnglishSubtitle(language) {
  return /^en(?:[-_]|$)/.test(subtitleLanguage(language));
}

function isManualEnglishSubtitle(track) {
  return track?.source === 'manual' && !/^ai-/i.test(track.language) && isEnglishSubtitle(track.language);
}

function isManualBilibiliTrack(track) {
  return (track?.type === 0 || track?.type === '0') && !/^ai-/i.test(track.lan)
    && !/自动|\bai\b|automatic/i.test(track.lan_doc || '');
}

function bilibiliQrStatus(payload) {
  if (payload?.code !== 0) return 'error';
  switch (payload.data?.code) {
    case 0: return 'ok';
    case 86101: return 'waiting';
    case 86090: return 'scanned';
    case 86038: return 'expired';
    default: return 'error';
  }
}

function bilibiliQrRedirectCookies(value) {
  let redirect;
  try { redirect = new URL(value); } catch { return []; }
  if (!['https://passport.biligame.com', 'https://passport.bilibili.com'].includes(redirect.origin)
    || redirect.username || redirect.password || redirect.pathname !== '/crossDomain') return [];
  const expiry = Number(redirect.searchParams.get('Expires'));
  const expires = expiry > 0 && expiry < 253402300799 ? `; Expires=${new Date(expiry * 1000).toUTCString()}` : '';
  return ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5'].flatMap((name) => {
    const value = redirect.searchParams.get(name);
    return value && !/[\r\n\t;]/.test(value) ? [`${name}=${name === 'SESSDATA' && value.includes(',') ? encodeURIComponent(value) : value}${expires}`] : [];
  });
}

module.exports = { bilibiliVideo, partUrl, getBilibiliVideoDetails, subtitleLanguage, isEnglishSubtitle, isManualEnglishSubtitle, isManualBilibiliTrack, bilibiliQrStatus, bilibiliQrRedirectCookies };
