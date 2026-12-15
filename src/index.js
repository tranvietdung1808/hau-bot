// hau-bot — bot Discord cho "Banh bóng cùng Dưa Hấu"
// Tính năng v1: nhắc trận BLV Hấu (T-60, T-10, giờ bóng lăn), tỉ số trực tiếp
// qua ESPN scoreboard trong khung trận, lệnh /lich /tran /tiso /ping,
// giám sát uptime web và báo khi trạng thái đổi.
const fs = require("fs");
const http = require("http");
const path = require("path");
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  SlashCommandBuilder,
  REST,
  Routes,
  ActivityType,
} = require("discord.js");
const { fetchScoreboard, findMatch, stripDiacritics } = require("./espn");
const { startMonitor } = require("./monitor");
const schedule = require("./schedule.json");

const TOKEN = process.env.DISCORD_TOKEN;
if (!TOKEN) {
  console.error("[hau-bot] Thiếu DISCORD_TOKEN. Đặt biến môi trường DISCORD_TOKEN rồi khởi động lại.");
  process.exit(1);
}

const GUILD_ID = process.env.GUILD_ID || "";
const ANNOUNCE_HINT = stripDiacritics(process.env.ANNOUNCE_CHANNEL || "thông-báo-lịch-bình-luận");
const LIVE_HINT = stripDiacritics(process.env.LIVE_CHANNEL || "đang-bình-luận");
const ALERT_HINT = stripDiacritics(process.env.ALERT_CHANNEL || "mod");
const MONITOR_URLS = (process.env.MONITOR_URLS ||
  "https://tramfccareermode.com,https://dungdibinhluan.com,https://tramgame-sigma.vercel.app")
  .split(",").map((s) => s.trim()).filter(Boolean);
const TZ = "Asia/Ho_Chi_Minh";

const STATE_FILE = path.join(__dirname, "..", "state.json");
let state = { sent: {}, scores: {}, sites: {} };
try {
  state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) };
} catch { /* lần chạy đầu */ }
function saveState() {
  try { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); } catch (e) { log(`lưu state lỗi: ${e.message}`); }
}
function log(msg) {
  console.log(`[hau-bot ${new Date().toISOString()}] ${msg}`);
}

const matches = schedule.matches
  .map((m) => ({ ...m, kickoffDate: new Date(m.kickoff) }))
  .sort((a, b) => a.kickoffDate - b.kickoffDate);

function fmtTime(d) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: TZ, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", hour12: false,
  }).format(d);
}
function fmtCountdown(d) {
  const ms = d - Date.now();
  if (ms <= 0) return "đang diễn ra";
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `còn ${mins} phút`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) return `còn ${h} giờ${m ? ` ${m} phút` : ""}`;
  return `còn ${Math.floor(h / 24)} ngày ${h % 24} giờ`;
}
function nextMatches(n = 5) {
  const now = Date.now();
  return matches.filter((m) => m.kickoffDate.getTime() + 3 * 3600e3 > now).slice(0, n);
}
function matchLine(m) {
  const venue = m.venue ? ` · sân ${m.venue}` : "";
  const tent = m.tentative ? " (giờ chờ chốt)" : "";
  return `**${m.home} vs ${m.away}** — ${m.competition}${venue}\n${fmtTime(m.kickoffDate)} (${fmtCountdown(m.kickoffDate)})${tent}`;
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

function findChannel(hint) {
  for (const guild of client.guilds.cache.values()) {
    if (GUILD_ID && guild.id !== GUILD_ID) continue;
    const ch = guild.channels.cache.find(
      (c) => c.isTextBased && c.isTextBased() && stripDiacritics(c.name).includes(hint)
    );
    if (ch) return ch;
  }
  return null;
}
async function sendTo(hint, payload) {
  const ch = findChannel(hint);
  if (!ch) { log(`không tìm thấy kênh chứa "${hint}"`); return false; }
  try { await ch.send(payload); return true; }
  catch (e) { log(`gửi kênh ${ch.name} lỗi: ${e.message}`); return false; }
}

// ---------- Nhắc trận ----------
async function reminderTick() {
  const now = Date.now();
  for (const m of matches) {
    const mins = (m.kickoffDate - now) / 60000;
    const stages = [
      { key: "t60", when: mins <= 60 && mins > 10, text: `⏰ **60 phút nữa BLV Dưa Hấu lên sóng**\n${matchLine(m)}` },
      { key: "t10", when: mins <= 10 && mins > 0, text: `🔴 **Sắp bóng lăn — vào kênh đang-bình-luận nào anh em**\n${matchLine(m)}` },
      { key: "ko", when: mins <= 0 && mins > -180, text: `⚽ **Bóng lăn! ${m.home} vs ${m.away}** — ${m.competition}. BLV Dưa Hấu đang bình luận trực tiếp, tỉ số cập nhật tại kênh này.` },
    ];
    for (const s of stages) {
      const id = `${m.id}:${s.key}`;
      if (s.when && !state.sent[id]) {
        const hint = s.key === "ko" ? LIVE_HINT : ANNOUNCE_HINT;
        if (await sendTo(hint, s.text)) { state.sent[id] = Date.now(); saveState(); }
      }
    }
  }
}

// ---------- Tỉ số trực tiếp ----------
async function liveTick() {
  const now = Date.now();
  const active = matches.filter(
    (m) => m.espnSlug && now >= m.kickoffDate - 5 * 60000 && now <= m.kickoffDate.getTime() + 200 * 60000
  );
  const bySlug = {};
  for (const m of active) (bySlug[m.espnSlug] ||= []).push(m);
  for (const [slug, list] of Object.entries(bySlug)) {
    let events;
    try { events = await fetchScoreboard(slug); }
    catch (e) { log(`ESPN ${slug} lỗi: ${e.message}`); continue; }
    for (const m of list) {
      const ev = findMatch(events, m);
      if (!ev) continue;
      const score = `${ev.homeScore}-${ev.awayScore}`;
      const prev = state.scores[m.id] || {};
      const base = `**${ev.homeName} ${score} ${ev.awayName}**`;
      if (ev.state === "in" && prev.state !== "in") {
        await sendTo(LIVE_HINT, `⚽ Bóng lăn: ${base} (${ev.clock || "1'"})`);
      } else if (ev.state === "in" && prev.score && prev.score !== score) {
        await sendTo(LIVE_HINT, `🥅 **VÀO!** ${base} (${ev.clock})`);
      } else if (ev.statusName === "STATUS_HALFTIME" && prev.statusName !== "STATUS_HALFTIME") {
        await sendTo(LIVE_HINT, `⏸️ Hết hiệp 1: ${base}`);
      } else if (ev.state === "post" && prev.state !== "post") {
        await sendTo(LIVE_HINT, `🏁 **Hết trận:** ${base}. Cảm ơn anh em đã theo dõi cùng BLV Dưa Hấu!`);
      }
      state.scores[m.id] = { score, state: ev.state, statusName: ev.statusName };
      saveState();
    }
  }
}

// ---------- Lệnh slash ----------
const commands = [
  new SlashCommandBuilder().setName("lich").setDescription("Lịch bình luận sắp tới của BLV Hấu"),
  new SlashCommandBuilder().setName("tran").setDescription("Trận bình luận kế tiếp"),
  new SlashCommandBuilder().setName("tiso").setDescription("Tỉ số các trận đang diễn ra trong lịch BLV Hấu"),
  new SlashCommandBuilder().setName("ping").setDescription("Kiểm tra bot còn sống không"),
].map((c) => c.toJSON());

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === "ping") {
      await interaction.reply({ content: `Pong! Độ trễ ${client.ws.ping}ms.`, ephemeral: true });
    } else if (interaction.commandName === "lich") {
      const list = nextMatches(5);
      const embed = new EmbedBuilder()
        .setTitle("🗓️ Lịch bình luận BLV Hấu sắp tới")
        .setDescription(list.length ? list.map(matchLine).join("\n\n") : "Chưa có trận nào trong lịch.")
        .setColor(0xf59e0b);
      await interaction.reply({ embeds: [embed] });
    } else if (interaction.commandName === "tran") {
      const [m] = nextMatches(1);
      await interaction.reply(m ? `Trận kế tiếp:\n${matchLine(m)}` : "Chưa có trận nào trong lịch.");
    } else if (interaction.commandName === "tiso") {
      await interaction.deferReply();
      const now = Date.now();
      const active = matches.filter((m) => m.espnSlug && now >= m.kickoffDate - 3600e3 && now <= m.kickoffDate.getTime() + 200 * 60000);
      if (!active.length) return interaction.editReply("Hiện không có trận nào trong lịch BLV Hấu đang diễn ra.");
      const lines = [];
      for (const m of active) {
        try {
          const ev = findMatch(await fetchScoreboard(m.espnSlug), m);
          lines.push(ev ? `**${ev.homeName} ${ev.homeScore}-${ev.awayScore} ${ev.awayName}** (${ev.detail || ev.state})` : `${m.home} vs ${m.away}: chưa có dữ liệu tỉ số`);
        } catch { lines.push(`${m.home} vs ${m.away}: lỗi lấy tỉ số`); }
      }
      await interaction.editReply(lines.join("\n"));
    }
  } catch (e) {
    log(`lệnh ${interaction.commandName} lỗi: ${e.message}`);
  }
});

client.once("ready", async () => {
  log(`đăng nhập Discord: ${client.user.tag}`);
  client.user.setActivity("lịch BLV Hấu · /lich", { type: ActivityType.Watching });
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  try {
    if (GUILD_ID) await rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body: commands });
    else await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
    log("đã đăng ký lệnh slash");
  } catch (e) { log(`đăng ký lệnh lỗi: ${e.message}`); }

  setInterval(() => reminderTick().catch((e) => log(`reminder lỗi: ${e.message}`)), 60e3);
  setInterval(() => liveTick().catch((e) => log(`live lỗi: ${e.message}`)), 60e3);
  reminderTick().catch(() => {});
  liveTick().catch(() => {});

  startMonitor({
    urls: MONITOR_URLS,
    intervalMs: 5 * 60e3,
    state,
    log,
    onChange: async (r) => {
      saveState();
      await sendTo(ALERT_HINT, r.up
        ? `🟢 Web đã hồi: ${r.url} (HTTP ${r.status})`
        : `🔴 Web có vấn đề: ${r.url} (HTTP ${r.status || "không kết nối được"})`);
    },
  });
  log(`monitor ${MONITOR_URLS.length} web, chu kỳ 5 phút`);
});

// Health endpoint cho panel (Pterodactyl cấp SERVER_PORT)
const port = process.env.SERVER_PORT || process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end("hau-bot ok\n");
}).listen(port, () => log(`health endpoint :${port}`));

process.on("unhandledRejection", (e) => log(`unhandledRejection: ${e && e.message}`));
client.login(TOKEN).catch((e) => { log(`đăng nhập Discord lỗi: ${e.message}`); process.exit(1); });
