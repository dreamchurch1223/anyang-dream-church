// 안양드림교회 유튜브 채널에서 최신 주일설교 2편을 가져오는 함수
// 주소: /api/sermons   (Cloudflare Pages Functions)
//
// 규칙: 주일 당일에 올라온 설교는 그날 오후 6시(한국 시간)부터 홈페이지에 나타납니다.
// 유튜브가 잠시 응답하지 않으면, GitHub가 받아 둔 목록이나 마지막으로 성공한 목록을 대신 보여 줍니다.

const CHANNEL_ID = "UC4wg4SBDaDVoDocCQcafSFA";
const FEEDS = [
  `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`,
  `https://www.youtube.com/feeds/videos.xml?playlist_id=UU${CHANNEL_ID.slice(2)}`,
];
const SHOW_HOUR_KST = 18;
// 유튜브 제목과 다르게 보여 줄 설교 제목 (영상 ID: 홈페이지에 보일 제목)
const TITLE_OVERRIDES = {
  "oQxEC8NAy_k": "저물 때, 우리는 떠났습니다",
};
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept": "application/atom+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "ko-KR,ko;q=0.9",
};

function kst(date) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000); // UTC 기준 필드로 한국 시간을 읽기 위함
}

function decode(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

export function pickSermons(xml, now = new Date()) {
  const nowK = kst(now);
  const isSundayBeforeShow = nowK.getUTCDay() === 0 && nowK.getUTCHours() < SHOW_HOUR_KST;
  const todayK = nowK.toISOString().slice(0, 10);

  const items = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const id = (e.match(/<yt:videoId>(.*?)<\/yt:videoId>/) || [])[1];
    const rawTitle = decode((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "");
    const published = (e.match(/<published>(.*?)<\/published>/) || [])[1];
    if (!id || !rawTitle.includes("주일설교")) continue;

    const pubK = kst(new Date(published));
    if (isSundayBeforeShow && pubK.toISOString().slice(0, 10) === todayK) continue;

    const parts = rawTitle.split("|").map(s => s.trim());
    const preacher = parts.find(p => p.endsWith("목사")) || "";
    const date = `${pubK.getUTCFullYear()}년 ${pubK.getUTCMonth() + 1}월 ${pubK.getUTCDate()}일`;
    items.push({ id, title: TITLE_OVERRIDES[id] || parts[0], preacher, date, published });
  }
  items.sort((a, b) => b.published.localeCompare(a.published));
  return items.slice(0, 2);
}

async function fetchFeed() {
  let lastErr = "no feed";
  for (const url of FEEDS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, { headers: HEADERS });
        if (res.ok) {
          const xml = await res.text();
          if (xml.includes("<entry>")) return xml;
          lastErr = "empty feed";
        } else {
          lastErr = "feed " + res.status;
        }
      } catch (e) {
        lastErr = String(e);
      }
    }
  }
  throw new Error(lastErr);
}

function json(body, status = 200, maxAge = 300) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${maxAge}` },
  });
}

function latest(xml) {
  const ps = [...xml.matchAll(/<published>(.*?)<\/published>/g)].map(m => m[1]).sort();
  return ps.length ? ps[ps.length - 1] : "";
}

export async function onRequest(context) {
  const cache = caches.default;
  const backupKey = new Request(new URL("/api/sermons-backup", context.request.url).toString());
  try {
    const xml = await fetchFeed();
    const sermons = pickSermons(xml);
    const res = json({ sermons });
    // 성공한 결과를 7일간 보관해 두었다가 유튜브가 막힐 때 사용
    context.waitUntil(cache.put(backupKey, json({ xml }, 200, 7 * 24 * 3600)));
    return res;
  } catch (err) {
    // 유튜브가 막히면: ① GitHub가 받아 둔 목록(data/youtube-feed.xml) ② 이 서버에 보관해 둔 목록 중 더 최신 것을 사용
    const candidates = [];
    try {
      const f = await context.env.ASSETS.fetch(new URL("/data/youtube-feed.xml", context.request.url));
      if (f.ok) candidates.push(await f.text());
    } catch (_) {}
    try {
      const saved = await cache.match(backupKey);
      if (saved) candidates.push((await saved.json()).xml);
    } catch (_) {}
    const xml = candidates.filter(x => x && x.includes("<entry>")).sort((a, b) => latest(b).localeCompare(latest(a)))[0];
    if (xml) return json({ sermons: pickSermons(xml), stale: true }, 200, 60);
    return json({ sermons: [], error: String(err) }, 502, 0);
  }
}
