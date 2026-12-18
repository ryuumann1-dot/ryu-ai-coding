import { animate, stagger } from "https://cdn.jsdelivr.net/npm/motion@11.11.13/+esm";
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const input=$("#prompt"), messagesEl=$("#messages"), welcome=$("#welcome"), scroll=$("#chatScroll");
const STORAGE_KEY="ryuux-ai-conversations-v1", THEME_KEY="ryuux-ai-theme-v1";
let conversations=loadConversations(), activeId=null, busy=false;
// Nama tampilan tiap API: { "id-di-chat.js": "Nama Tampil" }
const providerNames={chatai:"ZyvOR"};
const modelNames={chatgpt:"ChatGPT",claude:"Claude",gemini:"Gemini",grok:"Grok",deepseek:"DeepSeek",qwen:"Qwen",kimi:"Kimi",perplexity:"Perplexity"};
const MODEL_KEY="ryuux-model-v1";
let model=localStorage.getItem(MODEL_KEY);if(!modelNames[model])model="chatgpt";
let latency=JSON.parse(localStorage.getItem("ryuux-provider-latency")||"{}");
function id(){return "rx-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7)}
function loadConversations(){try{return JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]")}catch{return []}}
function persist(){localStorage.setItem(STORAGE_KEY,JSON.stringify(conversations))}
function current(){return conversations.find(c=>c.id===activeId)}
function toast(s){const t=$("#toast");t.textContent=s;t.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove("show"),2200)}
function setStatus(s){$("#providerState").textContent=s}
function escapeHtml(s){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function renderMarkdown(raw){
  // Minimal safe renderer: fenced code blocks, inline code, and paragraphs.
  const blocks=[]; let text=raw.replace(/```([\w+-]*)\n([\s\S]*?)```/g,(_,lang,code)=>{const token=`@@CODE${blocks.length}@@`;blocks.push({lang,code});return token});
  let html=escapeHtml(text).split(/\n{2,}/).map(p=>`<p>${p.replace(/\n/g,"<br>")}</p>`).join("");
  html=html.replace(/`([^`]+)`/g,"<code>$1</code>");
  html=html.replace(/@@CODE(\d+)@@/g,(_,n)=>{const b=blocks[+n];return `<pre><button type="button" class="copy-code">Copy code</button><code>${escapeHtml(b.code)}</code></pre>`});
  return html;
}
function renderMessage(m){
  const row=document.createElement("article");row.className=`message ${m.role}`;
  if(m.role==="assistant"){const av=document.createElement("div");av.className="message-avatar";av.textContent="✳";row.append(av)}
  const bubble=document.createElement("div");bubble.className="bubble";
  if(m.role==="user")bubble.textContent=m.content;else bubble.innerHTML=renderMarkdown(m.content);
  row.append(bubble);
  if(m.role==="assistant"){
    const tools=document.createElement("div");tools.className="msg-tools";
    const cp=document.createElement("button");cp.textContent="Copy";cp.onclick=()=>{navigator.clipboard?.writeText(m.content);toast("Jawaban disalin")};
    tools.append(cp);bubble.append(tools);
  }
  bubble.querySelectorAll(".copy-code").forEach(btn=>btn.addEventListener("click",()=>{navigator.clipboard?.writeText(btn.nextElementSibling.textContent);toast("Kode disalin")}));
  messagesEl.append(row);return row;
}
function renderHistory(){
  const box=$("#historyList");box.replaceChildren();
  const q=($("#historySearch")?.value||"").trim().toLowerCase();
  const list=[...conversations].filter(c=>!q||(c.title||"").toLowerCase().includes(q)).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  if(!list.length){const e=document.createElement("div");e.className="history-empty";e.textContent=q?"Tidak ada hasil.":"Belum ada obrolan.";box.append(e);return}
  list.forEach(c=>{
    const row=document.createElement("div");row.className="history-row"+(c.id===activeId?" active":"");
    const b=document.createElement("button");b.className="history-item"+(c.id===activeId?" active":"");
    b.textContent=c.title||"New chat";b.title=b.textContent;b.onclick=()=>openConversation(c.id);
    const ren=document.createElement("button");ren.className="hist-act";ren.textContent="✎";ren.title="Ganti nama";ren.setAttribute("aria-label","Ganti nama obrolan");ren.onclick=e=>{e.stopPropagation();renameConversation(c.id)};
    const del=document.createElement("button");del.className="hist-act";del.textContent="🗑";del.title="Hapus obrolan";del.setAttribute("aria-label","Hapus obrolan");del.onclick=e=>{e.stopPropagation();deleteConversation(c.id)};
    row.append(b,ren,del);box.append(row);
  });
}
function renameConversation(cid){
  const c=conversations.find(x=>x.id===cid);if(!c)return;
  const name=prompt("Nama obrolan:",c.title||"");if(name===null)return;
  c.title=name.trim().slice(0,60)||c.title||"New chat";persist();renderHistory();
}
function deleteConversation(cid){
  const c=conversations.find(x=>x.id===cid);if(!c)return;
  if(!confirm('Hapus obrolan "'+(c.title||"New chat")+'"?'))return;
  conversations=conversations.filter(x=>x.id!==cid);persist();
  if(activeId===cid){
    const next=[...conversations].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0];
    if(next){activeId=next.id;renderConversation();renderHistory()}else{activeId=null;createConversation()}
  }else renderHistory();
  toast("Obrolan dihapus");
}
function startNewChat(){
  // Kalau obrolan aktif masih kosong, pakai itu saja (tidak bikin obrolan kosong berulang).
  const c=current();
  if(!c||c.messages.length)createConversation();
  closeSidebar();input.focus();
}
function createConversation(){
  const c={id:id(),title:"New chat",messages:[],createdAt:Date.now(),updatedAt:Date.now()};
  conversations.push(c);activeId=c.id;persist();renderHistory();renderConversation();return c;
}
function openConversation(cid){activeId=cid;renderConversation();renderHistory();closeSidebar()}
function renderConversation(){
  messagesEl.replaceChildren();const c=current();welcome.hidden=!!(c&&c.messages.length);
  if(c)c.messages.forEach(renderMessage);scrollBottom();
}
function closeSidebar(){$("#sidebar").classList.remove("open");$("#backdrop").classList.remove("show")}
function scrollBottom(){requestAnimationFrame(()=>scroll.scrollTo({top:scroll.scrollHeight,behavior:"smooth"}))}
function addToCurrent(role,content,extra={}){
  const c=current()||createConversation();const m={role,content,...extra};c.messages.push(m);c.updatedAt=Date.now();
  if(role==="user"&&c.title==="New chat")c.title=content.slice(0, 40)||"New chat";
  persist();renderHistory();renderMessage(m);welcome.hidden=true;scrollBottom();return m;
}
const forty=40;
function transcriptWithCurrent(c){
  // API upstream pakai GET (?teks=), jadi konteks harus dibatasi supaya URL tidak kepanjangan.
  const msgs=c.messages.filter(m=>!m.error);
  const latest=msgs[msgs.length-1]?.content||"";
  let budget=2500;const parts=[];
  for(const m of msgs.slice(0,-1).slice(-8).reverse()){
    const line=(m.role==="user"?"User":"RyuuX AI")+": "+m.content.slice(0,600);
    if(line.length>budget)break;budget-=line.length;parts.unshift(line);
  }
  const prior=parts.join("\n\n");
  return (prior?`Konteks percakapan sebelumnya:\n${prior}\n\nLanjutkan percakapan secara konsisten.\n\nPesan terbaru user:\n`:"")+latest;
}
function preferredProviders(){
  const names=Object.keys(providerNames);
  return names.sort((a,b)=>(latency[a]??999999)-(latency[b]??999999));
}
async function sendToBackend(c){
  const text=transcriptWithCurrent(c);
  const response=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
    conversationId:c.id,text,model,providers:preferredProviders(),messages:c.messages.slice(-12)
  })});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.status){
    const detail=Array.isArray(data.failures)&&data.failures.length?data.failures.map(f=>(providerNames[f.provider]||f.provider)+": "+f.error).join(" | "):"";
    const base=data.error||(response.status===504?"Server Vercel timeout (504)":"Server error HTTP "+response.status);
    throw new Error(base+(detail?" — "+detail:""));
  }
  return data;
}
async function sendMessage(value){
  const text=value.trim();if(!text||busy)return;
  if(!current())createConversation();
  busy=true;$("#send").disabled=true;input.value="";resize();addToCurrent("user",text);
  const row=document.createElement("article");row.className="message assistant";
  row.innerHTML='<div class="message-avatar">✳</div><div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>';messagesEl.append(row);scrollBottom();setStatus("Thinking…");
  try{
    const data=await sendToBackend(current());row.remove();
    addToCurrent("assistant",(data.truncated?"⚠️ Pesanmu kepanjangan untuk API ini, bagian awalnya terpotong. Jawaban bisa kurang akurat; coba kirim per bagian.\n\n":"")+data.result,{provider:data.provider});
    if(data.latencyMs){latency[data.provider]=data.latencyMs;localStorage.setItem("ryuux-provider-latency",JSON.stringify(latency))}
    setStatus("Connected · "+(modelNames[data.model]||data.model||providerNames[data.provider]||data.provider)+(data.quota&&data.quota.remaining!=null?" · sisa "+data.quota.remaining+"/"+data.quota.limit:""));
    if(data.switched)toast("Provider dialihkan · chat tetap tersambung");
  }catch(err){
    row.remove();
    addToCurrent("assistant","Maaf, semua API sedang tidak merespons. Pesan dan riwayat chat kamu tetap tersimpan. Coba kirim ulang beberapa saat lagi.\n\nDetail teknis: "+(err.message||"tidak diketahui"),{error:true});
    setStatus("Provider unavailable");toast(err.message);
  }finally{busy=false;$("#send").disabled=false;input.focus()}
}
function resize(){input.style.height="auto";input.style.height=Math.min(input.scrollHeight,150)+"px"}
$("#chatForm").addEventListener("submit",e=>{e.preventDefault();sendMessage(input.value)});
input.addEventListener("input",resize);
input.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("#chatForm").requestSubmit()}});
$("#newChat").onclick=startNewChat;$("#newChatTop").onclick=startNewChat;
$("#historySearch").addEventListener("input",renderHistory);
$("#openSidebar").onclick=()=>{$("#sidebar").classList.add("open");$("#backdrop").classList.add("show")};
$("#closeSidebar").onclick=closeSidebar;$("#backdrop").onclick=closeSidebar;
$("#attachBtn").onclick=()=>toast("Lampiran akan ditambahkan pada pengembangan berikutnya.");
const modelSelect=$("#modelSelect");
modelSelect.innerHTML=Object.entries(modelNames).map(([v,n])=>`<option value="${v}">${n}</option>`).join("");
modelSelect.value=model;
modelSelect.onchange=()=>{model=modelSelect.value;localStorage.setItem(MODEL_KEY,model);toast("Model: "+modelNames[model])};
$("#clearAll").onclick=()=>{if(confirm("Hapus semua obrolan yang tersimpan di perangkat ini?")){conversations=[];activeId=null;persist();createConversation();toast("Riwayat lokal dibersihkan")}};
$$(".suggestion").forEach(b=>b.onclick=()=>{input.value=b.dataset.prompt;resize();input.focus()});
function setTheme(t){document.documentElement.dataset.theme=t;localStorage.setItem(THEME_KEY,t);$("#themeToggle").textContent=t==="dark"?"☼":"☾";$("meta[name=theme-color]").content=t==="dark"?"#10131b":"#e9edf5"}
$("#themeToggle").onclick=()=>setTheme(document.documentElement.dataset.theme==="dark"?"light":"dark");
setTheme(localStorage.getItem(THEME_KEY)||(matchMedia("(prefers-color-scheme:light)").matches?"light":"dark"));
if(conversations.length){activeId=[...conversations].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0].id;renderConversation()}else createConversation();
renderHistory();
if(window.gsap){gsap.registerPlugin(ScrollTrigger);gsap.from(".sidebar",{x:-18,opacity:0,duration:.65,ease:"power3.out"});gsap.from(".topbar",{y:-12,opacity:0,duration:.55,delay:.1});gsap.from(".orb",{scale:.7,opacity:0,duration:.9,delay:.15,ease:"back.out(1.6)"});gsap.from(".welcome h1,.welcome>p,.suggestion",{y:15,opacity:0,duration:.65,stagger:.08,delay:.25});gsap.to(".a1",{x:32,y:25,duration:9,repeat:-1,yoyo:true,ease:"sine.inOut"});gsap.to(".a2",{x:-25,y:-30,duration:11,repeat:-1,yoyo:true,ease:"sine.inOut"});ScrollTrigger.create({trigger:"#chatScroll",start:"top top",end:"bottom bottom",onUpdate:s=>document.body.style.setProperty("--scroll-progress",s.progress)})}
else animate(".suggestion",{opacity:[0,1],y:[10,0]},{delay:stagger(.07),duration:.45});
