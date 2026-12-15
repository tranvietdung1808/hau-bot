// ESPN scoreboard (không cần API key). Trả về danh sách trận đã chuẩn hóa.
const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

function stripDiacritics(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

async function fetchScoreboard(slug) {
  const res = await fetch(`${BASE}/${slug}/scoreboard`, {
    headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      accept: "application/json",
      referer: "https://www.espn.com/",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`ESPN ${slug} HTTP ${res.status}`);
  const data = await res.json();
  return (data.events || []).map((ev) => {
    const comp = (ev.competitions || [])[0] || {};
    const teams = comp.competitors || [];
    const home = teams.find((t) => t.homeAway === "home") || teams[0] || {};
    const away = teams.find((t) => t.homeAway === "away") || teams[1] || {};
    const status = (comp.status || {}).type || {};
    return {
      id: ev.id,
      name: ev.name,
      date: ev.date,
      homeName: (home.team || {}).displayName || "",
      awayName: (away.team || {}).displayName || "",
      homeScore: home.score ?? "0",
      awayScore: away.score ?? "0",
      state: status.state || "pre", // pre | in | post
      statusName: status.name || "",
      detail: status.shortDetail || status.detail || "",
      clock: (comp.status || {}).displayClock || "",
    };
  });
}

function findMatch(events, match) {
  const h = stripDiacritics(match.espnHome || match.home);
  const a = stripDiacritics(match.espnAway || match.away);
  return events.find((ev) => {
    const eh = stripDiacritics(ev.homeName);
    const ea = stripDiacritics(ev.awayName);
    return (
      (eh.includes(h) && ea.includes(a)) || (eh.includes(a) && ea.includes(h))
    );
  });
}

module.exports = { fetchScoreboard, findMatch, stripDiacritics };
