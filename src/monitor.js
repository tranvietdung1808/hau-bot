// Giám sát uptime: kiểm tra định kỳ, chỉ báo khi trạng thái đổi.
async function checkSite(url) {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "user-agent": "hau-bot-monitor/1.0" },
      signal: AbortSignal.timeout(15000),
    });
    return { url, up: res.status < 500, status: res.status };
  } catch (err) {
    return { url, up: false, status: 0, error: err.message };
  }
}

function startMonitor({ urls, intervalMs, state, onChange, log }) {
  async function tick() {
    for (const url of urls) {
      const r = await checkSite(url);
      const prev = state.sites[url];
      state.sites[url] = { up: r.up, status: r.status, at: Date.now() };
      if (prev && prev.up !== r.up) {
        log(`monitor: ${url} ${prev.up ? "UP" : "DOWN"} -> ${r.up ? "UP" : "DOWN"} (${r.status})`);
        await onChange(r, prev);
      }
    }
  }
  tick().catch((e) => log(`monitor tick lỗi: ${e.message}`));
  return setInterval(() => tick().catch((e) => log(`monitor tick lỗi: ${e.message}`)), intervalMs);
}

module.exports = { checkSite, startMonitor };
