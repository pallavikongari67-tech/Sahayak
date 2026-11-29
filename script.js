const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inr = n => '₹' + n.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2});
const KEY = 'sahayak-tx';
let mem = [], pending = null, heardText = '';

function load(){ try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch(e){ return mem; } }
function store(a){ mem = a; try { localStorage.setItem(KEY, JSON.stringify(a)); } catch(e){} }

function parseAmount(t){
  let m = t.match(/(?:\bfor|\bat|₹|\brs\.?)\s*(\d+(?:\.\d+)?)/i) || t.match(/(\d+(?:\.\d+)?)\s*(?:rupees?|rs\b)/i);
  if(m) return parseFloat(m[1]);
  const all = t.match(/\d+(?:\.\d+)?/g);
  if(all) return parseFloat(all[all.length-1]);
  const w = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,hundred:100};
  for(const k in w){ if(new RegExp('\\b'+k+'\\b','i').test(t)) return w[k]; }
  return null;
}

function parseTx(text){
  const t = text.trim(), low = t.toLowerCase();
  const kind = ['spent','expense','paid','cost','ఖర్చు','खर्च'].some(x => low.includes(x)) ? 'expense' : 'sale';
  const amount = parseAmount(t);
  if(amount === null) return {error:'Couldn’t find an amount. Say or type a number, for example “80 rupees”.'};
  let desc = 'General item';
  const pats = [
    /(?:sold|sale of)\s+(.+?)\s+(?:for|at)\s+(?:₹|rs\.?\s*)?\d/i,
    /(?:bought|purchased)\s+(.+?)\s+(?:for|at)\s+(?:₹|rs\.?\s*)?\d/i,
    /(?:spent|paid)\s+(?:₹|rs\.?\s*)?\d+(?:\.\d+)?\s+(?:on|for)\s+(.+)/i
  ];
  for(const p of pats){ const m = t.match(p); if(m){ desc = m[1].trim().replace(/^[ .]+|[ .]+$/g,''); break; } }
  if(desc === 'General item'){
    const skip = new Set(['today','i','sold','for','rupees','rupee','rs','spent','paid','on','the','a','an']);
    const c = t.split(/\s+/).map(w=>w.replace(/[.,]/g,'')).filter(w => w && !skip.has(w.toLowerCase()) && !/^₹?\d+(\.\d+)?$/.test(w));
    if(c.length) desc = c.slice(0,4).join(' ');
  }
  return {kind, amount, desc, raw:t};
}

function render(){
  const all = load(), today = new Date().toDateString();
  let s = 0, e = 0;
  all.forEach(x => { if(new Date(x.t).toDateString() === today){ x.kind === 'sale' ? s += x.amount : e += x.amount; } });
  $('sales').textContent = inr(s); $('exps').textContent = inr(e); $('bal').textContent = inr(s - e);
  const list = $('list');
  if(!all.length){ list.innerHTML = '<div class="empty"><b>Nothing recorded yet</b>Try saying “Today I sold 2 kilos of tomatoes for 80 rupees.”</div>'; return; }
  list.innerHTML = all.slice(0,10).map(x => {
    const sg = x.kind === 'sale' ? '+' : '−', d = new Date(x.t);
    return `<div class="tx"><div class="ic ${x.kind}">${sg}</div><div class="d"><b>${esc(x.desc)}</b><span>${d.toLocaleString('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})} · ${x.kind === 'sale' ? 'Sale' : 'Expense'}</span></div><div class="m ${x.kind}">${sg} ${inr(x.amount)}</div></div>`;
  }).join('');
}

// Speech recognition
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, live = false;
const mic = $('mic');
if(!SR){
  mic.disabled = true;
  $('miclabel').textContent = 'Voice not supported here';
  $('msg').textContent = 'Your browser can’t record speech. Type your transaction instead.';
}
mic.addEventListener('click', async () => {
  if(!SR) return;
  if(live){ rec && rec.stop(); return; }
  const say = t => { $('msg').style.color = ''; $('msg').textContent = t; };
  say('Checking microphone…');

  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio:true});
    stream.getTracks().forEach(t => t.stop());
  } catch(e){
    say('Chrome cannot use your microphone (' + e.name + '). Click the lock icon, set Microphone to Allow, and close Zoom, Teams or Meet if they are open.');
    return;
  }

  let gotResult = false, gotError = false;
  rec = new SR();
  rec.lang = $('lang').value;
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onstart = () => { live = true; mic.classList.add('live'); $('miclabel').textContent = 'Listening… tap to stop'; say('Mic is on. Speak now.'); };
  rec.onspeechstart = () => say('Hearing you…');
  rec.onresult = ev => {
    gotResult = true;
    heardText = ev.results[0][0].transcript;
    $('heard').innerHTML = '<b>Heard:</b> ' + esc(heardText);
    $('heard').classList.remove('hide');
    $('typed').value = '';
    review();
  };
  rec.onerror = ev => {
    gotError = true;
    const reasons = {
      'no-speech': 'No voice detected. Speak louder, right after “Mic is on”.',
      'audio-capture': 'No working microphone found. Check Windows Sound settings.',
      'network': 'Speech service unreachable. Check your internet or turn off VPN.',
      'not-allowed': 'Microphone blocked. Allow it from the lock icon, then reload.',
      'service-not-allowed': 'Chrome speech service is blocked. Allow Microphone and reload.',
      'language-not-supported': 'This language isn’t supported. Try English (India).'
    };
    say(reasons[ev.error] || ('Speech error: ' + ev.error));
  };
  rec.onend = () => {
    live = false; mic.classList.remove('live'); $('miclabel').textContent = 'Start speaking';
    if(!gotResult && !gotError) say('Nothing was heard. Check your microphone level in Windows and try again.');
  };
  try { rec.start(); } catch(e){ say('Couldn’t start: ' + e.message); }
});

function review(){
  const text = $('typed').value.trim() || heardText;
  if(!text){ $('msg').textContent = 'Speak or type a transaction first.'; return; }
  const p = parseTx(text);
  if(p.error){ $('msg').textContent = p.error; return; }
  $('msg').textContent = ''; pending = p;
  const sg = p.kind === 'sale' ? '+' : '−';
  $('confirmBox').innerHTML = `<div class="confirm ${p.kind}"><div class="k">${p.kind === 'sale' ? 'Sale' : 'Expense'}</div><div class="a">${sg} ${inr(p.amount)}</div><div style="font-weight:600">${esc(p.desc)}</div><div class="r">You said: “${esc(p.raw)}”</div></div>`;
  $('confirmCard').classList.remove('hide');
  $('confirmCard').scrollIntoView({behavior:'smooth', block:'nearest'});
}

$('review').addEventListener('click', review);
$('discard').addEventListener('click', () => { pending = null; $('confirmCard').classList.add('hide'); });
$('save').addEventListener('click', () => {
  if(!pending) return;
  const all = load();
  all.unshift({kind:pending.kind, desc:pending.desc, amount:pending.amount, raw:pending.raw, t:Date.now()});
  store(all); pending = null; heardText = ''; $('typed').value = ''; $('heard').classList.add('hide');
  $('confirmCard').classList.add('hide');
  $('msg').style.color = 'var(--sale)'; $('msg').textContent = 'Saved.';
  setTimeout(() => { $('msg').textContent = ''; $('msg').style.color = ''; }, 2500);
  render();
});
render();