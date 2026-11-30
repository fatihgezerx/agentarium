// Office texts in two languages. Job titles (Game Designer ...) and agent descriptions stay as they are.
import { TR_ROLES, TR_SKILLS, TOOLS } from './i18n-tr.js'

const KEY = 'agentarium.lang'

const TR = {
  office: 'AKVARYUM', working: n => `${n} çalışıyor`, tokens: 'token', costTip: 'Tahmini; fatura değildir',
  connecting: 'bağlanıyor', live: 'canlı', offline: 'bağlantı yok',
  hi: 'İyi günler.',
  hello: (w, s, tok, cost) => `Bugün <b>${w}</b> ajan çalışıyor, <b>${s}</b> ajan uyuyor. Ofis boştayken token harcamaz. Bugünkü toplam: <b>${tok} token</b> (${cost}).`,
  settings: 'Ayarlar', language: 'Dil', languageHint: 'Oda yazıları, paneller ve kısa yazılar seçtiğin dilde görünür.',
  back: 'Listeye dön', today: 'BUGÜN', token: 'token', inT: 'girdi', outT: 'çıktı', cacheT: 'önbellek yaz / oku',
  stWork: 'Çalışıyor', stSleep: 'Uyuyor', role: 'Görev', model: 'Model', skills: 'Beceriler', tools: 'Araçlar',
  giveTask: 'Görev ver', taskPh: name => `${name}'a görev yaz…`, send: 'Ver', recent: 'Son görevler', none: 'Henüz yok.',
  runRunning: 'Çalışıyor', runDone: 'Bitti', runError: 'Hata', modelInherit: 'Oturum modeli',
  leadTitle: 'Ana oturum', askPhs: ['Bugün ne yapıyoruz?', "CEO'ya bir görev ver…", 'Bir fikrin mi var? Yaz, CEO halletsin…'],
  modelDefault: 'Varsayılan model', effortDefault: 'Varsayılan efor', efforts: { low: 'Düşük efor', medium: 'Orta efor', high: 'Yüksek efor', xhigh: 'Çok yüksek efor', max: 'Maksimum efor' },
  permDefault: 'Varsayılan izin', perms: { plan: 'Sadece plan', auto: 'Otomatik izin', acceptEdits: 'Düzenlemeleri kabul et', bypassPermissions: 'Tüm izinler (riskli)' }, permTip: 'Görevin neye izin vereceği. Varsayılan: düzenlemeleri kabul et. "Tüm izinler" komut çalıştırma dahil her şeye sormadan izin verir.',
  modelEffortTip: 'Ofisten gönderilen görevler bu model ve eforla çalışır. Açık oturumunu değiştirmez.',
  stAwake: 'Uyanık · görev bekliyor', awakeTag: 'uyanık · görev bekliyor',
  addSkill: 'Beceri ekle', searchSkill: 'Beceri ara…', allBadge: 'hepsi', removeSkill: 'Kaldır', skillsNote: 'Yeni çalışmalarda geçerli olur.',
  globalSkills: 'Tüm ajanların becerileri', globalHint: 'Buraya eklenen beceri her ajanın bağlamına tam yüklenir. Büyük beceriler her çalıştırmada token harcar.',
  pickTarget: 'Ekle:', targetAgent: n => `Sadece ${n}`, targetDept: n => `${n} ajanlarının hepsi`, targetAll: 'Tüm ajanlar', allSources: 'Tümü',
  addAll: (n, tok) => `Hepsini ekle (${n} · ${tok})`, deptSkills: 'Departman becerileri', deptHint: 'Bir departmana eklenen beceri, o departmandaki her ajanın dosyasına yazılır.', skillsOf: 'kaynak',
  roomsT: 'Odalar', newRoom: 'Yeni oda', editRoom: 'Odayı düzenle', titleEn: 'Başlık (İngilizce)', titleTr: 'Başlık (Türkçe)', colorT: 'Renk',
  crew: 'Bu odadaki ajanlar', addAgent: 'Ajan ekle…', inRoom: n => `şu an: ${n}`, createAgent: 'Yeni ajan oluştur', agentKey: 'Ajan adı (küçük harf ve tire)',
  roleEn: 'Görev (İngilizce)', roleTr: 'Görev (Türkçe)', toolsT: 'Araçlar', create: 'Oluştur', save: 'Kaydet', delRoom: 'Odayı sil', sure: 'Emin misin? Tekrar bas',
  bothReq: 'İki dilde de doldurman gerekiyor.', editRole: 'Görevi düzenle', agentsN: n => `${n} ajan`, noAgentsYet: 'Henüz ajan yok.', slugErr: 'Ad küçük harf, rakam ve tireden oluşmalı.',
  existsErr: 'Bu adla bir ajan zaten var.', createErr: 'Kaydedilemedi', pickPlace: 'Ajanın odası',
  recommended: 'önerilen', modelSaved: 'Model güncellendi. Yeni çalışmalarda geçerli olur.',
  sessionT: 'Takip edilen oturum', sessionHint: 'Ofis yalnızca seçtiğin oturumun çalışmasını ve token\'ını sayar. Makinedeki diğer Claude oturumları sayılmaz.',
  readOnlyAgent: 'Bu ajan düzenleyemeyeceğin bir klasörden geliyor; becerisi ve modeli buradan değiştirilemez.', emptyHint: "Henüz ajan yok. ~/.claude/agents klasörüne ajan dosyası koy ya da ⚙ Ayarlar → Odalar'dan yeni ajan oluştur.",
  setupT: 'Kurulum', setupRun: 'Odaları kur', setupHint: 'Seçtiğin paketlerin ajanları için odalar kurulur. Bu, şu anki odaları değiştirir.', packNew: 'yeni',
  setupBanner: n => `${n} ajan paketi bulundu.`, setupOpen: 'Kurulumu aç', setupSkip: 'Şimdi değil', setupDone: 'Odalar kuruldu.',
  foldersT: 'Ajan klasörleri', foldersAdd: 'Ekle', folderPh: 'C:\\klasör\\yolu', foldersHint: 'Ajan dosyası olan bir klasör ekle (bir proje, plugin ya da ajan şablonu). Ajanları ve becerileri kendiliğinden bulunur.', folderErr: 'Bu bir klasör değil.',
  skinsT: 'Karakterler', skinAll: 'Tüm ajanlar', skinCeo: 'CEO', skinLook: 'Görünüm', skinAuto: 'Otomatik', skinsHint: 'Bir seçim tüm ajanları değiştirir; bir ajanın kartından tek tek de seçebilirsin. Karakter paketleri ~/.claude/agentarium/skins/ klasöründen yüklenir.',
  heavy: 'büyük', approxTok: n => `~${n} token`, noEdit: 'Stüdyo plugin\'i düzenlenebilir bir klasörde değil.', skillErr: 'Beceri güncellenemedi', noMatch: 'Eşleşen beceri yok.',
  noSkills: "Bu ajanın kendine bağlı becerisi yok; stüdyonun ortak skill'lerini kullanır.", askNoCwd: 'Önce projende bir Claude Code oturumu aç…', ask: 'Gönder',
  leadBusy: 'CEO çalışıyor…', emptyReply: '(boş yanıt)', close: 'Kapat',
  sleepingTag: tok => `uyuyor · ${tok} token`, workingTag: 'çalışıyor',
  noServer: 'Sunucuya ulaşılamadı.', httpErr: c => `Hata ${c}`,
  authErr: 'Terminaldeki claude giriş yapmamış. Bir terminalde `claude auth login` çalıştır, sonra tekrar dene.',
  noCwd: 'Önce projende bir Claude Code oturumu aç.', tooMany: 'Çok fazla görev çalışıyor; birinin bitmesini bekle.',
  restarted: 'Görev sürerken sunucu yeniden başladı.',
  rooms: { lobi: 'Lobi', yonetim: 'Yönetim', tasarim: 'Tasarım', yazilim: 'Yazılım', sanat: 'Sanat', ses: 'Ses', anlati: 'Anlatı', kalite: 'Kalite', yayin: 'Yayın', diger: 'Diğer' },
  screen: { title: 'STÜDYO DURUMU', working: 'çalışıyor', sleeping: 'uyuyor', tokens: 'token bugün', cost: 'tahmini maliyet' },
  captions: {
    lead: ['Emredersin patron, hallediyorum', 'Hemen bakıyorum patron!', 'CEO göreve hazır'],
    work: ['Yazıyorum yazıyorum', 'Hemen hallediyorum şef!', 'Rahatsız etme, teslim ediyorum'],
    idle: ['Buyur patron!', 'Ben de tam çalışmak istiyordum!', 'Emret patron, hazırım!'],
  },
}

const EN = {
  office: 'AQUARIUM', working: n => `${n} working`, tokens: 'tokens', costTip: 'Estimate, not a bill',
  connecting: 'connecting', live: 'live', offline: 'offline',
  hi: 'Good day.',
  hello: (w, s, tok, cost) => `<b>${w}</b> ${w === 1 ? 'agent is' : 'agents are'} working, <b>${s}</b> ${s === 1 ? 'is' : 'are'} asleep. An idle office spends no tokens. Total today: <b>${tok} tokens</b> (${cost}).`,
  settings: 'Settings', language: 'Language', languageHint: 'Room signs, panels and captions follow the language you pick.',
  back: 'Back to the list', today: 'TODAY', token: 'tokens', inT: 'in', outT: 'out', cacheT: 'cache write / read',
  stWork: 'Working', stSleep: 'Sleeping', role: 'Role', model: 'Model', skills: 'Skills', tools: 'Tools',
  giveTask: 'Give a task', taskPh: name => `Write a task for ${name}…`, send: 'Send', recent: 'Recent tasks', none: 'None yet.',
  runRunning: 'Running', runDone: 'Done', runError: 'Error', modelInherit: 'Session model',
  leadTitle: 'Main session', askPhs: ['What are we building today?', 'Give the CEO a task…', 'Got an idea? Tell the CEO…'],
  modelDefault: 'Default model', effortDefault: 'Default effort', efforts: { low: 'Low effort', medium: 'Medium effort', high: 'High effort', xhigh: 'Extra high effort', max: 'Max effort' },
  permDefault: 'Default permissions', perms: { plan: 'Plan only', auto: 'Auto permissions', acceptEdits: 'Accept edits', bypassPermissions: 'Bypass permissions (risky)' }, permTip: 'What the task may do. Default: accept edits. "Bypass" lets it run anything, commands included, without asking.',
  modelEffortTip: 'Tasks sent from the office run with this model and effort. It does not change your open session.',
  stAwake: 'Awake · waiting for a task', awakeTag: 'awake · ready',
  addSkill: 'Add skill', searchSkill: 'Search skills…', allBadge: 'all', removeSkill: 'Remove', skillsNote: 'Applies to new runs.',
  globalSkills: 'Skills for all agents', globalHint: 'A skill added here is loaded in full into every agent. Big skills cost tokens on every run.',
  pickTarget: 'Add to:', targetAgent: n => `Only ${n}`, targetDept: n => `Every ${n} agent`, targetAll: 'Every agent', allSources: 'All',
  addAll: (n, tok) => `Add all (${n} · ${tok})`, deptSkills: 'Skills by department', deptHint: 'A skill added to a department is written into every agent file of that department.', skillsOf: 'source',
  roomsT: 'Rooms', newRoom: 'New room', editRoom: 'Edit room', titleEn: 'Title (English)', titleTr: 'Title (Turkish)', colorT: 'Color',
  crew: 'Agents in this room', addAgent: 'Add an agent…', inRoom: n => `now in: ${n}`, createAgent: 'Create a new agent', agentKey: 'Agent name (lowercase and dashes)',
  roleEn: 'Role (English)', roleTr: 'Role (Turkish)', toolsT: 'Tools', create: 'Create', save: 'Save', delRoom: 'Delete room', sure: 'Sure? Press again',
  bothReq: 'Fill in both languages.', editRole: 'Edit role', agentsN: n => `${n} agents`, noAgentsYet: 'No agents yet.', slugErr: 'The name must be lowercase letters, digits and dashes.',
  existsErr: 'An agent with that name already exists.', createErr: 'Could not save', pickPlace: 'Agent room',
  recommended: 'recommended', modelSaved: 'Model updated. Applies to new runs.',
  sessionT: 'Followed session', sessionHint: 'The office counts only the work and tokens of the session you pick. Other Claude sessions on this machine are not counted.',
  readOnlyAgent: 'This agent comes from a folder you cannot edit here; its skills and model cannot be changed from the office.', emptyHint: 'No agents yet. Put an agent file in ~/.claude/agents, or create one in ⚙ Settings → Rooms.',
  setupT: 'Setup', setupRun: 'Set up rooms', setupHint: 'Rooms are built for the agents of the packs you tick. This replaces the current rooms.', packNew: 'new',
  setupBanner: n => `${n} agent pack${n === 1 ? '' : 's'} found.`, setupOpen: 'Open setup', setupSkip: 'Not now', setupDone: 'Rooms are set up.',
  foldersT: 'Agent folders', foldersAdd: 'Add', folderPh: 'C:\\path\\to\\folder', foldersHint: 'Add a folder that holds agent files (a project, a plugin or an agent template). Its agents and skills are found on their own.', folderErr: 'That is not a folder.',
  skinsT: 'Characters', skinAll: 'All agents', skinCeo: 'CEO', skinLook: 'Look', skinAuto: 'Automatic', skinsHint: 'One choice changes every agent; you can also pick one agent on its card. Character packs load from ~/.claude/agentarium/skins/.',
  heavy: 'big', approxTok: n => `~${n} tokens`, noEdit: 'The studio plugin is not in an editable folder.', skillErr: 'Could not update the skill', noMatch: 'No matching skill.',
  noSkills: "This agent has no skills of its own; it uses the studio's shared skills.", askNoCwd: 'Open a Claude Code session in your project first…', ask: 'Send',
  leadBusy: 'The CEO is working…', emptyReply: '(empty reply)', close: 'Close',
  sleepingTag: tok => `sleeping · ${tok} tokens`, workingTag: 'working',
  noServer: 'Could not reach the server.', httpErr: c => `Error ${c}`,
  authErr: 'The claude command line is not signed in. Run `claude auth login` in a terminal, then try again.',
  noCwd: 'Open a Claude Code session in your project first.', tooMany: 'Too many tasks running; wait for one to finish.',
  restarted: 'The server restarted during the task.',
  rooms: { lobi: 'Lobby', yonetim: 'Management', tasarim: 'Design', yazilim: 'Engineering', sanat: 'Art', ses: 'Audio', anlati: 'Narrative', kalite: 'QA', yayin: 'Release', diger: 'Other' },
  screen: { title: 'STUDIO STATUS', working: 'working', sleeping: 'sleeping', tokens: 'tokens today', cost: 'est. cost' },
  captions: {
    lead: ['Yes boss, handling it', 'On it, boss!', 'CEO reporting for duty'],
    work: ['Typing intensifies', 'On it, chief!', "Don't mind me, shipping"],
    idle: ['At your service, boss!', 'Oh, you called? I was dying to work!', 'Ready when you are, boss!'],
  },
}

const TABLES = { tr: TR, en: EN }

let lang = 'en'
try { const saved = localStorage.getItem(KEY); if (saved in TABLES) lang = saved } catch { /* storage blocked: stay on the default */ }

export const getLang = () => lang
export const locale = () => (lang === 'tr' ? 'tr-TR' : 'en-GB')
export const t = () => TABLES[lang]
export function setLang(next) {
  if (!(next in TABLES)) return
  lang = next
  try { localStorage.setItem(KEY, next) } catch { /* not remembered, still applied */ }
}

/** Fills the page's static texts: data-i18n (text), data-i18n-ph (placeholder), data-i18n-title (tooltip). */
export function applyStatic() {
  const tx = t()
  document.documentElement.lang = lang
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = tx[el.dataset.i18n]
  for (const el of document.querySelectorAll('[data-i18n-ph]')) el.placeholder = tx[el.dataset.i18nPh]
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = tx[el.dataset.i18nTitle]
}

/** An agent's role text: Turkish from our table when that language is on, else what the agent file says. */
export const roleText = (key, fallback) => (lang === 'tr' ? TR_ROLES[key] : undefined) ?? fallback
export const skillText = (name, fallback) => (lang === 'tr' ? TR_SKILLS[name] : undefined) ?? fallback
export const toolText = name => TOOLS[name]?.[lang === 'tr' ? 'tr' : 'en'] ?? ''
