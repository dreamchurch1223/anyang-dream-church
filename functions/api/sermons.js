// 안양드림교회 유튜브 채널에서 최신 주일설교 2편을 가져오는 함수
// 주소: /api/sermons   (Cloudflare Pages Functions)
//
// 규칙: 주일 당일에 올라온 설교는 그날 오후 6시(한국 시간)부터 홈페이지에 나타납니다.

const CHANNEL_ID = "UC4wg4SBDaDVoDocCQcafSFA";
const FEED = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const SHOW_HOUR_KST = 18;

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
    items.push({ id, title: parts[0], preacher, date, published });
  }
  items.sort((a, b) => b.published.localeCompare(a.published));
  return items.slice(0, 2);
}

export async function onRequest() {
  try {
    const res = await fetch(FEED, { cf: { cacheTtl: 600, cacheEverything: true } });
    if (!res.ok) throw new Error("feed " + res.status);
    const sermons = pickSermons(await res.text());
    return new Response(JSON.stringify({ sermons }), {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ sermons: [], error: String(err) }), {
      status: 502, headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
}
