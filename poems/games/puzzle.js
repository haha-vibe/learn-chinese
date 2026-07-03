/* poems/games/puzzle.js — 🧩 补全诗句 (multiple-choice fill-in puzzle).
 *
 * Plug-in game for poems.html (see DESIGN.md in this folder for the host
 * contract and this game's full design). Self-contained: injects its own CSS
 * (pz- prefix) and synthesizes its sounds with WebAudio (no media files, so
 * no CSP media-src changes needed).
 *
 * Rules recap: every 汉字 of the poem becomes an empty slot; a shuffled pool
 * of single-char and 2-char-word tiles (about half distractors: homophones,
 * look-alikes, partial-word traps, chars/words from other poems — 弱字 from
 * the 认汉字 app are preferred when available) must be placed back. Click a
 * tile -> flies to a random free slot; drag to move/swap; double-click (or
 * drag to pool) sends a char back. Tapping any slot that shows a 汉字
 * (placed, locked, hinted or revealed) speaks it via ctx.speak; pool tiles
 * are deliberately silent (hearing a candidate would leak its reading).
 *
 * Companion: the host's buddy (ctx.companion) cheers on locked lines / wins,
 * worries on wrong lines / fail, and its paid hint (companionHint, via
 * onHint) reveals the first empty slot without costing a heart — the host
 * charges 1 ⭐ instead.
 *
 * Checking: 5 hearts. Every press of 检查 costs one heart; fully-correct
 * lines lock green (bounce + TTS reads the line), wrong lines shake. If a
 * check produces NO newly completed line, it doubles as a hint: the first
 * empty slot is revealed in grey ("given", not the student's), the matching
 * tile stays in the pool. Hearts gone before the stage is done -> fail ->
 * 查看答案 reveals the answer (green outline where the student was right,
 * plain correct chars elsewhere, grey where hinted).
 *
 * Poems longer than a 绝句 (28 chars / 4 lines) are split into stages (关);
 * each stage has its own pool and 5 hearts. Stars: 3 = won in one check,
 * 2 = within 3, 1 = any win; a multi-stage game scores the minimum across
 * stages. Wins are reported to the host (ctx.recordWin) for the star badges
 * and the 印章 stamp collection.
 */
(function(){
"use strict";

/* ============================ helpers ============================ */
const isHan=c=>/[一-鿿]/.test(c);
/* toneless pinyin: é->e, ǖ->u … good enough for homophone matching */
const normPy=s=>(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z]/g,"");
function shuffle(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); const t=a[i]; a[i]=a[j]; a[j]=t; } return a; }
const pick=a=>a[Math.floor(Math.random()*a.length)];

/* 形近字 confusable groups (curated, primary-school oriented) */
const CONFUSABLES=[
  "人入","己已","未末","土士","日曰目","天夭","大太犬","乌鸟","白百自",
  "千干于","牛午","少小","风凤","广厂","晴睛清情请","喝渴","密蜜","幸辛",
  "候侯","儿几","买卖","问间闻","望忘","静净","在再","坐座","圆园",
  "峰蜂锋","低底","鸣呜","洒酒","拂佛","桃挑","村材","住往","王玉","主注","山出"
];

/* 弱字 from the 认汉字 app (same-origin localStorage["students"]): chars any
   student answered wrong (negative mastery count in practice or quiz). Used
   as PREFERRED distractors — the puzzle quietly re-tests what's weak. */
function weakChars(){
  const out=new Set();
  try{
    const students=JSON.parse(localStorage.getItem("students")||"{}");
    for(const name in students){
      const m=(students[name]&&students[name].mastery)||{};
      for(const ch in m){
        const v=m[ch]||{};
        if((v.p|0)<0||(v.t|0)<0) out.add(ch);
      }
    }
  }catch(e){}
  return out;
}

/* ============================ sounds ============================ */
let AC=null;
function audioCtx(){
  if(!AC){ try{ AC=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ AC=null; } }
  if(AC && AC.state==="suspended"){ try{ AC.resume(); }catch(e){} }
  return AC;
}
function note(freq,delay,dur,vol){
  const a=audioCtx(); if(!a) return;
  try{
    const o=a.createOscillator(), g=a.createGain();
    o.type="triangle"; o.frequency.value=freq;
    o.connect(g); g.connect(a.destination);
    const t0=a.currentTime+delay;
    g.gain.setValueAtTime(0.0001,t0);
    g.gain.linearRampToValueAtTime(vol,t0+0.02);
    g.gain.exponentialRampToValueAtTime(0.0001,t0+dur);
    o.start(t0); o.stop(t0+dur+0.05);
  }catch(e){}
}
function sndHappy(){ [523.25,659.25,783.99].forEach((f,i)=>note(f,i*0.09,0.3,0.15)); }
function sndStage(){ [523.25,659.25,783.99,1046.5].forEach((f,i)=>note(f,i*0.11,0.3,0.15)); }
function sndWin(){ [523.25,659.25,783.99,1046.5,783.99,1046.5].forEach((f,i)=>note(f,i*0.13,0.34,0.16)); }
function sndWrong(){ note(196,0,0.16,0.07); note(164.81,0.13,0.22,0.07); }
function sndFail(){ [392,329.63,261.63].forEach((f,i)=>note(f,i*0.16,0.3,0.1)); }
function sndNo(){ note(220,0,0.1,0.05); }
function sndHint(){ note(880,0,0.12,0.08); note(1174.66,0.11,0.18,0.08); }
/* placement pop, pitch rising as the target line fills up */
const POP_SCALE=[523.25,587.33,659.25,783.99,880,1046.5];
function sndPop(frac){
  const i=Math.max(0,Math.min(POP_SCALE.length-1,Math.floor(frac*POP_SCALE.length)));
  note(POP_SCALE[i],0,0.09,0.06);
}

/* ============================ styles ============================ */
const KAI='"Kaiti SC","STKaiti","KaiTi","楷体",serif';
const STYLE_ID="pz-style";
const CSS=`
.pz-body{margin:18px auto 4px;font-size:30px;max-width:100%;overflow-x:auto}
.pz-line{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px;padding:6px 4px;border-radius:12px;transition:opacity .25s}
.pz-line.ok{background:rgba(47,158,68,.08)}
.pz-line.pz-inactive{opacity:.3;pointer-events:none}
.pz-punct{font-family:${KAI};color:#9c917f;line-height:1.2}
.pz-slot{width:1.35em;height:1.35em;border:2px dashed #d8cbb0;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;font-family:${KAI};line-height:1;background:rgba(255,255,255,.5);user-select:none;-webkit-user-select:none}
.pz-slot.filled{border:2px solid #c9b99a;background:#fff;cursor:grab;touch-action:none}
.pz-slot.locked{border-color:var(--good);color:#1e7d34;background:rgba(47,158,68,.06);cursor:pointer}
.pz-slot.pz-hint{border:2px solid #cfc4ab;background:#f1e9d8;color:#9a8f7c;cursor:pointer}
.pz-slot.hover{border-color:var(--accent);background:rgba(240,168,104,.25)}
.pz-slot.dragging{opacity:.35}
.pz-slot.rev-ok{border:2px solid var(--good);background:none;cursor:pointer}
.pz-slot.rev-fill{border-color:transparent;background:none;cursor:pointer}
@keyframes pzshake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(7px)}60%{transform:translateX(-5px)}80%{transform:translateX(5px)}}
.pz-line.shake{animation:pzshake .45s}
.pz-tile.shake{animation:pzshake .35s}
@keyframes pzbounce{0%{transform:none}35%{transform:translateY(-9px) scale(1.1)}70%{transform:translateY(2px)}100%{transform:none}}
.pz-slot.pz-bounce{animation:pzbounce .6s both}
.pz-bar{display:flex;align-items:center;gap:14px;justify-content:center;margin:14px 0 2px;flex-wrap:wrap}
.pz-hearts{font-size:19px;letter-spacing:2px;user-select:none}
.pz-hearts .ph{display:inline-block}
@keyframes pzbreak{0%{transform:scale(1)}30%{transform:scale(1.55) rotate(-14deg)}100%{transform:scale(1)}}
.pz-hearts .ph.breaking{animation:pzbreak .8s}
.pz-stagechip{background:var(--line);color:#6f6757;border-radius:999px;padding:3px 12px;font-size:13px}
.pz-check{background:var(--accent);color:#fff;border-color:var(--accent);font-size:16px;padding:9px 22px}
.pz-check:disabled{opacity:.4;cursor:default}
.pz-msg{color:var(--accent2);font-size:14px;min-height:1.4em;text-align:center;flex-basis:100%}
.pz-pool-wrap{max-width:760px;margin:8px auto 0}
.pz-pool-label{color:var(--muted);font-size:12.5px;text-align:center;margin:0 0 8px}
.pz-pool{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;padding:14px;border:1px dashed var(--line);border-radius:16px;background:var(--card);min-height:64px;transition:border-color .15s}
.pz-pool-wrap.hover .pz-pool{border-color:var(--accent);background:rgba(240,168,104,.08)}
.pz-tile{font-family:${KAI};font-size:24px;line-height:1;border:1px solid var(--line);background:var(--bg);border-radius:10px;padding:9px 12px;cursor:pointer;box-shadow:var(--shadow);user-select:none;-webkit-user-select:none;touch-action:none;letter-spacing:2px}
.pz-tile:hover{border-color:var(--ring)}
@keyframes pzpop{0%{transform:scale(.4)}70%{transform:scale(1.12)}100%{transform:scale(1)}}
.pz-tile.pop{animation:pzpop .25s}
.pz-fly{position:fixed;z-index:120;display:flex;align-items:center;justify-content:center;pointer-events:none;margin:0;transition:left .3s cubic-bezier(.25,.7,.3,1),top .3s cubic-bezier(.25,.7,.3,1),width .3s,height .3s}
.pz-ghost{position:fixed;z-index:120;pointer-events:none;opacity:.9;transform:translate(-50%,-55%);margin:0}
.pz-banner{margin:14px auto 2px;text-align:center;display:none}
.pz-banner.show{display:block}
.pz-banner .pz-btitle{font-size:21px;font-weight:700;margin:0 0 6px}
.pz-banner .pz-bstars{font-size:26px;letter-spacing:3px;margin:0 0 10px}
.pz-banner .btn{margin:4px 5px}
.pz-conf{position:fixed;top:-16px;z-index:130;pointer-events:none;animation:pzfall linear forwards}
@keyframes pzfall{to{transform:translateY(105vh) rotate(720deg);opacity:.65}}
@media(max-width:520px){.pz-body{font-size:24px}.pz-tile{font-size:20px}}
`;
function injectCss(){
  if(document.getElementById(STYLE_ID)) return;
  const s=document.createElement("style"); s.id=STYLE_ID; s.textContent=CSS;
  document.head.appendChild(s);
}

/* ============================ game ============================ */
const MAX_CHECKS=5;
const STAGE_MAX_CHARS=28;   // a 绝句 (4×7) fits in one stage
const STAGE_MAX_LINES=4;

function PuzzleGame(ctx){
  this.ctx=ctx;
  this.poem=ctx.poem;
  this.el=ctx.el;
  this.gen=0;          // bumped on rebuild/stage change: cancels stale timers
  this.dead=false;
  this._endDrag=null;  // active drag's cleanup fn
  /* the host's companion buddy: feed it a ⭐ and it reveals one slot */
  if(ctx.companion) ctx.companion.onHint(()=>this.companionHint());
  /* stage plan: consecutive lines, ≤28 chars & ≤4 lines each; tiny tail merged */
  const stages=[]; let cur=[], chars=0;
  this.poem.lines.forEach((ln,li)=>{
    const n=[...ln.text].filter(isHan).length;
    if(cur.length&&(chars+n>STAGE_MAX_CHARS||cur.length>=STAGE_MAX_LINES)){ stages.push(cur); cur=[]; chars=0; }
    cur.push(li); chars+=n;
  });
  if(cur.length) stages.push(cur);
  if(stages.length>1){
    const last=stages[stages.length-1];
    const lastChars=last.reduce((n,li)=>n+[...this.poem.lines[li].text].filter(isHan).length,0);
    if(lastChars<12){ stages[stages.length-2]=stages[stages.length-2].concat(last); stages.pop(); }
  }
  this.stages=stages;
}

PuzzleGame.prototype={

build(fromStage){
  const el=this.el, poem=this.poem, root=this.ctx.root;
  fromStage=fromStage|0;
  this.gen++;
  if(fromStage===0) this.stageStars=[];
  this.weak=weakChars();
  this._slotByEl=new Map();
  root.innerHTML="";

  /* toolbar */
  const tb=el("div","toolbar");
  const back=el("button","btn","← 返回诗歌");
  back.onclick=()=>this.ctx.exit();
  tb.appendChild(back);
  tb.appendChild(el("span","spacer"));
  const again=el("button","btn","🔁 重新开始");
  again.title="重新洗牌，从头开始";
  again.onclick=()=>this.build(0);
  tb.appendChild(again);
  root.appendChild(tb);

  /* poem card with empty slots */
  const card=el("div","poem-card");
  card.appendChild(el("div","ptitle",poem.title));   // the game icon lives on the companion's intro bubble, not here
  card.appendChild(el("div","pauthor",(poem.dynasty?("〔"+poem.dynasty+"〕 "):"")+poem.author));
  const body=el("div","pz-body");
  this.lines=[];
  poem.lines.forEach((ln,li)=>{
    const lineEl=el("div","pz-line");
    const slots=[];
    for(const ch of ln.text){
      if(isHan(ch)){
        const s={ch, cur:null, locked:false, hinted:false, lineIdx:li, idx:slots.length, el:el("span","pz-slot")};
        this.wireSlot(s);
        this._slotByEl.set(s.el,s);
        slots.push(s);
        lineEl.appendChild(s.el);
      }else{
        lineEl.appendChild(el("span","pz-punct",ch));
      }
    }
    this.lines.push({el:lineEl, slots, locked:false, li, text:ln.text});
    body.appendChild(lineEl);
  });
  card.appendChild(body);
  this.banner=el("div","pz-banner");
  card.appendChild(this.banner);
  root.appendChild(card);

  /* bar: hearts + check + stage chip + message */
  const bar=el("div","pz-bar");
  this.heartsEl=el("span","pz-hearts");
  bar.appendChild(this.heartsEl);
  this.checkBtn=el("button","btn pz-check","✓ 检查");
  this.checkBtn.title="有新完成的行：不消耗红心；没有：消耗一颗红心，并送你一个字作提示";
  this.checkBtn.onclick=()=>this.check();
  bar.appendChild(this.checkBtn);
  this.stageChip=el("span","pz-stagechip");
  if(this.stages.length<2) this.stageChip.style.display="none";
  bar.appendChild(this.stageChip);
  this.msgEl=el("div","pz-msg");
  bar.appendChild(this.msgEl);
  root.appendChild(bar);

  /* tile pool */
  this.poolWrap=el("div","pz-pool-wrap");
  this.poolWrap.appendChild(el("div","pz-pool-label","点击卡片放入空格 · 拖动可移动或交换 · 双击送回 · 点格子里的字可听读音"));
  this.poolEl=el("div","pz-pool");
  this.poolWrap.appendChild(this.poolEl);
  root.appendChild(this.poolWrap);

  /* stages completed in an earlier run of this build (retry of a later stage):
     show them solved & locked */
  for(let si=0;si<fromStage;si++){
    for(const li of this.stages[si]){
      const L=this.lines[li];
      L.locked=true;
      L.el.classList.add("ok");
      for(const s of L.slots){ s.cur=s.ch; s.locked=true; s.el.textContent=s.ch; s.el.classList.add("locked"); }
    }
    if(this.stageStars[si]==null) this.stageStars[si]=1;
  }
  this.startStage(fromStage);
},

startStage(i){
  this.gen++;
  this.stageIdx=i;
  this.activeSet=new Set(this.stages[i]);
  this.checksLeft=MAX_CHECKS;
  this.frozen=false;
  this.lines.forEach((L,li)=>{
    if(this.activeSet.has(li)){
      L.locked=false;
      L.el.classList.remove("pz-inactive","ok","shake");
      L.el.classList.add("pz-active");
      for(const s of L.slots){
        s.cur=null; s.locked=false; s.hinted=false;
        s.el.className="pz-slot"; s.el.textContent="";
      }
    }else if(!L.locked){                     // future stage: dimmed, inert
      L.el.classList.remove("pz-active");
      L.el.classList.add("pz-inactive");
    }else{                                    // completed stage: stays solved
      L.el.classList.remove("pz-active","pz-inactive");
    }
  });
  this.poolWrap.style.display="";
  this.checkBtn.style.display="";
  this.poolEl.innerHTML="";
  for(const text of this.generateTiles(this.stages[i])) this.addPoolTile(text,false);
  this.banner.classList.remove("show");
  this.message("");
  this.stageChip.textContent="第 "+(i+1)+" / "+this.stages.length+" 关";
  this.updateBar();
},

/* ---------- tile generation (current stage only) ---------- */
generateTiles(lineIdxs){
  /* correct tiles: random partition of each line into singles + adjacent pairs */
  const correct=[];
  for(const li of lineIdxs){
    const L=this.lines[li];
    let i=0;
    while(i<L.slots.length){
      if(i+1<L.slots.length && Math.random()<0.35){ correct.push(L.slots[i].ch+L.slots[i+1].ch); i+=2; }
      else{ correct.push(L.slots[i].ch); i++; }
    }
  }
  const need=Math.min(Math.max(correct.length,6),18);
  return shuffle(correct.concat(this.buildDistractors(need,lineIdxs)));
},

buildDistractors(need,lineIdxs){
  const stageChars=new Set();
  const bigrams=new Set();
  for(const li of lineIdxs){
    const L=this.lines[li];
    for(const s of L.slots) stageChars.add(s.ch);
    for(let i=0;i<L.slots.length-1;i++) bigrams.add(L.slots[i].ch+L.slots[i+1].ch);
  }
  /* per-char pinyin of this poem + global material from all loaded poems.
     Chars from OTHER stages of this poem are fair game as distractors. */
  const pyOf={};
  for(const c of this.poem.chars||[]) pyOf[c.char]=normPy(c.pinyin);
  const homo={};          // toneless pinyin -> Set(chars) across all poems
  const allChars=new Set();
  const otherBigrams=[];  // real adjacent pairs from other poems
  for(const p of this.ctx.poems){
    for(const c of p.chars||[]){
      const k=normPy(c.pinyin); if(!k||!isHan(c.char)) continue;
      (homo[k]||(homo[k]=new Set())).add(c.char);
      allChars.add(c.char);
    }
    if(p.id===this.poem.id) continue;
    for(const ln of p.lines||[]){
      const t=ln.text;
      for(let i=0;i<t.length-1;i++) if(isHan(t[i])&&isHan(t[i+1])) otherBigrams.push(t[i]+t[i+1]);
    }
  }
  const weak=this.weak;
  /* prefer 弱字 among equally-valid candidates */
  const pickPref=cands=>{
    if(!cands.length) return null;
    const w=cands.filter(c=>weak.has(c));
    return w.length?pick(w):pick(cands);
  };
  const foreignAll=[...allChars].filter(c=>!stageChars.has(c));
  const foreignWeak=shuffle(foreignAll.filter(c=>weak.has(c)));
  const foreign=shuffle(foreignAll);
  const used=new Set(), out=[];
  const add=t=>{ if(!t||used.has(t)) return false; used.add(t); out.push(t); return true; };
  const homoCand=ch=>{
    const k=pyOf[ch]; if(!k||!homo[k]) return null;
    return pickPref([...homo[k]].filter(c=>c!==ch&&!stageChars.has(c)));
  };
  const confCand=ch=>{
    for(const g of CONFUSABLES){
      if(g.indexOf(ch)>=0){
        const cands=[...g].filter(c=>c!==ch&&!stageChars.has(c));
        if(cands.length) return pickPref(cands);
      }
    }
    return null;
  };
  const answerChars=shuffle([...stageChars]);

  /* 1. 同音/近音字 (~30%) */
  let q=Math.ceil(need*0.3);
  for(const ch of answerChars){ if(q<=0) break; const c=homoCand(ch); if(c&&add(c)) q--; }
  /* 2. 形近字 (~15%) */
  q=Math.ceil(need*0.15);
  for(const ch of answerChars){ if(q<=0) break; const c=confCand(ch); if(c&&add(c)) q--; }
  /* 3. 半对词 traps: real poem pair with one char swapped for a wrong one —
     the word looks tempting but plants one wrong char; the single tiles are
     the right choice */
  q=Math.ceil(need*0.25);
  for(const bg of shuffle([...bigrams])){
    if(q<=0) break;
    const swapSecond=Math.random()<0.5;
    const kept=swapSecond?bg[0]:bg[1], replaced=swapSecond?bg[1]:bg[0];
    const c=homoCand(replaced)||confCand(replaced)||(foreign.length?pick(foreign):null);
    if(!c) continue;
    const w=swapSecond?(kept+c):(c+kept);
    if(bigrams.has(w)) continue;
    if(add(w)) q--;
  }
  /* 4. 无关字/词 — 弱字 first, then chars & real pairs from other poems */
  for(const c of foreignWeak){ if(out.length>=need) break; add(c); }
  let guard=0;
  while(out.length<need && guard++<600){
    if(Math.random()<0.45 && otherBigrams.length){
      const w=pick(otherBigrams);
      if(stageChars.has(w[0])||stageChars.has(w[1])) continue;
      add(w);
    }else if(foreign.length){
      add(pick(foreign));
    }else break;
  }
  return out;
},

/* ---------- pool ---------- */
addPoolTile(text,pop){
  const tile={text, gone:false, el:this.el("span","pz-tile"+(pop?" pop":""),text)};
  this.wireTile(tile);
  this.poolEl.appendChild(tile.el);
  return tile;
},
consumeTile(tile){ tile.gone=true; tile.el.remove(); },

/* ---------- slot state ---------- */
setSlot(slot,ch){
  slot.cur=ch;
  slot.el.textContent=ch||"";
  slot.el.classList.toggle("filled",!!ch);
  if(ch) sndPop(this.lineFillFrac(slot.lineIdx));
},
lineFillFrac(li){
  const L=this.lines[li];
  return L.slots.filter(s=>s.cur).length/L.slots.length;
},
canUse(slot){ return slot&&this.activeSet.has(slot.lineIdx)&&!slot.locked; },
freeSlots(){
  const out=[];
  for(const li of this.stages[this.stageIdx])
    for(const s of this.lines[li].slots) if(!s.cur&&!s.locked) out.push(s);
  return out;
},
freePairs(){
  const out=[];
  for(const li of this.stages[this.stageIdx]){
    const slots=this.lines[li].slots;
    for(let i=0;i<slots.length-1;i++){
      const a=slots[i], b=slots[i+1];
      if(!a.cur&&!a.locked&&!b.cur&&!b.locked) out.push([a,b]);
    }
  }
  return out;
},
pairAt(slot){
  if(!this.canUse(slot)) return null;
  const L=this.lines[slot.lineIdx];
  const b=L.slots[slot.idx+1];
  if(!b) return null;
  if(slot.cur||b.cur||b.locked) return null;
  return [slot,b];
},
firstEmptySlot(){
  for(const li of this.stages[this.stageIdx])
    for(const s of this.lines[li].slots) if(!s.cur&&!s.locked) return s;
  return null;
},

/* ---------- click-to-fly ---------- */
flyTileToSlots(tile){
  let targets;
  if(tile.text.length===1){
    const free=this.freeSlots();
    if(!free.length){ this.shakeEl(tile.el); this.message("没有空格了，先把不要的字送回来"); sndNo(); return; }
    targets=[pick(free)];
  }else{
    const pairs=this.freePairs();
    if(!pairs.length){ this.shakeEl(tile.el); this.message("没有相邻的两个空格放这个词"); sndNo(); return; }
    targets=pick(pairs);
  }
  /* commit the data immediately (so a second click can't grab the same slot),
     but fill the visuals when the flying clone lands */
  for(let i=0;i<targets.length;i++) targets[i].cur=tile.text[i];
  const gen=this.gen;
  this.animateFly(tile.el.getBoundingClientRect(),targets.map(s=>s.el),tile.text,()=>{
    if(this.dead||gen!==this.gen) return;
    for(let i=0;i<targets.length;i++) this.setSlot(targets[i],tile.text[i]);
  });
  this.consumeTile(tile);
},
animateFly(fromRect,toEls,text,commit){
  const rects=toEls.map(e=>e.getBoundingClientRect());
  const left=Math.min(...rects.map(r=>r.left)), top=Math.min(...rects.map(r=>r.top));
  const right=Math.max(...rects.map(r=>r.right)), bottom=Math.max(...rects.map(r=>r.bottom));
  const c=document.createElement("span");
  c.className="pz-tile pz-fly"; c.textContent=text;
  c.style.left=fromRect.left+"px"; c.style.top=fromRect.top+"px";
  c.style.width=fromRect.width+"px"; c.style.height=fromRect.height+"px";
  c.style.boxSizing="border-box"; c.style.padding="0";
  document.body.appendChild(c);
  c.getBoundingClientRect();  // force layout so the transition runs
  c.style.left=left+"px"; c.style.top=top+"px";
  c.style.width=(right-left)+"px"; c.style.height=(bottom-top)+"px";
  setTimeout(()=>{ c.remove(); commit(); },310);
},
returnToPool(slot){
  const ch=slot.cur;
  if(!ch) return;
  const fromRect=slot.el.getBoundingClientRect();
  this.setSlot(slot,null);
  const tile=this.addPoolTile(ch,false);
  tile.el.style.visibility="hidden";
  const gen=this.gen;
  this.animateFly(fromRect,[tile.el],ch,()=>{
    if(this.dead||gen!==this.gen) return;
    tile.el.style.visibility="";
    tile.el.classList.add("pop");
  });
},

/* ---------- pointer interaction (click / drag / double-click) ---------- */
wireTile(tile){
  tile.el.addEventListener("pointerdown",e=>{
    if(this.frozen||tile.gone) return;
    e.preventDefault();
    this.beginPress(e,{kind:"tile",tile});
  });
},
wireSlot(slot){
  slot.el.addEventListener("pointerdown",e=>{
    if(this.frozen||slot.locked||!slot.cur||!this.activeSet.has(slot.lineIdx)) return;
    e.preventDefault();
    this.beginPress(e,{kind:"slot",slot});
  });
  /* tap a slot that shows a 汉字 -> sound it out (works for placed, locked,
     hinted and revealed chars alike; pool tiles stay silent — hearing a
     candidate would give the reading away for free). Uses textContent, not
     slot.cur, so post-fail revealed answers are speakable too. A click right
     after a drag is the drag's own tail — skip it. */
  slot.el.addEventListener("click",()=>{
    if(Date.now()-(this._dragEndAt||0)<400) return;
    const ch=slot.el.textContent;
    if(ch&&isHan(ch)) this.ctx.speak(ch);
  });
},
beginPress(e,src){
  if(this._endDrag) this._endDrag();
  const startX=e.clientX, startY=e.clientY;
  let dragging=false, ghost=null;
  const srcEl=src.kind==="tile"?src.tile.el:src.slot.el;
  const clearHover=()=>{
    document.querySelectorAll(".pz-slot.hover").forEach(el=>el.classList.remove("hover"));
    this.poolWrap.classList.remove("hover");
  };
  const dropTarget=ev=>{
    const t=document.elementFromPoint(ev.clientX,ev.clientY);
    if(!t||!t.closest) return {};
    const slotEl=t.closest(".pz-slot");
    if(slotEl) return {slot:this._slotByEl.get(slotEl)};
    if(t.closest(".pz-pool-wrap")) return {pool:true};
    return {};
  };
  const validTargets=target=>{
    /* returns the slot els to highlight, or null if the drop is invalid */
    if(!this.canUse(target)) return null;
    if(src.kind==="tile"){
      if(src.tile.text.length===2){
        const pair=this.pairAt(target);
        return pair?pair.map(s=>s.el):null;
      }
      return [target.el];
    }
    if(target===src.slot) return null;
    return [target.el];
  };
  const move=ev=>{
    if(!dragging){
      if(Math.hypot(ev.clientX-startX,ev.clientY-startY)<6) return;
      dragging=true;
      ghost=document.createElement("span");
      ghost.className="pz-tile pz-ghost";
      ghost.textContent=src.kind==="tile"?src.tile.text:src.slot.cur;
      document.body.appendChild(ghost);
      srcEl.classList.add("dragging");
    }
    ghost.style.left=ev.clientX+"px"; ghost.style.top=ev.clientY+"px";
    clearHover();
    const {slot,pool}=dropTarget(ev);
    if(pool&&src.kind==="slot"){ this.poolWrap.classList.add("hover"); return; }
    const els=validTargets(slot);
    if(els) els.forEach(el=>el.classList.add("hover"));
  };
  const finish=ev=>{
    end();
    if(!dragging){
      if(src.kind==="tile"){ this.flyTileToSlots(src.tile); return; }
      /* manual double-click detection (more reliable than dblclick across
         browsers/touch, since we preventDefault on pointerdown) */
      const now=Date.now();
      if(src.slot._lastTap && now-src.slot._lastTap<350){ src.slot._lastTap=0; this.returnToPool(src.slot); }
      else src.slot._lastTap=now;
      return;
    }
    this.resolveDrop(src,ev);
  };
  const end=()=>{
    document.removeEventListener("pointermove",move);
    document.removeEventListener("pointerup",finish);
    document.removeEventListener("pointercancel",cancel);
    if(ghost) ghost.remove();
    srcEl.classList.remove("dragging");
    clearHover();
    if(dragging) this._dragEndAt=Date.now();   // mute the click that trails a drag
    this._endDrag=null;
  };
  const cancel=()=>end();
  this._endDrag=end;
  document.addEventListener("pointermove",move);
  document.addEventListener("pointerup",finish);
  document.addEventListener("pointercancel",cancel);
},
resolveDrop(src,ev){
  if(this.frozen) return;
  const t=document.elementFromPoint(ev.clientX,ev.clientY);
  const slotEl=t&&t.closest?t.closest(".pz-slot"):null;
  const overPool=t&&t.closest?!!t.closest(".pz-pool-wrap"):false;
  const target=slotEl?this._slotByEl.get(slotEl):null;

  if(src.kind==="tile"){
    const tile=src.tile;
    if(!this.canUse(target)) return;           // invalid drop: stays in pool
    if(tile.text.length===2){
      const pair=this.pairAt(target);
      if(!pair){ this.shakeEl(tile.el); return; }
      this.setSlot(pair[0],tile.text[0]);
      this.setSlot(pair[1],tile.text[1]);
      this.consumeTile(tile);
    }else{
      if(target.cur) this.returnToPool(target); // replace: old char goes home
      this.setSlot(target,tile.text);
      this.consumeTile(tile);
    }
    return;
  }
  /* src.kind === "slot" */
  const from=src.slot;
  if(overPool&&!target){ this.returnToPool(from); return; }
  if(!this.canUse(target)||target===from) return;
  const tmp=target.cur;
  this.setSlot(target,from.cur);
  this.setSlot(from,tmp);                      // swap (tmp may be null = move)
},

/* ---------- checking (check button doubles as a hint) ---------- */
updateBar(){
  this.renderHearts(-1);
  this.checkBtn.disabled=this.frozen||this.checksLeft<=0;
},
renderHearts(breakingIdx){
  this.heartsEl.innerHTML="";
  for(let i=0;i<MAX_CHECKS;i++){
    const full=i<this.checksLeft;
    const breaking=i===breakingIdx;
    const h=this.el("span","ph"+(breaking?" breaking":""),breaking?"💔":(full?"❤️":"🖤"));
    this.heartsEl.appendChild(h);
  }
},
lockLine(L){
  L.locked=true;
  L.el.classList.add("ok");
  L.slots.forEach((s,i)=>{
    s.locked=true;
    if(!s.hinted) s.el.classList.add("locked");
    s.el.style.animationDelay=(i*60)+"ms";
    s.el.classList.add("pz-bounce");
  });
},
revealHint(slot){
  slot.cur=slot.ch;
  slot.locked=true;
  slot.hinted=true;
  slot.el.textContent=slot.ch;
  slot.el.classList.add("pz-hint");
},
/* paid hint from the companion (host charges a ⭐ only if this returns true):
   same gift as the heart-hint — reveal the first empty slot — but costs no
   heart. The gift may complete a line, and completing the last line ends the
   stage/game exactly like check() does. */
companionHint(){
  if(this.frozen) return false;
  const slot=this.firstEmptySlot();
  if(!slot) return false;                      // all slots filled: nothing to reveal
  const gen=this.gen;
  this.revealHint(slot);
  sndHint();
  const newly=[];
  const L=this.lines[slot.lineIdx];
  if(!L.locked&&L.slots.every(s=>s.cur)){
    if(L.slots.every(s=>s.cur===s.ch)){ this.lockLine(L); newly.push(L); }
    else this.shakeEl(L.el);
  }
  const allDone=this.stages[this.stageIdx].every(li=>this.lines[li].locked);
  if(newly.length){
    sndHappy();
    if(!allDone){
      const texts=newly.map(l=>l.text).join(" ");
      setTimeout(()=>{ if(!this.dead&&gen===this.gen) this.ctx.speak(texts); },450);
    }
  }
  this.message("伙伴送你一个字 💡");
  if(allDone){
    const stars=this.starsForHeartsLost(MAX_CHECKS-this.checksLeft);
    this.stageStars[this.stageIdx]=stars;
    if(this.stageIdx>=this.stages.length-1) this.gameWin(); else this.stageWin(stars);
  }
  return true;
},
check(){
  if(this.frozen||this.checksLeft<=0) return;
  const newly=[];
  let wrong=0;
  for(const li of this.stages[this.stageIdx]){
    const L=this.lines[li];
    if(L.locked) continue;
    if(!L.slots.every(s=>s.cur)) continue;     // incomplete line: skipped
    if(L.slots.every(s=>s.cur===s.ch)){ this.lockLine(L); newly.push(L); }
    else{ this.shakeEl(L.el); wrong++; }
  }
  const gen=this.gen;
  const progressed=newly.length>0;

  /* a check that locked a new line is FREE; a check with no progress costs a
     heart and doubles as a hint: reveal the first empty slot (grey, "given");
     its tile stays in the pool */
  let hinted=false;
  if(!progressed){
    this.checksLeft--;
    this.renderHearts(this.checksLeft);        // break the spent heart
    setTimeout(()=>{ if(!this.dead&&gen===this.gen) this.renderHearts(-1); },900);
    const slot=this.firstEmptySlot();
    if(slot){
      this.revealHint(slot);
      hinted=true;
      const L=this.lines[slot.lineIdx];        // the gift may complete a line
      if(!L.locked&&L.slots.every(s=>s.cur)){
        if(L.slots.every(s=>s.cur===s.ch)){ this.lockLine(L); newly.push(L); }
        else this.shakeEl(L.el);
      }
    }
  }

  const allDone=this.stages[this.stageIdx].every(li=>this.lines[li].locked);
  if(newly.length){
    sndHappy();
    /* read the solved lines aloud — but not on the stage/game-completing
       check: the celebration (fanfare, then the real recitation on a full
       win) owns the soundstage there, and a TTS line getting cut off by
       playAudio sounds like a glitch */
    if(!allDone){
      const texts=newly.map(L=>L.text).join(" ");
      setTimeout(()=>{ if(!this.dead&&gen===this.gen) this.ctx.speak(texts); },450);
    }
  }
  if(wrong) setTimeout(sndWrong,newly.length?350:150);
  if(hinted) sndHint();
  const comp=this.ctx.companion;
  if(comp){ if(newly.length) comp.cheer(); else if(wrong) comp.worry(); }

  const parts=[];
  if(progressed) parts.push("答对了 "+newly.length+" 行！❤️ 不消耗红心");
  else if(newly.length) parts.push("提示帮你完成了 "+newly.length+" 行！");
  if(wrong) parts.push(wrong+" 行还不对，再想想～");
  if(hinted) parts.push("送你一个字 💡");
  this.message(parts.join("　"));

  this.updateBar();
  if(allDone){
    const stars=this.starsForHeartsLost(MAX_CHECKS-this.checksLeft);
    this.stageStars[this.stageIdx]=stars;
    if(this.stageIdx>=this.stages.length-1) this.gameWin(); else this.stageWin(stars);
    return;
  }
  if(this.checksLeft<=0) this.fail();
},
/* stars per stage: 3 = no hearts lost, 2 = up to two, 1 = any win */
starsForHeartsLost(lost){ return lost<=0?3:(lost<=2?2:1); },

stageWin(stars){
  this.frozen=true;
  this.updateBar();
  sndStage();
  this.confetti(30);
  this.showBanner("✔ 第 "+(this.stageIdx+1)+" 关完成","⭐".repeat(stars),[
    ["下一关 →",()=>this.startStage(this.stageIdx+1)]
  ]);
},
gameWin(){
  this.frozen=true;
  this.updateBar();
  const stars=Math.max(1,Math.min(...this.stageStars.map(s=>s==null?1:s)));
  sndWin();
  this.confetti(90);
  if(this.ctx.companion) this.ctx.companion.cheer();
  try{ this.ctx.recordWin(stars); }catch(e){}
  const gen=this.gen;
  /* reward: the real recitation — only after the fanfare (~1.1s) has fully
     played out, so the two never talk over or cut each other off */
  setTimeout(()=>{ if(!this.dead&&gen===this.gen) this.ctx.playPoemAudio(); },1400);
  this.showBanner("🎉 全诗完成！印章已收入「印章」页","⭐".repeat(stars),[
    ["🔁 再玩一次",()=>this.build(0)],
    ["← 返回诗歌",()=>this.ctx.exit()]
  ]);
},
fail(){
  this.frozen=true;
  this.updateBar();
  sndFail();
  if(this.ctx.companion) this.ctx.companion.worry();
  this.message("");
  this.showBanner("😅 红心用完了","",[
    ["👀 查看答案",()=>this.reveal()]
  ]);
},
reveal(){
  for(const li of this.stages[this.stageIdx]){
    const L=this.lines[li];
    L.el.classList.remove("ok");
    for(const s of L.slots){
      if(s.hinted) continue;                   // hinted slots keep their grey
      const wasRight=s.cur===s.ch;
      s.el.classList.remove("filled","locked");
      s.el.textContent=s.ch;
      s.el.classList.add(wasRight?"rev-ok":"rev-fill");
    }
  }
  this.poolWrap.style.display="none";
  this.checkBtn.style.display="none";
  const retryLabel=this.stages.length>1?"🔁 重试本关":"🔁 再玩一次";
  const retry=this.stages.length>1?(()=>this.startStage(this.stageIdx)):(()=>this.build(0));
  this.showBanner("绿框是你自己填对的字，灰色是提示送的","",[
    [retryLabel,retry],
    ["← 返回诗歌",()=>this.ctx.exit()]
  ]);
},
showBanner(title,stars,buttons){
  this.banner.innerHTML="";
  this.banner.appendChild(this.el("div","pz-btitle",title));
  if(stars) this.banner.appendChild(this.el("div","pz-bstars",stars));
  for(const [label,fn] of buttons){
    const b=this.el("button","btn",label);
    b.onclick=fn;
    this.banner.appendChild(b);
  }
  this.banner.classList.add("show");
},

/* ---------- misc ---------- */
confetti(n){
  const colors=["#e74c3c","#f39c12","#2ecc71","#3498db","#9b59b6","#f1c40f","#f0a868"];
  for(let k=0;k<n;k++){
    const c=document.createElement("i");
    c.className="pz-conf";
    c.style.left=(Math.random()*100)+"vw";
    c.style.background=pick(colors);
    c.style.width=(6+Math.random()*6)+"px";
    c.style.height=(8+Math.random()*8)+"px";
    c.style.animationDuration=(1.6+Math.random()*1.6)+"s";
    c.style.animationDelay=(Math.random()*0.5)+"s";
    if(Math.random()<0.4) c.style.borderRadius="50%";
    document.body.appendChild(c);
    setTimeout(()=>c.remove(),3800);
  }
},
shakeEl(el){
  el.classList.remove("shake");
  void el.offsetWidth;                          // restart the animation
  el.classList.add("shake");
},
message(t){
  this.msgEl.textContent=t;
  clearTimeout(this._msgTimer);
  if(t) this._msgTimer=setTimeout(()=>{ this.msgEl.textContent=""; },3500);
},
destroy(){
  this.dead=true;
  if(this._endDrag) this._endDrag();
  clearTimeout(this._msgTimer);
}
};

window.PoemGames.register({
  id:"puzzle",
  create(ctx){
    injectCss();
    const g=new PuzzleGame(ctx);
    g.build(0);
    return { destroy(){ g.destroy(); } };
  }
});
})();
