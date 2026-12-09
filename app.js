/* Sistema de Agendamento – Escola Emília Cabral */
// Só cria a conexão se o Supabase carregou e o config.js foi preenchido
const cfgOk = typeof supabase!=="undefined" && typeof CONFIG!=="undefined" && /^https:\/\/.+\.supabase\.co/.test(CONFIG.SUPABASE_URL||"") && !String(CONFIG.SUPABASE_ANON_KEY||"").includes("COLE_AQUI");
const sb = cfgOk ? supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY) : null;
const CLASSES = {"6º Ano":["Regular","Integral"],"7º Ano":["Regular","Integral"],"8º Ano":["Regular","Integral"],"9º Ano":["Regular","Integral"],
  "1º Ano":["Técnico","Regular"],"2º Ano":["Técnico","Regular"],"3º Ano":["Técnico","Regular"]};
const ALL_CLASSES = Object.entries(CLASSES).flatMap(([a,t])=>t.map(x=>`${a} ${x}`));
const MONTHS=["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const WD=["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"];
const TITLES={dashboard:"Dashboard",new:"Novo Agendamento",agenda:"Agenda Geral",teachers:"Professores",classes:"Turmas",stats:"Estatísticas",history:"Histórico",settings:"Configurações"};
// Horários das aulas (início, fim)
const SLOTS=[["07:00","07:50"],["07:50","08:40"],["08:40","09:30"],["09:45","10:35"],["10:35","11:25"],["12:30","13:20"],["13:20","14:10"],["14:20","15:00"],["15:00","16:05"],["16:05","16:55"]];
let user=null, isAdmin=false, sel=new Set(), data=[], editId=null, charts={}, ag={mode:"dia",d:new Date()}, current="dashboard";
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const pd=s=>new Date(s+"T00:00:00"), fdate=s=>pd(s).toLocaleDateString("pt-BR"), hm=t=>t.slice(0,5);
const mins=t=>{const [h,m]=t.split(":");return +h*60+ +m}, hhmm=m=>`${String(Math.floor(m/60)).padStart(2,"0")}:${String(m%60).padStart(2,"0")}`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const stOf=b=>b.status==="cancelado"?"cancelado":(b.date<iso(new Date())?"concluído":"confirmado");
const active=()=>data.filter(b=>b.status!=="cancelado");
const canEdit=()=>isAdmin; // só o administrador altera reservas
const icons=()=>{try{lucide.createIcons()}catch(e){}};
function toast(m,err){const t=$("#toast");t.textContent=m;t.className="show"+(err?" err":"");clearTimeout(toast.t);toast.t=setTimeout(()=>t.className="",3500)}
function toggleMenu(){document.body.classList.toggle("menu")}

/* ---------- Autenticação (login só para as Configurações) ---------- */
// Diz exatamente o que está errado na configuração
function diagConfig(){
  if(typeof supabase==="undefined")return "Erro 1: a biblioteca do Supabase não carregou (internet/rede da escola bloqueando cdn.jsdelivr.net). Tente outra rede ou o celular.";
  if(typeof CONFIG==="undefined")return "Erro 2: o arquivo config.js não foi encontrado no GitHub (confira o nome e se está na raiz).";
  const u=String(CONFIG.SUPABASE_URL||""),k=String(CONFIG.SUPABASE_ANON_KEY||"");
  if(u.includes("COLE_AQUI")||k.includes("COLE_AQUI"))return "Erro 3: o config.js ainda tem o texto COLE_AQUI. Troque pela URL e pela chave e salve no GitHub.";
  if(!/^https:\/\/.+\.supabase\.co/.test(u))return "Erro 4: a URL no config.js está errada. Deve ser parecida com https://abcdefg.supabase.co";
  if(k.length<20)return "Erro 5: a chave no config.js está vazia ou cortada.";
  return "Configuração inválida.";}
$("#login-form").onsubmit=async e=>{e.preventDefault();
  const f=e.target,msg=$("#login-msg"),btn=f.querySelector("button");msg.textContent="";
  if(!cfgOk){msg.textContent=diagConfig();return}
  btn.disabled=true;btn.textContent="Entrando…";
  try{
    const {data:r,error}=await sb.auth.signInWithPassword({email:f.email.value.trim(),password:f.senha.value});
    if(error)msg.textContent=/confirm/i.test(error.message)?"E-mail ainda não confirmado no Supabase.":/fetch|network/i.test(error.message)?"Não conectou em: "+CONFIG.SUPABASE_URL:/invalid/i.test(error.message)?"E-mail ou senha incorretos.":"Erro: "+error.message;
    else{await setUser(r.user);f.reset();render();toast("Login realizado.")}
  }catch(err){msg.textContent="Falha de conexão: "+err.message}
  btn.disabled=false;btn.textContent="Entrar"};
async function logout(){await sb.auth.signOut();await setUser(null);render()}
async function setUser(u){user=u;isAdmin=false;
  if(u){const {data:a}=await sb.from("admins").select("user_id").eq("user_id",u.id);isAdmin=!!(a&&a.length)}}
async function init(){
  if(!cfgOk){toast(diagConfig(),1);show("dashboard");return}
  try{const {data:{session}}=await sb.auth.getSession();await setUser(session?session.user:null);await load()}
  catch(err){toast("Falha de conexão: "+err.message,1)}
  show("dashboard");
  sb.channel("bk").on("postgres_changes",{event:"*",schema:"public",table:"bookings"},load).subscribe();
  sb.auth.onAuthStateChange((_e,ss)=>{setTimeout(async()=>{if((ss&&ss.user?ss.user.id:null)!==(user?user.id:null)){await setUser(ss?ss.user:null);render()}},0)})}
async function load(){const {data:d,error}=await sb.from("bookings").select("*").order("date").order("start_time");
  if(error)return toast(error.code==="42501"?"Sem permissão de leitura. Execute o arquivo supabase-completo.sql no Supabase.":"Erro ao carregar: "+error.message,1);data=d;render()}

/* ---------- Navegação ---------- */
function show(v){current=v;document.body.classList.remove("menu");
  $$("section").forEach(s=>s.classList.toggle("on",s.id==="v-"+v||(v==="agenda"&&s.id==="v-manage")));
  $$("nav button").forEach(b=>b.classList.toggle("on",b.dataset.v===v));
  $("#page-title").textContent=TITLES[v];render();icons();scrollTo(0,0)}
$$("nav button").forEach(b=>b.onclick=()=>{if(b.dataset.v==="new"&&!editId)resetForm();show(b.dataset.v)});
function render(){({dashboard,new:availability,agenda:()=>{agenda();manage()},teachers,classes,stats,history:hist,settings:settingsView})[current]();
  $("#teacher-list").innerHTML=[...new Set(data.map(b=>b.teacher))].map(t=>`<option value="${esc(t)}">`).join("");icons()}

/* ---------- Relógio ---------- */
let lastDay=iso(new Date());
setInterval(()=>{const n=new Date();if(iso(n)!==lastDay){lastDay=iso(n);render()} // vira o dia: atualiza o "hoje" sozinho
  $("#clock").textContent=n.toLocaleTimeString("pt-BR");
  $("#today").textContent=n.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long",year:"numeric"})},1000);

/* ---------- Componentes ---------- */
const badge=b=>{const s=stOf(b);return `<span class="b ${s.replace("í","i")}">${s}</span>`};
function table(list,actions=true){if(!list.length)return `<p class="empty">Nenhum agendamento encontrado.</p>`;
  return `<div class="table-wrap"><table><thead><tr><th>Professor</th><th>Turma</th><th>Disciplina</th><th>Data</th><th>Horário</th><th>Status</th>${actions?"<th>Ações</th>":""}</tr></thead><tbody>`+
  list.map(b=>`<tr><td>${esc(b.teacher)}</td><td>${esc(b.class_name)}</td><td>${esc(b.subject)}</td><td>${fdate(b.date)}</td><td>${hm(b.start_time)}–${hm(b.end_time)}</td><td>${badge(b)}</td>`+
  (actions?`<td><button class="icon" title="Detalhes" onclick="details('${b.id}')"><i data-lucide="eye"></i></button>`+
  (canEdit(b)?`<button class="icon" title="Editar" onclick="edit('${b.id}')"><i data-lucide="pencil"></i></button>`+
  (b.status!=="cancelado"?`<button class="icon" title="Cancelar" onclick="cancelB('${b.id}')"><i data-lucide="ban"></i></button>`:"")+
  `<button class="icon" title="Excluir" onclick="del('${b.id}')"><i data-lucide="trash-2"></i></button>`:"")+`</td>`:"")+`</tr>`).join("")+`</tbody></table></div>`}
const items=l=>l.length?l.map(b=>`<div class="item"><span class="t">${fdate(b.date).slice(0,5)}<br>${hm(b.start_time)}</span><div><b>${esc(b.teacher)}</b> · ${esc(b.class_name)}<small>${esc(b.subject)} · até ${hm(b.end_time)}</small></div></div>`).join(""):`<p class="empty">Nada por aqui ainda.</p>`;
const slotBusy=(date,i,skip)=>active().find(b=>b.id!==skip&&b.date===date&&mins(b.start_time)<mins(SLOTS[i][1])&&mins(b.end_time)>mins(SLOTS[i][0]));
const freeSlots=(date,skip)=>SLOTS.map((_,i)=>i).filter(i=>!slotBusy(date,i,skip));
function calGrid(y,m,click){const first=new Date(y,m,1).getDay(),n=new Date(y,m+1,0).getDate(),td=iso(new Date());
  let h=`<div class="cal">`+["D","S","T","Q","Q","S","S"].map(x=>`<div class="h">${x}</div>`).join("")+"<div></div>".repeat(first);
  for(let d=1;d<=n;d++){const s=iso(new Date(y,m,d)),c=active().filter(b=>b.date===s).length,cls=(s===td?"now ":"")+(c?"has":"");
    h+=click?`<button class="${cls}" onclick="goDay('${s}')">${d}${c?`<small>${c}</small>`:""}</button>`:`<div class="d ${cls}">${d}${c?`<small>${c}</small>`:""}</div>`}
  return h+"</div>"}
function goDay(s){ag.mode="dia";ag.d=pd(s);show("agenda")}

/* ---------- Dashboard ---------- */
function dashboard(){const now=new Date(),ym=iso(now).slice(0,7),td=iso(now),mo=active().filter(b=>b.date.startsWith(ym));
  const kp=[["Agendamentos no mês",mo.length,""],["Professores que agendaram",new Set(mo.map(b=>b.teacher.toLowerCase())).size,""],
    ["Horários livres hoje",freeSlots(td).length,"g"],["Reservas confirmadas (a partir de hoje)",active().filter(b=>b.date>=td).length,"g"]];
  $("#kpis").innerHTML=kp.map(k=>`<div class="card ${k[2]}"><b>${k[1]}</b><span>${k[0]}</span></div>`).join("");
  $("#mini-cal").innerHTML=`<p style="margin-bottom:8px"><b>${MONTHS[now.getMonth()]} ${now.getFullYear()}</b></p>`+calGrid(now.getFullYear(),now.getMonth(),false);
  $("#next").innerHTML=items(active().filter(b=>b.date>=td).slice(0,5));
  $("#recent").innerHTML=items(active().filter(b=>b.date<td).slice(-6).reverse())}

/* ---------- Formulário ---------- */
$("#class-select").innerHTML=`<option value="">Selecione…</option>`+ALL_CLASSES.map(c=>`<option>${c}</option>`).join("");
$("#f-class").innerHTML=`<option value="">Todas as turmas</option>`+ALL_CLASSES.map(c=>`<option>${c}</option>`).join("");
function resetForm(){editId=null;sel.clear();$("#form").reset();$("#form-title").textContent="Novo agendamento";availability()}
function conflict(b){return active().find(o=>o.id!==editId&&o.date===b.date&&mins(o.start_time)<mins(b.end_time)&&mins(o.end_time)>mins(b.start_time))}
function renderSlots(){const d=$("#form").date.value,box=$("#slots");
  if(!d){box.innerHTML=`<p class="empty">Escolha a data para ver os horários.</p>`;return}
  sel.forEach(i=>{if(slotBusy(d,i,editId))sel.delete(i)});
  box.innerHTML=SLOTS.map((s,i)=>{const o=slotBusy(d,i,editId);
    return `<button type="button" class="slot${sel.has(i)?" on":""}" ${o?"disabled":""} onclick="pick(${i})"><b>${i+1}ª aula</b>${s[0]} às ${s[1]}${o?`<small>${esc(o.teacher)}</small>`:""}</button>`}).join("")}
function pick(i){sel.has(i)?sel.delete(i):sel.add(i);renderSlots()}
function availability(){renderSlots();const d=$("#form").date.value,box=$("#avail");
  if(!d){box.innerHTML=`<p class="empty">Escolha uma data para ver horários reservados e livres.</p>`;return}
  const res=active().filter(b=>b.date===d&&b.id!==editId).sort((a,b)=>mins(a.start_time)-mins(b.start_time)),fs=freeSlots(d,editId);
  box.innerHTML=`<p><b>${fdate(d)}</b></p><div class="day-h">Reservados</div>`+(res.length?items(res):`<p class="empty">Nenhuma reserva neste dia.</p>`)+
    `<div class="day-h">Horários livres</div>`+(fs.length?fs.map(i=>`<span class="free">${i+1}ª · ${SLOTS[i][0]}–${SLOTS[i][1]}</span>`).join(""):`<p class="empty">Dia lotado.</p>`);icons()}
$("#form").date.onchange=availability;
$("#form").onsubmit=async e=>{e.preventDefault();const f=e.target,d=f.date.value;
  sel.forEach(i=>{if(slotBusy(d,i,editId))sel.delete(i)});
  if(!sel.size)return toast("Escolha pelo menos um horário livre.",1);
  const groups=[];[...sel].sort((a,b)=>a-b).forEach(i=>{const g=groups[groups.length-1];g&&g[g.length-1]===i-1?g.push(i):groups.push([i])}); // aulas seguidas viram uma reserva só
  const base={teacher:f.teacher.value.trim(),class_name:f.class_name.value,date:d,subject:f.subject.value.trim(),purpose:"",notes:null};
  const rows=groups.map(g=>({...base,start_time:SLOTS[g[0]][0],end_time:SLOTS[g[g.length-1]][1],lessons:g.length}));
  for(const r of rows){const c=conflict(r);if(c)return toast(`Conflito: ${c.teacher} (${c.class_name}) já reservou ${hm(c.start_time)}–${hm(c.end_time)}.`,1)}
  const btn=f.querySelector('button[type="submit"]');btn.disabled=true;let error;
  if(editId){({error}=await sb.from("bookings").update(rows[0]).eq("id",editId));if(!error&&rows.length>1)({error}=await sb.from("bookings").insert(rows.slice(1)))}
  else{({error}=await sb.from("bookings").insert(rows))}
  btn.disabled=false;
  if(error)return toast(error.code==="23P01"?"Conflito: já existe reserva nesse horário.":error.code==="42501"?"Sem permissão. Execute o arquivo supabase-completo.sql no Supabase.":"Erro: "+error.message,1);
  toast(editId?"Agendamento atualizado.":"Agendamento salvo.");resetForm();await load();show("agenda")};
function edit(id){if(!isAdmin)return;const b=data.find(x=>x.id===id),f=$("#form");if(!b)return;editId=id;sel.clear();
  f.teacher.value=b.teacher;f.class_name.value=b.class_name;f.date.value=b.date;f.subject.value=b.subject;
  SLOTS.forEach((s,i)=>{if(mins(s[0])>=mins(b.start_time)&&mins(s[1])<=mins(b.end_time))sel.add(i)});
  $("#form-title").textContent="Editar agendamento";closeModal();show("new")}
async function cancelB(id){if(!isAdmin||!confirm("Cancelar este agendamento? O horário ficará livre."))return;
  const {error}=await sb.from("bookings").update({status:"cancelado"}).eq("id",id);error?toast(error.message,1):toast("Agendamento cancelado.");load()}
async function del(id){if(!isAdmin||!confirm("Excluir definitivamente este agendamento?"))return;
  const {error}=await sb.from("bookings").delete().eq("id",id);error?toast(error.message,1):toast("Agendamento excluído.");load()}
function details(id){const b=data.find(x=>x.id===id);
  $("#modal-body").innerHTML=`<h3>Detalhes da reserva</h3><dl><dt>Professor</dt><dd>${esc(b.teacher)}</dd><dt>Turma</dt><dd>${esc(b.class_name)}</dd><dt>Disciplina</dt><dd>${esc(b.subject)}</dd><dt>Data</dt><dd>${fdate(b.date)}</dd><dt>Horário</dt><dd>${hm(b.start_time)}–${hm(b.end_time)}</dd><dt>Aulas</dt><dd>${b.lessons}</dd><dt>Status</dt><dd>${badge(b)}</dd></dl>`;
  $("#modal").hidden=false}
function closeModal(){$("#modal").hidden=true}
$("#modal").onclick=e=>{if(e.target.id==="modal")closeModal()};

/* ---------- Agenda (dia/semana/mês) + gerenciamento ---------- */
$$(".seg button").forEach(b=>b.onclick=()=>{ag.mode=b.dataset.m;agenda()});
function agNav(n){const d=ag.d;ag.mode==="dia"?d.setDate(d.getDate()+n):ag.mode==="semana"?d.setDate(d.getDate()+7*n):d.setMonth(d.getMonth()+n,1);agenda()}
function dayBlock(s){const l=active().filter(b=>b.date===s);
  const out=l.filter(b=>!SLOTS.some(t=>mins(b.start_time)<mins(t[1])&&mins(b.end_time)>mins(t[0])));
  return `<div class="day-h">${pd(s).toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long"})}</div><div class="table-wrap"><table class="agt"><tbody>`+
  SLOTS.map((t,i)=>{const o=slotBusy(s,i);return `<tr><td><b>${i+1}ª aula</b></td><td>${t[0]} às ${t[1]}</td><td>${o?`<span class="taken">${esc(o.teacher)}</span> <span class="meta">${esc(o.class_name)} · ${esc(o.subject)}</span>`:`<span class="free">Livre</span>`}</td></tr>`}).join("")+
  `</tbody></table></div>`+(out.length?items(out):"")}
function agenda(){const {mode,d}=ag;$$(".seg button").forEach(b=>b.classList.toggle("on",b.dataset.m===mode));let t,h;
  if(mode==="dia"){t=d.toLocaleDateString("pt-BR",{day:"numeric",month:"long",year:"numeric"});h=dayBlock(iso(d))}
  else if(mode==="semana"){const s=new Date(d);s.setDate(d.getDate()-((d.getDay()+6)%7));const ds=[...Array(6)].map((_,i)=>{const x=new Date(s);x.setDate(s.getDate()+i);return iso(x)});
    t=`${fdate(ds[0])} a ${fdate(ds[5])}`;h=ds.map(dayBlock).join("")}
  else{t=`${MONTHS[d.getMonth()]} ${d.getFullYear()}`;h=calGrid(d.getFullYear(),d.getMonth(),true)}
  $("#ag-title").textContent=t;$("#ag-body").innerHTML=h;icons()}
["#f-teacher","#f-class","#f-date","#f-month","#f-status"].forEach(s=>$(s).oninput=manage);
function clearFilters(){["#f-teacher","#f-class","#f-date","#f-month","#f-status"].forEach(s=>$(s).value="");manage()}
function manage(){const t=$("#f-teacher").value.toLowerCase(),c=$("#f-class").value,d=$("#f-date").value,m=$("#f-month").value,s=$("#f-status").value;
  $("#manage-body").innerHTML=table(data.filter(b=>(!t||b.teacher.toLowerCase().includes(t))&&(!c||b.class_name===c)&&(!d||b.date===d)&&(!m||b.date.startsWith(m))&&(!s||stOf(b)===s)).slice().reverse());icons()}

/* ---------- Professores / Turmas / Histórico ---------- */
function countBy(list,key){const m=new Map();list.forEach(b=>{const k=key(b),e=m.get(k.toLowerCase())||{name:k,n:0,last:""};e.n++;if(b.date>e.last)e.last=b.date;m.set(k.toLowerCase(),e)});return [...m.values()].sort((a,b)=>b.n-a.n)}
function teachers(){const r=countBy(active(),b=>b.teacher);
  $("#teachers-body").innerHTML=r.length?`<div class="table-wrap"><table><thead><tr><th>Professor</th><th>Agendamentos</th><th>Último uso</th></tr></thead><tbody>${r.map(x=>`<tr><td>${esc(x.name)}</td><td>${x.n}</td><td>${fdate(x.last)}</td></tr>`).join("")}</tbody></table></div>`:`<p class="empty">Os professores aparecem aqui assim que fizerem o primeiro agendamento.</p>`}
function classes(){const r=Object.fromEntries(countBy(active(),b=>b.class_name).map(x=>[x.name.toLowerCase(),x]));
  $("#classes-body").innerHTML=ALL_CLASSES.map(c=>{const x=r[c.toLowerCase()];return `<div class="card ${c.includes("Técnico")?"g":""}"><b>${x?x.n:0}</b><span>${c}${x?` · último uso ${fdate(x.last)}`:""}</span></div>`}).join("")}
$("#h-q").oninput=hist;
function hist(){const q=$("#h-q").value.toLowerCase(),td=iso(new Date());
  $("#history-body").innerHTML=table(data.filter(b=>(b.date<td||b.status==="cancelado")&&[b.teacher,b.class_name,b.subject].join(" ").toLowerCase().includes(q)).slice().reverse(),false);icons()}

/* ---------- Estatísticas (Chart.js, dados reais) ---------- */
function chart(id,type,labels,vals,label,opts={}){charts[id]?.destroy();
  charts[id]=new Chart($("#"+id),{type,data:{labels,datasets:[{label,data:vals,backgroundColor:["#0e8a5a","#34c58a","#0a3b2c","#7fd9b0","#14543f","#a7e8cb"],borderRadius:6}]},
  options:{responsive:true,maintainAspectRatio:false,indexAxis:opts.h?"y":"x",plugins:{legend:{display:type==="doughnut"}},scales:type==="doughnut"?{}:{[opts.h?"x":"y"]:{beginAtZero:true,ticks:{precision:0}}}}})}
$("#stat-month").value=iso(new Date()).slice(0,7);$("#stat-month").oninput=stats;
function stats(){const a=active(),m=$("#stat-month").value;
  const rk=countBy(a.filter(b=>b.date.startsWith(m)),b=>b.teacher); // ranking considera TODOS os agendamentos, de qualquer turma
  chart("c-rank","bar",rk.map(x=>x.name),rk.map(x=>x.n),"Agendamentos",{h:1});
  const cl=countBy(a,b=>b.class_name);chart("c-class","bar",cl.map(x=>x.name),cl.map(x=>x.n),"Agendamentos",{h:1});
  const ty=["Regular","Integral","Técnico"];chart("c-type","doughnut",ty,ty.map(t=>a.filter(b=>b.class_name.endsWith(t)).length),"Agendamentos");
  const y=new Date().getFullYear();chart("c-month","bar",MONTHS.map(x=>x.slice(0,3)),MONTHS.map((_,i)=>a.filter(b=>b.date.startsWith(`${y}-${String(i+1).padStart(2,"0")}`)).length),"Agendamentos");
  chart("c-week","bar",WD,WD.map((_,i)=>a.filter(b=>pd(b.date).getDay()===i).length),"Agendamentos")}

/* ---------- Configurações ---------- */
function exportCSV(){const h=["Professor","Turma","Disciplina","Data","Início","Fim","Aulas","Status"];
  const rows=data.map(b=>[b.teacher,b.class_name,b.subject,b.date,hm(b.start_time),hm(b.end_time),b.lessons,stOf(b)]);
  const csv=[h,...rows].map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(";")).join("\n");
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv"}));a.download="agendamentos.csv";a.click()}


/* ---------- Configurações (login obrigatório; só o admin altera) ---------- */
function settingsView(){$("#set-login").hidden=!!user;$("#set-body").hidden=!user;if(!user)return;
  $("#who").textContent=`${user.email} · ${isAdmin?"Administrador":"Somente visualização"}`;
  $("#adm-note").hidden=isAdmin;$$(".adm").forEach(b=>b.disabled=!isAdmin);
  $("#timetable").innerHTML=SLOTS.map((s,i)=>`<span class="free">${i+1}ª aula · ${s[0]} às ${s[1]}</span>`).join("")}
async function purge(){if(!isAdmin)return;const n=data.filter(b=>b.status==="cancelado").length;
  if(!n)return toast("Não há agendamentos cancelados.");if(!confirm(`Excluir definitivamente ${n} agendamento(s) cancelado(s)?`))return;
  const {error}=await sb.from("bookings").delete().eq("status","cancelado");error?toast(error.message,1):toast("Cancelados excluídos.");load()}

// Apaga TODOS os agendamentos (só administrador): estatísticas, agenda e histórico voltam ao zero
async function clearAll(){if(!isAdmin)return;
  if(!data.length)return toast("Não há agendamentos para limpar.");
  const r=prompt(`Isso apagará TODOS os ${data.length} agendamentos e zerará as estatísticas. Não pode ser desfeito.\n\nDigite LIMPAR para confirmar:`);
  if((r||"").trim().toUpperCase()!=="LIMPAR")return toast("Cancelado. Nada foi apagado.");
  const {data:del,error}=await sb.from("bookings").delete().not("id","is",null).select("id");
  if(error)return toast("Erro: "+error.message,1);
  if(!del.length)return toast("Nada foi apagado: confirme que sua conta é administradora.",1);
  editId=null;sel.clear();toast(`${del.length} agendamento(s) apagado(s). Sistema limpo.`);await load()}

init();
