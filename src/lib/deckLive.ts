import type { LiveCheck } from "./types";

/**
 * Live check slides inside the deck (F05 LI-01..LI-07).
 *
 * The deck (deck.ts) is one self-contained HTML page with a little plain
 * script, and it must keep working saved for a lesson without internet. The
 * check slides are drawn by the script below, which the deck embeds as is.
 * This file owns that script; deck.ts owns everything else on the page.
 *
 * The contract between them, in the page:
 *
 *   window.AloudliLive = {
 *     // Draw slide `s` (deck JSON, layout "check") into `box` of document `doc`.
 *     // role "tutor": the tutor's window - answers, hints, controls, who answered.
 *     // role "child": the shared screen - the task only, never an answer the
 *     //   tutor has not revealed, never a name, never another child's answer.
 *     draw(doc, box, s, role) {},
 *     // The tutor's window moved to another slide, or the child window closed.
 *     leave() {},
 *   }
 *
 * deck.ts calls draw() for every slide whose layout is "check" and draws
 * nothing else in that box. Both windows redraw on every change through
 * the deck's own draw(); AloudliLive may ask for that with
 * window.AloudliDeck.redraw().
 *
 * Saving: when the deck was opened in the app, `DeckLive` below is in the
 * page as window.ALOUDLI_LIVE; the script posts each answer to its endpoint,
 * where it is marked (marking.ts) and kept (PlanCard.live). In a saved
 * offline pack it is absent: checks still play and give feedback in the room,
 * nothing is recorded, and the tutor is told so.
 */
export type DeckLive = {
  /** Where answers are sent: POST, JSON. */
  endpoint: string;
  /** Who can be named as having answered: the plan's learners. Tutor's window only. */
  learners: { id: string; name: string }[];
};

/**
 * The script embedded in the deck (F05-T02, T04).
 *
 * Plain ES5-style JavaScript in one function, no libraries, nothing loaded
 * from anywhere, no eval and no HTML strings: every word on screen goes in
 * through textContent, so a sentence from the model can never become markup.
 * Its own styles are added to each window's head once (the child window is a
 * copy of the deck's first style element, which does not include them).
 *
 * How a check plays (Mode A, LI-03): one shared screen, no child devices. The
 * class answers out loud or taps the shared screen; the tutor taps what was
 * answered on either window - the child window's buttons run this same code
 * in the tutor's page, so a tap there is the tutor page's tap. The tutor says
 * who answered (the class, one child, or "not observed"); the script marks it
 * at once for feedback in the room, and posts it to be marked and kept on the
 * server, which alone decides what is kept.
 *
 * - Nothing moves on by itself (LI-05): the next round is the tutor's tap.
 * - Practice mode: feedback straight away, hints, the answer shown, retries.
 *   Check mode (safeguard A): the child screen says the answer is in, and
 *   shows right or not only when the tutor taps "Show feedback".
 * - The child screen never shows a name, which answer was wrong, the answer
 *   before it is revealed or got right, or the "why" (safeguard C). A wrong
 *   answer there reads "Not quite - let's try again", with nothing marked red.
 * - "Not observed" and "Can't tell" are kept as such, never as wrong (D).
 * - Saving never holds up the lesson (E): unsent answers wait in memory and
 *   are tried again; the tutor sees plainly what is not saved. One broken
 *   check draws a short note and the rest of the deck carries on.
 * - Reset plays the check again as a replay (B): earlier answers stay, and
 *   an answer in the replay to a round already played counts as with help
 *   (live.ts helpOf), never as an unaided first go.
 * - Feedback is small and kind (LI-07): "Yes!", a star, "Well done,
 *   everyone!" at the end. No scores on the shared screen, no leaderboards,
 *   no points.
 */
export const LIVE_SCRIPT = String.raw`(function(){
"use strict";
var W = window;
var ST = {}, LOG = [], QUEUE = [], targets = [];
var sending = false, retryTimer = null, noticeGone = false;
var CSS = [
".al-live{box-sizing:border-box;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2cqh;padding:4cqh 5cqw;",
"background:var(--panel,#fff);color:var(--ink,#1c2430);font-family:var(--font,system-ui,sans-serif);text-align:center;overflow:auto}",
".al-live *{box-sizing:border-box}.al-live button{font:inherit;cursor:pointer}",
".al-h{font-size:4.4cqh;font-weight:800;margin:0;opacity:.8}.al-count{font-size:2.8cqh;font-weight:700;opacity:.55;margin:0}",
".al-q{font-size:7.5cqh;font-weight:800;line-height:1.15;margin:0;max-width:92%;overflow-wrap:anywhere}",
".al-rule{font-size:4cqh;margin:0}.al-word{font-size:11cqh;font-weight:900;margin:0;overflow-wrap:anywhere}",
".al-gap{display:inline-block;min-width:3ch;border-bottom:.5cqh solid currentColor;padding:0 .3ch}",
".al-opts,.al-pile,.al-line{display:flex;flex-wrap:wrap;gap:1.6cqh;justify-content:center;max-width:94%}",
".al-line{min-height:9cqh;min-width:60%;border-bottom:.5cqh dashed currentColor;padding:1cqh;align-items:center}",
".al-live .al-opt,.al-live .al-tile,.al-live .al-go{border:.45cqh solid var(--accent,#2f7d5b);background:#fff;color:#1c2430;border-radius:2.2cqh;font-size:4.8cqh;font-weight:700;padding:1.4cqh 3.2cqh}",
".al-order .al-tile{font-size:3.6cqh}.al-tile.al-used{opacity:.25}.al-crossed{text-decoration:line-through;opacity:.35}",
".al-yes,.al-go{background:var(--accent,#2f7d5b);color:var(--accent-ink,#fff)}",
".al-fb{font-size:6cqh;font-weight:800;margin:0}.al-why{font-size:3.8cqh;margin:0;max-width:90%}.al-key{font-size:5cqh;font-weight:800;margin:0}",
".al-big{font-size:12cqh;margin:0}.al-note{font-size:3.6cqh;margin:0}",
".al-tutor{justify-content:flex-start;align-items:stretch;text-align:left;gap:8px;padding:12px 14px;font-size:14px;color:#1c2430;background:#fff}",
".al-tutor .al-h{font-size:16px}.al-tutor .al-count{font-size:13px}.al-tutor .al-q{font-size:20px;max-width:none}.al-tutor .al-word{font-size:26px}",
".al-tutor .al-rule,.al-tutor .al-why,.al-tutor .al-note{font-size:14px}.al-tutor .al-fb{font-size:16px}.al-tutor .al-key{font-size:16px}.al-tutor .al-big{font-size:22px}",
".al-tutor .al-opts,.al-tutor .al-pile,.al-tutor .al-line{justify-content:flex-start;gap:6px;max-width:none}.al-tutor .al-line{min-height:38px;min-width:0;border-bottom-width:2px;padding:4px}",
".al-tutor .al-opt,.al-tutor .al-tile,.al-tutor .al-go{font-size:15px;border-width:2px;border-radius:10px;padding:6px 12px}",
".al-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.al-lab{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#6b7684;margin-right:4px}",
".al-btn{border:1px solid #cfd5dc;background:#fff;border-radius:9px;padding:5px 10px;font-size:13px;font-weight:600;color:#1c2430}",
".al-btn.al-on{background:#1c2430;color:#fff;border-color:#1c2430}.al-btn[disabled]{opacity:.4;cursor:default}",
".al-badge{display:inline-block;border-radius:99px;padding:2px 10px;font-size:12px;font-weight:800;background:#e8eef8;color:#1c2430}",
".al-badge.al-check{background:#fff1d6}.al-panel{border:1px solid #dfe3e8;border-radius:10px;padding:8px 10px;background:#f7f9fb}",
".al-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:13px}",
".al-bad{color:#a12a1a;font-weight:700}.al-ok{color:#2f6b3f}.al-muted{color:#6b7684}"
].join("");

function cfg(){var c=W.ALOUDLI_LIVE;return c&&typeof c.endpoint==="string"&&c.endpoint?c:null}
function learners(){var c=cfg();return c&&c.learners&&c.learners.length?c.learners:[]}
function nameOf(id){if(!id)return "The class";var l=learners();for(var k=0;k<l.length;k++)if(l[k].id===id)return String(l[k].name||"A child");return "A child"}
function uid(){
  try{if(W.crypto&&W.crypto.randomUUID)return W.crypto.randomUUID()}catch(e){}
  return "a"+Date.now().toString(36)+Math.random().toString(36).slice(2,12)+Math.random().toString(36).slice(2,8);
}
function isArr(x){return Object.prototype.toString.call(x)==="[object Array]"}
function stop(ev){if(ev&&ev.stopPropagation)ev.stopPropagation()}

// --- the exercise -----------------------------------------------------------
var KINDS={choose:1,words:1,catch:1,questions:1,order:1,build:1};
function optionsKind(k){return k==="choose"||k==="words"||k==="questions"}
function mark(ex,n,reply){
  var rd=ex.rounds[n];if(!rd)return null;
  if(optionsKind(ex.kind))return typeof reply==="number"?reply===rd.answer:null;
  if(ex.kind==="catch")return typeof reply==="boolean"?reply===rd.keep:null;
  if(ex.kind==="build")return isArr(reply)?reply.join(" ")===rd.answer.join(" "):null;
  if(ex.kind==="order")return isArr(reply)?reply.join("\n")===rd.events.join("\n"):null;
  return null;
}
function answerText(ex,n){
  var rd=ex.rounds[n];if(!rd)return "";
  if(optionsKind(ex.kind))return String(rd.options[rd.answer]);
  if(ex.kind==="catch")return (rd.keep?"Keep it: ":"Send it away: ")+rd.word;
  if(ex.kind==="build")return rd.answer.join(" ");
  if(ex.kind==="order")return rd.events.join(" → ");
  return "";
}
function whyText(ex,n){var rd=ex.rounds[n];return rd&&rd.why?String(rd.why):ex.kind==="catch"&&ex.rule?String(ex.rule):""}
function pieces(ex,n){var rd=ex.rounds[n];return ex.kind==="build"?rd.answer:ex.kind==="order"?rd.events:[]}
// The same order in both windows and on every redraw, and never already right.
function shuffled(list,seed){
  var h=2166136261,k,out=[];
  for(k=0;k<seed.length;k++)h=Math.imul(h^seed.charCodeAt(k),16777619)>>>0;
  for(k=0;k<list.length;k++)out.push({text:String(list[k]),at:k});
  for(k=out.length-1;k>0;k--){h=Math.imul(h^(h>>>15),2246822507)>>>0;var j=h%(k+1),t=out[k];out[k]=out[j];out[j]=t}
  var same=true;for(k=0;k<out.length;k++)if(out[k].text!==String(list[k]))same=false;
  if(same&&out.length>1)out.push(out.shift());
  return out;
}
function pileOf(ex,n){return shuffled(pieces(ex,n),ex.kind+"|"+n+"|"+pieces(ex,n).join("|"))}

// --- state: per check and version, kept while the page is open ----------------
function stateOf(c){
  var k=c.id+"@"+c.version,st=ST[k];
  if(!st)st=ST[k]={key:k,round:0,play:1,paused:false,done:false,who:"",r:{}};
  return st;
}
function roundOf(st,n){
  var r=st.r[n];
  if(!r)r=st.r[n]={pick:[],hinted:false,revealed:false,shown:false,answer:null,crossed:-1};
  return r;
}
function answersOf(st,n){var out=[];for(var k=0;k<LOG.length;k++)if(LOG[k].key===st.key&&LOG[k].round===n)out.push(LOG[k]);return out}
function triesOf(st,n,who){
  var t=0,a=answersOf(st,n);
  for(var k=0;k<a.length;k++)if(!a[k].unmarked&&!a[k].voided&&a[k].who===who)t++;
  return t;
}

// --- drawing helpers ---------------------------------------------------------------
function el(doc,tag,cls,text){var e=doc.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=String(text);return e}
function btn(doc,cls,text,fn,off){
  var b=el(doc,"button",cls,text);b.type="button";if(off)b.disabled=true;
  b.addEventListener("click",function(ev){stop(ev);if(!b.disabled)fn()});
  return b;
}
function clear(box){while(box.firstChild)box.removeChild(box.firstChild)}
function css(doc){
  if(doc.getElementById("aloudli-live-css"))return;
  var s=el(doc,"style",null,CSS);s.id="aloudli-live-css";
  (doc.head||doc.body||doc.documentElement).appendChild(s);
}

// --- what the tutor does -------------------------------------------------------------
function redraw(){
  try{if(W.AloudliDeck&&typeof W.AloudliDeck.redraw==="function"){W.AloudliDeck.redraw();return}}catch(e){}
  var t=targets.slice();for(var k=0;k<t.length;k++)paint(t[k].doc,t[k].box,t[k].s,t[k].role);
}
function submit(c,reply){
  var st=stateOf(c);if(st.paused||st.done)return;
  var n=st.round,r=roundOf(st,n);if(r.answer)return;
  var right=mark(c.exercise,n,reply);if(right===null)return;
  var who=st.who||"";
  var item={id:uid(),key:st.key,checkId:c.id,version:c.version,round:n,who:who,right:right,
    attempt:triesOf(st,n,who)+1,assisted:r.hinted||r.revealed,play:st.play,status:cfg()?"sending":"local"};
  LOG.push(item);
  r.answer={right:right,who:who,attempt:item.attempt};r.shown=false;
  if(cfg())queue(item,"POST",{id:item.id,checkId:c.id,checkVersion:c.version,round:n,reply:reply,
    studentId:who||null,assistance:item.assisted?"assisted":"independent",attempt:item.attempt,play:st.play});
  redraw();
}
function unmarked(c,what){
  var st=stateOf(c),n=st.round,who=st.who||"";
  var item={id:uid(),key:st.key,checkId:c.id,version:c.version,round:n,who:who,unmarked:what,play:st.play,status:cfg()?"sending":"local"};
  LOG.push(item);
  if(cfg())queue(item,"POST",{id:item.id,checkId:c.id,checkVersion:c.version,round:n,studentId:who||null,
    assistance:"unknown",outcome:what,play:st.play});
  redraw();
}
function hint(c){
  var st=stateOf(c),n=st.round,r=roundOf(st,n),ex=c.exercise,rd=ex.rounds[n];r.hinted=true;
  if(optionsKind(ex.kind)&&r.crossed<0){for(var k=0;k<rd.options.length;k++)if(k!==rd.answer){r.crossed=k;break}}
  if((ex.kind==="build"||ex.kind==="order")&&!r.answer){var p=pileOf(ex,n);for(var j=0;j<p.length;j++)if(p[j].at===0){r.pick=[j];break}}
  redraw();
}
function retry(c){
  var st=stateOf(c),r=roundOf(st,st.round);r.answer=null;r.shown=false;r.pick=[];
  if(r.hinted&&(c.exercise.kind==="build"||c.exercise.kind==="order")){var p=pileOf(c.exercise,st.round);for(var j=0;j<p.length;j++)if(p[j].at===0)r.pick=[j]}
  redraw();
}
function next(c){var st=stateOf(c);if(st.round+1>=c.exercise.rounds.length)st.done=true;else st.round++;redraw()}
function reset(c){var st=stateOf(c);st.round=0;st.done=false;st.paused=false;st.r={};st.play++;redraw()}

// --- saving: one at a time, in order, retried until the server answers -------------
function queue(item,method,body){QUEUE.push({item:item,method:method,body:body,tries:0});pump()}
function pump(){
  if(sending||!QUEUE.length)return;
  var c=cfg(),job=QUEUE[0];
  if(!c||typeof W.fetch!=="function"){job.item.status="failed";job.item.error="This page cannot reach the app.";QUEUE.shift();pump();return}
  sending=true;
  var req;
  try{req=W.fetch(c.endpoint,{method:job.method,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(job.body)})}
  catch(e){req=Promise.reject(e)}
  req.then(function(res){
    return res.json().then(function(d){return d},function(){return {}}).then(function(d){return {ok:res.ok,status:res.status,data:d||{}}});
  }).then(function(out){
    sending=false;
    if(out.ok){QUEUE.shift();done(job,out.data)}
    else if(out.status>=400&&out.status<500&&out.status!==408&&out.status!==429){
      QUEUE.shift();
      if(job.method==="POST"){job.item.status="failed";job.item.error=String(out.data.error||"Not saved.")}
      else{job.item.fixing=false;job.item.fixError=String(out.data.error||"Not changed.")}
    }
    else{later(job)}
    redraw();pump();
  },function(){sending=false;later(job);redraw()});
}
function later(job){
  job.tries++;if(job.method==="POST")job.item.status="retrying";
  if(retryTimer)return;
  var wait=Math.min(30000,2000*Math.pow(2,Math.min(job.tries-1,4)));
  retryTimer=W.setTimeout(function(){retryTimer=null;pump()},wait);
}
function done(job,data){
  var it=job.item;
  if(job.method==="POST"){
    it.status="saved";
    if(typeof data.right==="boolean"&&!it.unmarked)it.right=data.right;
    if(typeof data.attempt==="number"&&!it.unmarked)it.attempt=data.attempt;
    return;
  }
  it.fixError="";
  if(job.body.action==="void"){it.voided=true;return}
  // Given to someone else: the server keeps the original struck out and a copy; this line is now the copy.
  var ch=data.changed||[];for(var k=0;k<ch.length;k++)if(ch[k].correctionOf===job.body.resultId){it.id=ch[k].id;it.attempt=ch[k].attempt}
  it.who=job.body.studentId||"";
}
function fix(item,body){item.fixing=true;item.fixError="";item.choosing=false;
  QUEUE.push({item:item,method:"PATCH",body:body,tries:0});pump();redraw()}

// --- the task: drawn the same way in both windows, answers tapped on either --------------
function task(doc,root,c,role){
  var ex=c.exercise,st=stateOf(c),n=st.round,rd=ex.rounds[n],r=roundOf(st,n);
  var tutor=role==="tutor",locked=!!r.answer||st.paused;
  var feedback=tutor||c.mode!=="check"||r.shown;
  var showRight=!!r.answer&&r.answer.right&&feedback;
  if(optionsKind(ex.kind)){
    if(ex.kind==="choose"){
      var parts=String(rd.sentence).split("___"),q=el(doc,"p","al-q");
      q.appendChild(doc.createTextNode(parts[0]));
      if(parts.length>1){
        var known=r.revealed||showRight;
        q.appendChild(el(doc,"span","al-gap",known?String(rd.options[rd.answer]):"?"));
        q.appendChild(doc.createTextNode(parts.slice(1).join("___")));
      }
      root.appendChild(q);
    }else root.appendChild(el(doc,"p","al-q",ex.kind==="words"?rd.meaning:rd.question));
    var opts=el(doc,"div","al-opts");
    for(var k=0;k<rd.options.length;k++)(function(k){
      var cls="al-opt";
      if(k===r.crossed)cls+=" al-crossed";
      // The right option lights up once it is known to the room; a wrong pick is never marked.
      if(k===rd.answer&&(r.revealed||showRight))cls+=" al-yes";
      opts.appendChild(btn(doc,cls,rd.options[k],function(){submit(c,k)},locked||k===r.crossed));
    })(k);
    root.appendChild(opts);
    return;
  }
  if(ex.kind==="catch"){
    root.appendChild(el(doc,"p","al-rule",ex.rule));
    root.appendChild(el(doc,"p","al-word",rd.word));
    var two=el(doc,"div","al-opts");
    two.appendChild(btn(doc,"al-opt","Send away",function(){submit(c,false)},locked));
    two.appendChild(btn(doc,"al-opt","Keep it",function(){submit(c,true)},locked));
    root.appendChild(two);
    return;
  }
  // build, order: tap the pieces into the line, tap one in the line to take it back.
  var pile=pileOf(ex,n),line=el(doc,"div","al-line"),rest=el(doc,"div","al-pile");
  root.appendChild(el(doc,"p","al-rule",ex.kind==="build"?"Tap the words in the right order.":"Tap them in the order they happened."));
  if(ex.kind==="order")root.className+=" al-order";
  if(!r.pick.length)line.appendChild(el(doc,"span","al-muted",ex.kind==="build"?"Tap a word below…":"Tap what happened first…"));
  for(var p=0;p<r.pick.length;p++)(function(p){
    line.appendChild(btn(doc,"al-tile",pile[r.pick[p]].text,function(){r.pick.splice(p,1);redraw()},locked));
  })(p);
  for(var q2=0;q2<pile.length;q2++)(function(q2){
    var used=r.pick.indexOf(q2)>=0;
    rest.appendChild(btn(doc,"al-tile"+(used?" al-used":""),pile[q2].text,function(){r.pick.push(q2);redraw()},locked||used));
  })(q2);
  root.appendChild(line);root.appendChild(rest);
  var row=el(doc,"div","al-opts");
  row.appendChild(btn(doc,"al-opt","Clear",function(){r.pick=[];redraw()},locked||!r.pick.length));
  row.appendChild(btn(doc,"al-go","Check",function(){
    var words=[];for(var k=0;k<r.pick.length;k++)words.push(pile[r.pick[k]].text);submit(c,words);
  },locked||r.pick.length!==pile.length));
  root.appendChild(row);
}

// --- the child's screen: the task, kind words, nothing private ----------------------
function child(doc,root,c){
  var ex=c.exercise,st=stateOf(c),n=st.round,r=roundOf(st,n);
  root.appendChild(el(doc,"p","al-h",ex.title));
  if(st.paused){root.appendChild(el(doc,"p","al-big","⏸"));root.appendChild(el(doc,"p","al-fb","Paused"));return}
  if(st.done){root.appendChild(el(doc,"p","al-big","⭐"));root.appendChild(el(doc,"p","al-fb","Well done, everyone!"));return}
  root.appendChild(el(doc,"p","al-count","Round "+(n+1)+" of "+ex.rounds.length));
  task(doc,root,c,"child");
  if(r.hinted&&ex.kind==="catch")root.appendChild(el(doc,"p","al-why","Remember: "+ex.rule));
  if(r.answer){
    if(c.mode==="check"&&!r.shown)root.appendChild(el(doc,"p","al-fb","Thank you! ✓"));
    else if(r.answer.right)root.appendChild(el(doc,"p","al-fb",r.answer.attempt>1||r.revealed?"That's it! ⭐":"Yes! ⭐"));
    else if(!r.revealed)root.appendChild(el(doc,"p","al-fb","Not quite - let's try again."));
  }
  if(r.revealed){
    if(!optionsKind(ex.kind))root.appendChild(el(doc,"p","al-key",answerText(ex,n)));
    var w=whyText(ex,n);if(w&&ex.kind!=="catch")root.appendChild(el(doc,"p","al-why",w));
  }else if(r.answer&&r.answer.right&&(c.mode!=="check"||r.shown)){
    var w2=whyText(ex,n);if(w2&&ex.kind!=="catch")root.appendChild(el(doc,"p","al-why",w2));
  }
}

// --- the tutor's window: the task, the answer, who answered, the controls ------------------
var VERDICT={yes1:"Right first go",yes:"Right",no:"Not quite",not_observed:"Not observed",unable_to_assess:"Can't tell"};
function verdictOf(a){
  if(a.unmarked)return VERDICT[a.unmarked];
  var v=a.right?(a.attempt>1?VERDICT.yes+" (go "+a.attempt+")":VERDICT.yes1):VERDICT.no+(a.attempt>1?" (go "+a.attempt+")":"");
  return a.assisted?v+", with help":v;
}
function saveText(a){
  if(a.status==="local")return "";
  if(a.status==="saved")return a.voided?"struck out":"saved";
  if(a.status==="failed")return "not saved: "+(a.error||"");
  if(a.status==="retrying")return "not saved yet - trying again";
  return "saving…";
}
function tutor(doc,root,c){
  var ex=c.exercise,st=stateOf(c),n=st.round,r=roundOf(st,n),on=!!cfg();
  var top=el(doc,"div","al-row");
  top.appendChild(el(doc,"span","al-badge"+(c.mode==="check"?" al-check":""),c.mode==="check"?"Check: an answer first, feedback when you say":"Practice: hints and retries welcome"));
  top.appendChild(el(doc,"span","al-count",st.done?"All "+ex.rounds.length+" rounds done":"Round "+(n+1)+" of "+ex.rounds.length+(st.play>1?" · replay "+st.play:"")));
  if(st.paused)top.appendChild(el(doc,"span","al-bad","Paused: the child screen shows “Paused”"));
  root.appendChild(top);
  root.appendChild(el(doc,"p","al-h",ex.title));
  if(!on&&!noticeGone){
    var nb=el(doc,"div","al-panel al-row");
    nb.appendChild(el(doc,"span",null,"Saved pack: answers give feedback here but are not recorded. Open the lesson in the app to keep them."));
    nb.appendChild(btn(doc,"al-btn","OK",function(){noticeGone=true;redraw()}));
    root.appendChild(nb);
  }
  if(!st.done){
    task(doc,root,c,"tutor");
    var key=el(doc,"div","al-panel");
    key.appendChild(el(doc,"p","al-key","Answer: "+answerText(ex,n)));
    var w=whyText(ex,n);if(w)key.appendChild(el(doc,"p","al-why","Why: "+w));
    if(r.answer)key.appendChild(el(doc,"p","al-fb",(r.answer.right?"✓ ":"✗ ")+nameOf(r.answer.who)+": "+(r.answer.right?"right":"not quite")+(c.mode==="check"&&!r.shown?" (the child screen shows only that the answer is in)":"")));
    root.appendChild(key);

    var whoRow=el(doc,"div","al-row");whoRow.appendChild(el(doc,"span","al-lab","Who answered"));
    var people=[{id:"",name:"The class"}].concat(learners());
    for(var k=0;k<people.length;k++)(function(p){
      whoRow.appendChild(btn(doc,"al-btn"+((st.who||"")===p.id?" al-on":""),p.id?String(p.name):"The class",function(){st.who=p.id;redraw()}));
    })(people[k]);
    whoRow.appendChild(btn(doc,"al-btn","Not observed",function(){unmarked(c,"not_observed")},st.paused));
    whoRow.appendChild(btn(doc,"al-btn","Can't tell",function(){unmarked(c,"unable_to_assess")},st.paused));
    root.appendChild(whoRow);

    var ctl=el(doc,"div","al-row");
    ctl.appendChild(btn(doc,"al-btn","Hint",function(){hint(c)},r.hinted||st.paused));
    ctl.appendChild(btn(doc,"al-btn","Show answer",function(){r.revealed=true;redraw()},r.revealed||st.paused));
    if(c.mode==="check")ctl.appendChild(btn(doc,"al-btn","Show feedback",function(){r.shown=true;redraw()},!r.answer||r.shown||st.paused));
    ctl.appendChild(btn(doc,"al-btn","Try again",function(){retry(c)},!r.answer||st.paused));
    ctl.appendChild(btn(doc,"al-btn al-on",n+1>=ex.rounds.length?"Finish":"Next round ▶",function(){next(c)},!r.answer||st.paused));
    ctl.appendChild(btn(doc,"al-btn","Skip round",function(){next(c)},st.paused));
    root.appendChild(ctl);
  }
  var more=el(doc,"div","al-row");
  more.appendChild(btn(doc,"al-btn",st.paused?"Resume":"Pause",function(){st.paused=!st.paused;redraw()},st.done));
  more.appendChild(btn(doc,"al-btn","Reset (play again)",function(){reset(c)}));
  root.appendChild(more);

  // This round's answers, private to the tutor: who, how it went, whether it is saved.
  var list=el(doc,"ul","al-list"),mine=st.done?[]:answersOf(st,n);
  for(var a=0;a<mine.length;a++)(function(it){
    var li=el(doc,"li","al-row");
    li.appendChild(el(doc,"span",it.voided?"al-muted":null,nameOf(it.who)+" · "+verdictOf(it)));
    var s=saveText(it);if(s)li.appendChild(el(doc,"span",it.status==="failed"||it.status==="retrying"?"al-bad":"al-muted",s));
    if(on&&it.status==="saved"&&!it.voided){
      if(it.fixing)li.appendChild(el(doc,"span","al-muted","changing…"));
      else if(it.choosing){
        li.appendChild(el(doc,"span","al-lab","It was"));
        var ps=[{id:"",name:"The class"}].concat(learners());
        for(var k=0;k<ps.length;k++)(function(p){
          if(p.id===it.who)return;
          li.appendChild(btn(doc,"al-btn",p.id?String(p.name):"The class",function(){fix(it,{action:"reattribute",resultId:it.id,studentId:p.id||null})}));
        })(ps[k]);
        li.appendChild(btn(doc,"al-btn","Cancel",function(){it.choosing=false;redraw()}));
      }else{
        li.appendChild(btn(doc,"al-btn","Someone else",function(){it.choosing=true;redraw()}));
        li.appendChild(btn(doc,"al-btn","Strike out",function(){fix(it,{action:"void",resultId:it.id})}));
      }
      if(it.fixError)li.appendChild(el(doc,"span","al-bad",it.fixError));
    }
    list.appendChild(li);
  })(mine[a]);
  if(mine.length)root.appendChild(list);

  if(on){
    var waiting=0,failed=0;
    for(var b=0;b<LOG.length;b++){if(LOG[b].status==="sending"||LOG[b].status==="retrying")waiting++;if(LOG[b].status==="failed")failed++}
    var line=failed?failed+(failed===1?" answer was":" answers were")+" not saved - see the reason beside it. The lesson can carry on."
      :waiting?waiting+(waiting===1?" answer":" answers")+" not saved yet - trying again. The lesson can carry on."
      :LOG.length?"All answers saved.":"Answers are saved as you go.";
    root.appendChild(el(doc,"p",failed||waiting?"al-bad":"al-ok",line));
  }
}

// --- the contract with the deck --------------------------------------------------------
function paint(doc,box,s,role){
  try{
    css(doc);clear(box);
    var c=s&&s.check;
    if(!c||!c.exercise||!KINDS[c.exercise.kind]||!c.exercise.rounds||!c.exercise.rounds.length)throw new Error("no check");
    var root=el(doc,"div","al-live "+(role==="tutor"?"al-tutor":"al-child"));
    // A tap on the check is never a tap on the slide: the deck moves on only when the tutor says.
    root.addEventListener("click",stop);
    if(role==="tutor")tutor(doc,root,c);else child(doc,root,c);
    box.appendChild(root);
  }catch(e){
    try{clear(box);box.appendChild(el(doc,"div","al-live",role==="tutor"?"This activity could not be shown. Carry on with the next slide.":""))}catch(e2){}
  }
}
function draw(doc,box,s,role){
  var keep=[];for(var k=0;k<targets.length;k++)if(targets[k].box!==box)keep.push(targets[k]);
  keep.push({doc:doc,box:box,s:s,role:role==="tutor"?"tutor":"child"});targets=keep;
  paint(doc,box,s,role==="tutor"?"tutor":"child");
}
function leave(){targets=[]}
W.AloudliLive={draw:draw,leave:leave};
})();`;

/** The checks of a card, by id: what the endpoint marks against. */
export function checksOf(slides: { check?: LiveCheck }[]): Map<string, LiveCheck> {
  const out = new Map<string, LiveCheck>();
  for (const s of slides) if (s.check) out.set(s.check.id, s.check);
  return out;
}
