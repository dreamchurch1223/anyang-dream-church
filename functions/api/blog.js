// 안양드림교회 네이버 블로그의 최신 글을 가져오는 함수
// 주소: /api/blog   (Cloudflare Pages Functions)
//
// 홈페이지 '블로그 소식' 칸에 최근 글 4개(제목·대표 사진·날짜·링크)를 보여 줍니다.
// 글 내용은 옮기지 않고 블로그로 연결만 합니다.
// 블로그가 잠시 응답하지 않으면, 마지막으로 성공한 목록(최대 7일)을 대신 보여 줍니다.

const BLOG_ID = "dreamchurch_anyang";
const FEEDS = [
  `https://rss.blog.naver.com/${BLOG_ID}.xml`,
  `https://blog.rss.naver.com/${BLOG_ID}.xml`,
];
const COUNT = 4;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept": "application/rss+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "ko-KR,ko;q=0.9",
};

function decode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
          .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
const tag = (s, name) => decode((s.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)) || [])[1] || "").trim();

export function pickPosts(xml) {
  const posts = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const title = tag(it, "title");
    let link = tag(it, "link") || tag(it, "guid");
    if (!title || !link.startsWith("https://")) continue;
    link = link.replace(/\?fromRss=true.*$/, "");
    const desc = tag(it, "description");
    const img = (desc.match(/<img[^>]+src=["']([^"']+)["']/i) || [])[1] || "";
    const text = desc.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const d = new Date(tag(it, "pubDate"));
    const k = new Date(d.getTime() + 9 * 3600 * 1000);
    const date = isNaN(d) ? "" : `${k.getUTCFullYear()}.${String(k.getUTCMonth() + 1).padStart(2, "0")}.${String(k.getUTCDate()).padStart(2, "0")}`;
    posts.push({ title, link, img: img.startsWith("http") ? img.replace(/^http:/, "https:").replace(/([?&]type=)s\d+/, "$1w773") : "", text, date, category: tag(it, "category") });
    if (posts.length >= COUNT) break;
  }
  return posts;
}

async function fetchFeed() {
  let lastErr = "no feed";
  for (const url of FEEDS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, { headers: HEADERS });
        if (res.ok) {
          const xml = await res.text();
          if (xml.includes("<item>")) return xml;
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

function json(body, status = 200, maxAge = 600) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${maxAge}` },
  });
}

export async function onRequest(context) {
  const cache = caches.default;
  const backupKey = new Request(new URL("/api/blog-backup", context.request.url).toString());
  try {
    const xml = await fetchFeed();
    const res = json({ posts: pickPosts(xml) });
    context.waitUntil(cache.put(backupKey, json({ xml }, 200, 7 * 24 * 3600)));
    return res;
  } catch (err) {
    const saved = await cache.match(backupKey);
    if (saved) {
      const { xml } = await saved.json();
      return json({ posts: pickPosts(xml), stale: true }, 200, 60);
    }
    return json({ posts: [], error: String(err) }, 502, 0);
  }
}
