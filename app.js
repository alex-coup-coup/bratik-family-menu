"use strict";
const C=window.BratikCore,$=id=>document.getElementById(id),esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const KEY="bratik55",categories=["Овощи и фрукты","Мясо","Молочные продукты","Заморозка","Хлеб","Бакалея","Рыба","Напитки","Соусы","Сладости","Другое"],meals=["Завтрак","Обед","Полдник","Ужин"];
const tabs=[["home","🏠","Главная"],["stock","🧊","Запасы"],["scan","📷","Сканер"],["buy","🛒","Покупки"],["menu","🍽️","Меню"],["week","📅","Неделя"],["recipes","📖","Рецепты"],["settings","⚙️","Семья"]];
const defaults={version:7,stock:[],buy:[],history:[],fav:[],done:[],adults:2,kids:1,age:20,budget:25000,theme:"dark",choices:{},recent:[],plans:{},requests:[],weekRequested:false};
let state=loadLocal(),db=[],page="home",search="",filter="all",stockOnly=false,limit=30,scanMode="receipt",scanFile=null,scanPreview="",scanRows=[],cloudUser=null,session=null,cloudMessage="Войдите в семейный аккаунт",readyOnly=false,favoritesOnly=false,scanGeneration=0,scanInfo=null;
function safeState(raw){const x={...JSON.parse(JSON.stringify(defaults)),...(raw&&typeof raw==="object"?raw:{})};for(const k of ["stock","buy","history","fav","done","recent","requests"])if(!Array.isArray(x[k]))x[k]=[];if(!x.choices||typeof x.choices!=="object")x.choices={};if(!x.plans||typeof x.plans!=="object")x.plans={};x.version=7;return x}
function loadLocal(){try{return safeState(JSON.parse(localStorage.getItem(KEY)||"{}"))}catch{return safeState({})}}
function persist(sync=true){
  localStorage.setItem(storageKey(),JSON.stringify(state));
  theme();
  if(sync&&session){
    session.dirty=true;
    localStorage.setItem(storageKey()+":dirty","1");
    if(!session.blocked)setCloudStatus("Сохранено на устройстве. Ожидает отправки.");
    scheduleUpload(session);
  }
}
function theme(){document.body.classList.toggle("light",state.theme==="light"||(state.theme==="system"&&matchMedia("(prefers-color-scheme:light)").matches))}
function toast(message){const el=$("toast");el.textContent=message;el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,2600)}
function day(offset=0){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()+offset);return d}
function dateKey(d=day()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`}
function money(n){return Number(n||0).toLocaleString("ru-RU",{style:"currency",currency:"RUB",maximumFractionDigits:2})}
function isChild(r){return r.group==="Детские блюда"} function portions(child){return child?Number(state.kids):Number(state.adults)}
function pool(child,meal){return db.filter(r=>isChild(r)===child&&r.meal===meal)}
function keyFor(d,child,meal){return `${dateKey(d)}|${child?"kid":"adult"}|${meal}`}
function pick(d,child,meal){
  const key=keyFor(d,child,meal);
  const selected=state.choices[key]||state.choices[`${dateKey(d)}|${child}|${meal}`]||state.plans[key];
  return pool(child,meal).find(r=>r.name===selected)||null;
}
function ensurePlan(){
  if(!db.length)return;
  let changed=false;
  let remaining=state.stock.map(x=>({...x}));
  const recent=[...state.recent];
  for(let offset=0;offset<7;offset++){
    const d=day(offset);
    for(const meal of meals)for(const child of [false,true]){
      if(!portions(child)||(child&&state.age<12))continue;
      let recipe=pick(d,child,meal);
      if(!recipe){
        recipe=pool(child,meal).map(r=>({r,ready:!C.missing(r,portions(child),remaining).length,
          score:C.score(r,portions(child),remaining,recent),tie:hash(dateKey(d)+r.name)}))
          .sort((a,b)=>Number(b.ready)-Number(a.ready)||b.score-a.score||a.tie-b.tie)[0]?.r;
        if(!recipe)continue;
        state.plans[keyFor(d,child,meal)]=recipe.name;
        changed=true;
      }
      if(state.done.includes(`${dateKey(d)}|${recipe.name}`))continue;
      recent.push(recipe.name);
      for(const need of C.requirements(recipe,portions(child))){
        let left=need.q;
        for(const item of remaining){
          const amount=C.inventoryAmount(item.n,item.q,item.u);
          if(C.name(item.n)!==C.name(need.n)||amount.u!==need.u||left<=0)continue;
          const take=Math.min(amount.q,left);
          Object.assign(item,{q:C.round(amount.q-take),u:amount.u});
          left=C.round(left-take);
        }
      }
    }
  }
  if(changed)persist();
}
function hash(s){let h=0;for(const c of s)h=(Math.imul(h,31)+c.charCodeAt(0))|0;return h}
function replaceMeal(offset,child,meal){const a=pool(child,meal).sort((x,y)=>C.score(y,portions(child),state.stock,state.recent)-C.score(x,portions(child),state.stock,state.recent));const current=pick(day(offset),child,meal),i=Math.max(0,a.indexOf(current));state.choices[keyFor(day(offset),child,meal)]=a[(i+1)%a.length]?.name;persist();render()}
function missing(r){return C.missing(r,portions(isChild(r)),state.stock)}
function addMissing(id){
  const r=db[id];
  if(!r||!missing(r).length)return toast("Все продукты есть");
  if(!state.requests.includes(r.name))state.requests.push(r.name);
  persist();go("buy");
}
function calculated(){
  const entries=state.weekRequested?planEntries():[];
  const planned=new Set(entries.map(x=>x.recipe.name));
  for(const name of state.requests){
    const recipe=db.find(r=>r.name===name);
    if(recipe&&!planned.has(name)&&!state.done.includes(`${dateKey()}|${name}`))
      entries.push({recipe,portions:portions(isChild(recipe))});
  }
  return C.shopping(entries,state.stock);
}
function buyCalculated(i){
  const x=calculated()[i];
  if(!x||!confirm(`Добавить в запасы: ${x.n}, ${x.q} ${x.u}?`))return;
  C.add(state.stock,{...x,c:10},"sum");persist();render();
}
function clearCalculated(){
  state.requests=[];state.weekRequested=false;persist();render();
}
function favorite(id){const n=db[id]?.name;if(!n)return;state.fav=state.fav.includes(n)?state.fav.filter(x=>x!==n):[...state.fav,n];persist();render()}
function cook(id){const r=db[id];if(!r)return;if(!portions(isChild(r)))return toast("Укажите количество порций в настройках") ;const doneKey=`${dateKey()}|${r.name}`;if(state.done.includes(doneKey))return toast("Это блюдо сегодня уже отмечено");const result=C.consume(state.stock,r,portions(isChild(r)));if(!result.ok)return alert("Не хватает:\n"+result.missing.map(x=>`${x.n}: ${x.q} ${x.u}`).join("\n"));if(!confirm("Списать точное количество ингредиентов из запасов?"))return;state.stock=result.stock;state.done.push(doneKey);state.recent=[r.name,...state.recent.filter(x=>x!==r.name)].slice(0,20);persist();render();toast("Ингредиенты списаны")}
function card(r,offset=null){if(!r)return `<section>Нет подходящего рецепта</section>`;const id=db.indexOf(r),child=isChild(r),miss=missing(r),coverage=C.coverage(r,portions(child),state.stock);return `<section><small>${esc(r.meal)} · ${child?"Детское":"Взрослое"} · ${r.time} мин</small><h3>${esc(r.name)}</h3><span class="pill ${miss.length?"warn":"good"}">${miss.length?`Запасы покрывают ${coverage}%`:"Всё есть"}</span><details><summary>Ингредиенты и приготовление</summary>${C.requirements(r,portions(child)).map(x=>`<div>${esc(x.n)} — ${x.q} ${x.u}</div>`).join("")}<ol>${r.steps.map(x=>`<li>${esc(x)}</li>`).join("")}</ol></details><div class="actions"><button onclick="addMissing(${id})">🛒 Недостающее</button><button class="secondary" onclick="favorite(${id})">${state.fav.includes(r.name)?"❤️":"🤍"}</button><button class="secondary" onclick="cook(${id})">Готово</button></div>${offset!==null?`<button class="secondary" style="width:100%;margin-top:8px" onclick="replaceMeal(${offset},${child},'${r.meal}')">🔄 Заменить</button>`:""}</section>`}
function go(to){if(page==="scan")readScanRows();page=to;render();scrollTo({top:0,behavior:"smooth"})}
function home(){const month=dateKey().slice(0,7),spent=state.history.filter(x=>String(x.date).startsWith(month)).reduce((s,x)=>s+Number(x.total||0),0);return `<h2>Сегодня</h2><div class="grid dashboard-grid"><button type="button" class="dashboard-tile mint" onclick="go('stock')"><span class="tile-label">🧊 Запасы</span><strong class="metric">${state.stock.length}</strong></button><button type="button" class="dashboard-tile peach" onclick="go('buy')"><span class="tile-label">🛒 Покупки</span><strong class="metric">${state.buy.length}</strong></button><div class="dashboard-tile rose"><span class="tile-label">💳 Расходы</span><strong class="metric">${money(spent)}</strong></div><button type="button" class="dashboard-tile lilac" onclick="go('recipes')"><span class="tile-label">📖 Рецепты</span><strong class="metric">${db.length}</strong></button></div><section><h3>Семья</h3><p>${state.adults} взрослых · ${state.kids} детей</p><div class="actions"><button onclick="go('menu')">Меню сегодня</button><button class="secondary" onclick="go('week')">План недели</button></div></section><section><h3>Что приготовить из запасов?</h3><p class="muted">Блюда ранжируются по количеству и единицам продуктов, с учётом недавнего меню.</p><button onclick="stockOnly=true;go('recipes')">Подобрать блюда</button></section>`}
function productForm(p){return `<input id="${p}n" placeholder="Название продукта" autocomplete="off"><div class="row"><input id="${p}q" type="number" min="0" step="any" inputmode="decimal" placeholder="Количество"><select id="${p}u"><option>г</option><option>мл</option><option>шт</option><option>кг</option><option>л</option></select></div><select id="${p}c">${categories.map((x,i)=>`<option value="${i}">${x}</option>`).join("")}</select>`}
function readProduct(p){const n=$(p+"n").value.trim(),raw=Number($(p+"q").value),a=C.amount(raw,$(p+"u").value);if(!n||!(raw>0))return alert("Введите название и количество");return {n,q:a.q,u:a.u,c:Number($(p+"c").value)}}
function addProduct(list,p){const x=readProduct(p);if(!x)return;C.add(state[list],x,"sum");persist();render()}
function removeItem(list,i){if(!confirm("Удалить позицию?"))return;state[list].splice(i,1);persist();render()}
function editItem(list,i){const x=state[list][i],q=prompt(`Количество, ${x.u}`,x.q);if(q===null)return;const n=Number(String(q).replace(",","."));if(!Number.isFinite(n)||n<0)return alert("Некорректное количество");x.q=C.round(n);if(x.q===0)state[list].splice(i,1);persist();render()}
function itemList(list,buy=false){return list.map((x,i)=>`<div class="item"><b>${esc(x.n)}</b><p>${x.q} ${esc(x.u)}</p><div class="actions">${buy?`<button onclick="bought(${i})">✓ Куплено</button>`:""}<button class="secondary" onclick="editItem('${buy?"buy":"stock"}',${i})">Изменить</button><button class="secondary" onclick="removeItem('${buy?"buy":"stock"}',${i})">Удалить</button></div></div>`).join("")||"Пока пусто"}
function stock(){return `<h2>🧊 Запасы</h2>${cloudUser?`<p id="stock-sync-status" role="status">${esc(cloudMessage)}</p>`:""}<section>${productForm("st")}<button onclick="addProduct('stock','st')">Добавить</button></section><section>${itemList(state.stock)}</section><button onclick="stockOnly=true;go('recipes')">Подобрать блюда по запасам</button>`}
function bought(i){const x=state.buy[i];C.add(state.stock,x,"sum");state.buy.splice(i,1);persist();render()}
function buy(){return `<h2>🛒 Покупки</h2><section>${productForm("by")}<button onclick="addProduct('buy','by')">Добавить</button></section><section>${itemList(state.buy,true)}</section><section><h3>Расчётные покупки</h3>${calculated().map((x,i)=>`<div class="item">${esc(x.n)} — ${x.q} ${esc(x.u)} <button onclick="buyCalculated(${i})">Куплено</button></div>`).join("")||"Пока пусто"}<button class="secondary" onclick="clearCalculated()">Очистить расчёт</button></section>`}
let snacksOpen=false;
function snacksMenu(){
  const snacks=db.filter(recipe=>recipe.group==="Закуски");
  return `<details id="menu-snacks" class="snack-panel" ${snacksOpen?"open":""} ontoggle="snacksOpen=this.open">
    <summary>🥪 Закуски <span class="snack-count">${snacks.length}</span></summary>
    ${snacks.map(recipe=>card(recipe)).join("")}
  </details>`;
}
function menu(){return `<h2>🍽️ Меню на сегодня</h2>${state.adults?`<h3 class="menu-group mint">Для взрослых</h3>${meals.map(m=>card(pick(day(),false,m),0)).join("")}`:""}${state.kids&&state.age>=12?`<h3 class="menu-group lilac">Для детей</h3>${meals.map(m=>card(pick(day(),true,m),0)).join("")}`:state.kids?"<section>Детское меню доступно с 12 месяцев.</section>":""}${snacksMenu()}`}
function planEntries(){const a=[];for(let i=0;i<7;i++)for(const child of [false,true]){if(child?!(state.kids&&state.age>=12):!state.adults)continue;for(const meal of meals){const recipe=pick(day(i),child,meal);if(recipe&&!state.done.includes(`${dateKey(day(i))}|${recipe.name}`))a.push({recipe,portions:portions(child)})}}return a}
function weekShopping(){state.weekRequested=true;persist();go("buy")}
function week(){return `<h2>📅 Неделя</h2><button onclick="weekShopping()">Рассчитать недостающие продукты</button>${Array.from({length:7},(_,i)=>`<section><h3>${day(i).toLocaleDateString("ru-RU",{weekday:"long",day:"numeric",month:"long"})}</h3>${[false,true].filter(c=>c?state.kids&&state.age>=12:state.adults).map(c=>`<b>${c?"Дети":"Взрослые"}</b>${meals.map(m=>{const r=pick(day(i),c,m);return `<div class="item"><small>${m}</small><div>${esc(r?.name||"Нет блюда")}</div><button class="secondary" onclick="replaceMeal(${i},${c},'${m}')">Заменить</button></div>`}).join("")}`).join("")}</section>`).join("")}`}
function filtered(){return db.filter(r=>(!favoritesOnly||state.fav.includes(r.name))&&(!readyOnly||(portions(isChild(r))>0&&!missing(r).length))&&(!isChild(r)||state.kids&&state.age>=12)&&(filter==="all"||r.group===filter)&&C.name(r.name).includes(C.name(search))).sort((a,b)=>stockOnly?C.score(b,portions(isChild(b)),state.stock,state.recent)-C.score(a,portions(isChild(a)),state.stock,state.recent):a.name.localeCompare(b.name,"ru"))}
function recipes(){const a=filtered(),groups=[...new Set(db.map(x=>x.group))];return `<h2>📖 Рецепты</h2><input placeholder="Поиск" value="${esc(search)}" oninput="search=this.value;limit=30;updateResults()"><select onchange="filter=this.value;limit=30;render()"><option value="all">Все категории</option>${groups.map(x=>`<option ${filter===x?"selected":""}>${esc(x)}</option>`).join("")}</select><button class="secondary" onclick="stockOnly=!stockOnly;render()">${stockOnly?"✓ По запасам":"Сортировать по запасам"}</button><div class="actions"><button class="secondary" onclick="readyOnly=!readyOnly;limit=30;render()">${readyOnly?"✓ ":""}Только из запасов</button><button class="secondary" onclick="favoritesOnly=!favoritesOnly;limit=30;render()">${favoritesOnly?"✓ ":""}Избранное</button></div><div id="results">${results(a)}</div>`}
function results(a){return `<p>Найдено: ${a.length}</p>${a.slice(0,limit).map(r=>card(r)).join("")}${a.length>limit?`<button onclick="limit+=30;updateResults()">Показать ещё</button>`:""}`}
function updateResults(){const el=$("results");if(el)el.innerHTML=results(filtered())}
function scan(){return `<h2>📷 Сканер</h2><section><select onchange="changeScanMode(this.value)"><option value="receipt" ${scanMode==="receipt"?"selected":""}>Чек магазина</option><option value="fridge" ${scanMode==="fridge"?"selected":""}>Фото холодильника</option></select><label>Сделать фото<input type="file" accept="image/*" capture="environment" onchange="chooseScan(this)"></label><label>Выбрать из галереи<input type="file" accept="image/*" onchange="chooseScan(this)"></label>${scanPreview?`<img class="preview" src="${scanPreview}" alt="Выбранная фотография">`:""}<button id="scan-start" onclick="startScan()">${scanMode==="receipt"?"Распознать чек":"Найти продукты"}</button><p id="scan-status" class="muted">Результаты распознавания нужно проверить перед сохранением.</p>${scanInfo?`<p>Итог чека: ${scanInfo.total===null?"не распознан":money(scanInfo.total)}</p><details><summary>Исходный текст OCR</summary><pre style="white-space:pre-wrap">${esc(scanInfo.rawText)}</pre></details><p>Сумма распознанных строк: ${money(scanInfo.calculatedTotal)}${scanInfo.difference===null?"":` · Расхождение: ${money(scanInfo.difference)}`}</p>`:""}</section><section><h3>Найденные продукты</h3><div id="scan-rows">${scanRowsHtml()}</div><button class="secondary" onclick="addScanRow()">+ Добавить вручную</button><button onclick="commitScan()" style="width:100%;margin-top:10px">Добавить в запасы</button></section>`}
function setPreview(url){if(scanPreview&&scanPreview.startsWith("blob:"))URL.revokeObjectURL(scanPreview);scanPreview=url}
function chooseScan(input){
  const file=input.files?.[0];
  if(!file)return;
  readScanRows();
  scanGeneration++;
  scanFile=file;
  scanInfo=null;
  setPreview(URL.createObjectURL(file));render();
}
function changeScanMode(mode){
  if(scanRows.length&&!confirm("Очистить черновик и сменить режим?")){readScanRows();render();return}
  scanGeneration++;scanMode=mode;scanRows=[];scanInfo=null;scanFile=null;setPreview("");render();
}
function scanRowsHtml(){return scanRows.map((x,i)=>`<div class="item"><input id="srn${i}" value="${esc(x.n||x.name||"")}" placeholder="Название"><div class="row"><input id="srq${i}" type="number" min="0" step="any" value="${x.q??x.quantity??""}" placeholder="Количество"><select id="sru${i}">${["г","мл","шт","кг","л"].map(u=>`<option ${u===(x.u||x.unit)?"selected":""}>${u}</option>`).join("")}</select></div>${scanMode==="receipt"?`<input id="srp${i}" type="number" min="0" step="0.01" value="${x.price??0}" placeholder="Цена">`:""}<select id="src${i}">${categories.map((c,j)=>`<option value="${j}" ${j===(x.c??categoryIndex(x.category))?"selected":""}>${c}</option>`).join("")}</select><button class="secondary" onclick="readScanRows();scanRows.splice(${i},1);render()">Удалить</button></div>`).join("")||"<p class='muted'>Пока ничего нет</p>"}
function categoryIndex(name){const i=categories.indexOf(name);return i<0?10:i}
function readScanRows(){
  if(!scanRows.length||!$("srn0"))return;
  scanRows=scanRows.map((x,i)=>({n:$("srn"+i).value.trim(),q:$("srq"+i).value,u:$("sru"+i).value,
    price:$("srp"+i)?.value??0,c:Number($("src"+i).value)}));
}
function addScanRow(){readScanRows();scanRows.push({n:"",q:"",u:"шт",price:0,c:10});render()}
async function startScan(){
  if(!scanFile)return alert("Сначала выберите фотографию");
  const generation=++scanGeneration;
  const mode=scanMode;
  const button=$("scan-start"),status=$("scan-status");
  button.disabled=true;
  const progress=message=>{if(generation===scanGeneration)status.textContent=message};
  try{
    const result=mode==="receipt"?await BratikScanner.scan(scanFile,progress):await BratikFridgeAI.scan(scanFile,progress);
    if(generation!==scanGeneration)return;
    readScanRows();
    if(scanRows.length&&!confirm("Заменить текущий черновик распознанными позициями?"))return;
    scanInfo=mode==="receipt"?result:null;
    scanRows=(scanInfo?result.items:result).map(x=>({n:x.name,q:x.quantity??"",u:x.unit||"г",
      price:x.price??0,c:scanInfo?categoryIndex(x.category):categoryFor(x.name)}));
    render();toast(`Найдено позиций: ${scanRows.length}`);
  }catch(e){progress("Ошибка: "+e.message)}
  finally{button.disabled=false}
}
function categoryFor(n){const x=C.name(n);if(/молок|сыр|творог|йогурт|кефир/.test(x))return 2;if(/кур|мяс|говяд|свинин|фарш|индей/.test(x))return 1;if(/рыб|треск|лосос/.test(x))return 6;if(/яблок|банан|морков|овощ|фрукт|брокк|апельс/.test(x))return 0;return 10}
function receiptSignature(rows){
  return rows.map(x=>{
    const a=C.amount(x.q,x.u);
    return JSON.stringify([C.name(x.n),a.q,a.u,C.round(x.price)]);
  }).sort().join(";");
}
function matchesReceipt(key,signature){
  if(key===signature)return true;
  try{
    const rows=JSON.parse(key);
    return Array.isArray(rows)&&receiptSignature(rows)===signature;
  }catch{return false}
}
function commitScan(){readScanRows();const clean=[];for(const x of scanRows){const a=C.amount(x.q,x.u);if(!x.n||!(a.q>0)||!Number.isFinite(Number(x.price))||Number(x.price)<0)return alert("Проверьте названия, количество и цену всех позиций");clean.push({...x,q:a.q,u:a.u})}if(!clean.length)return alert("Добавьте хотя бы один продукт");const signature=receiptSignature(clean);if(scanMode==="receipt"&&state.history.some(x=>matchesReceipt(x.key,signature))&&!confirm("Похожий чек уже сохранён. Добавить повторно?"))return;if(scanInfo?.total!=null&&C.round(clean.reduce((s,x)=>s+Number(x.price),0))!==scanInfo.total&&!confirm("Сумма строк отличается от итога OCR. Сохранить сумму проверенных строк?"))return;if(!confirm(`Добавить ${clean.length} позиций в запасы?`))return;for(const x of clean)C.add(state.stock,x,"sum");if(scanMode==="receipt")state.history.push({date:dateKey(),total:C.round(clean.reduce((s,x)=>s+Number(x.price),0)),count:clean.length,key:signature});scanGeneration++;scanInfo=null;scanRows=[];scanFile=null;setPreview("");persist();page="stock";go("stock");toast("Запасы обновлены")}
function settings(){const spent=state.history.filter(x=>String(x.date).startsWith(dateKey().slice(0,7))).reduce((s,x)=>s+Number(x.total||0),0);return `<h2>⚙️ Семья и данные</h2><section><label>Взрослых<input id="ad" type="number" min="0" max="20" value="${state.adults}"></label><label>Детей<input id="ki" type="number" min="0" max="20" value="${state.kids}"></label><label>Возраст младшего ребёнка, месяцев<input id="ag" type="number" min="0" value="${state.age}"></label><label>Бюджет на месяц<input id="bu" type="number" min="0" value="${state.budget}"></label><label>Тема<select id="th"><option value="dark" ${state.theme==="dark"?"selected":""}>Тёмная</option><option value="light" ${state.theme==="light"?"selected":""}>Светлая</option><option value="system" ${state.theme==="system"?"selected":""}>Системная</option></select></label><button onclick="saveSettings()">Сохранить</button></section><section><h3>Бюджет</h3><div class="metric">${money(spent)}</div><p>из ${money(state.budget)}</p><div class="progress"><i style="width:${state.budget?Math.min(100,spent/state.budget*100):0}%"></i></div><h3>История чеков</h3>${[...state.history].reverse().map(x=>`<div class="item">${esc(x.date)} · ${esc(x.count)} поз. · ${money(x.total)}</div>`).join("")||"Чеков пока нет"}</section><section><h3>☁️ Семейный аккаунт</h3><p id="cloud-status" class="muted">${window.BratikPreview?"Тестовый режим":esc(cloudMessage)}</p>${window.BratikPreview?"<p>Облачный вход отключён в локальной копии.</p>":cloudUser?`<button class="secondary" onclick="cloudLogout()">Выйти</button> <button onclick="resolveCloud()">Сверить копии / повторить</button>`:`<input id="cloud-email" type="email" autocomplete="email" placeholder="Электронная почта"><input id="cloud-password" type="password" autocomplete="current-password" placeholder="Пароль"><button onclick="cloudLogin()">Войти</button>`}</section><section><h3>Резервная копия</h3><button onclick="backup()">Скачать данные</button><label>Восстановить<input type="file" accept="application/json,.json" onchange="restore(this)"></label></section><section><small>Детские блюда рассчитаны на детей от года. Проверяйте аллергены, кости и безопасную консистенцию.</small></section>`}
function saveSettings(){state.adults=Math.max(0,Math.min(20,Number($("ad").value)||0));state.kids=Math.max(0,Math.min(20,Number($("ki").value)||0));state.age=Math.max(0,Number($("ag").value)||0);state.budget=Math.max(0,Number($("bu").value)||0);state.theme=$("th").value;persist();render();toast("Настройки сохранены")}
function backup(){const a=document.createElement("a"),url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:"application/json"}));a.href=url;a.download=`bratik-v7-${dateKey()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function restore(input){try{const file=input.files?.[0];if(!file)return;const data=JSON.parse(await file.text()),next=safeState(data);if(!Array.isArray(data.stock)||!Array.isArray(data.buy))throw new Error("Неверный формат");if(!confirm("Заменить текущие данные резервной копией?"))return;localStorage.setItem("bratik-backup-before-restore",JSON.stringify(state));state=next;persist();render();toast("Данные восстановлены")}catch(e){alert("Не удалось восстановить: "+e.message)}}
function render(){theme();if(page==="menu"||page==="week"||(page==="buy"&&state.weekRequested))ensurePlan();$("nav").innerHTML=tabs.map(([p,icon,label])=>`<button aria-current="${page===p?"page":"false"}" class="${page===p?"active":""}" onclick="go('${p}')"><span>${icon}</span>${label}</button>`).join("");const views={home,stock,scan,buy,menu,week,recipes,settings};$("app").innerHTML=(views[page]||home)()}
async function init(){try{const res=await fetch("./recipes.json",{cache:"no-store"});if(!res.ok)throw new Error("recipes.json не найден");db=await res.json();const errors=C.validateRecipes(db);if(!db.length||errors.length)throw new Error(`Ошибка базы: ${db.length} рецептов, замечаний: ${errors.length}`)}catch(e){$("app").innerHTML=`<section><h3>Не удалось запустить приложение</h3><p>${esc(e.message)}</p></section>`;return}render()}
async function cloudLogin(){try{$("cloud-status").textContent="Вход…";await BratikCloud.login($("cloud-email").value.trim(),$("cloud-password").value)}catch(e){setCloudStatus("Ошибка: "+e.message)}}
async function cloudLogout(){
  try{await BratikCloud.logout()}catch(e){setCloudStatus(e.message)}
}
function storageKey(user=cloudUser){
  return user?KEY+":account:"+user.uid:KEY;
}
function setCloudStatus(message){
  cloudMessage=message;
  for(const id of ["cloud-status","stock-sync-status"]){
    const el=$(id);if(el)el.textContent=message;
  }
}
function scheduleUpload(current){
  clearTimeout(current.timer);
  if(current.ready&&!current.blocked)
    current.timer=setTimeout(()=>pushCloud(current),900);
}
async function pushCloud(current){
  if(session!==current||!current.ready||current.blocked||current.busy||!current.dirty)return;
  current.busy=true;
  const snapshot=JSON.stringify(state);
  setCloudStatus("Отправка в Firebase…");
  try{
    const revision=await BratikCloud.save(JSON.parse(snapshot),current.revision,current.uid);
    if(session!==current)return;
    current.revision=revision;
    localStorage.setItem(storageKey()+":revision",String(revision));
    if(JSON.stringify(state)===snapshot){
      current.dirty=false;
      localStorage.removeItem(storageKey()+":dirty");
    }
    setCloudStatus("Синхронизировано");
  }catch(e){
    if(session!==current)return;
    current.blocked=true;
    current.writeError=e.code||"unknown";
    setCloudStatus(e.code==="bratik/revision-conflict"
      ? "Конфликт версий. Правки на устройстве сохранены. Откройте «Семья → Сверить копии / повторить»."
      : "Изменения пока на устройстве. Ошибка отправки: "+e.message);
  }finally{
    current.busy=false;
    drainCloud(current);
    if(session===current&&current.dirty){
      if(current.retryAfterReconnect)current.blocked=false;
      current.retryAfterReconnect=false;
      scheduleUpload(current);
    }
  }
}
function drainCloud(current){
  const pending=current.pending;
  current.pending=null;
  if(pending)receiveCloud(current,pending);
}
async function refreshCloud(){
  const current=session;
  if(!current?.ready||current.refreshing||!navigator.onLine)return;
  current.refreshing=true;
  try{
    const remote=await BratikCloud.loadVersion(current.uid);
    if(session!==current)return;
    receiveCloud(current,remote);
    subscribe(current);
    if(current.dirty&&!current.busy&&remote.revision===current.revision&&
       ["unavailable","deadline-exceeded","cancelled"].includes(current.writeError)){
      current.blocked=false;
      scheduleUpload(current);
    }
  }catch{
    // Keep the on-device queue and its diagnostic status on a failed read.
  }finally{current.refreshing=false}
}
function applyCloud(current,remote){
  if(!Array.isArray(remote.state?.stock)||!Array.isArray(remote.state?.buy))
    throw new Error("Неверный формат облачных данных");
  if(page==="scan")readScanRows();
  const formIds=page==="stock"?["stn","stq","stu","stc"]:page==="buy"?["byn","byq","byu","byc"]:[];
  const draft=formIds.map(id=>[id,$(id)?.value]);
  const focused=document.activeElement?.id;
  localStorage.setItem(storageKey()+":backup",JSON.stringify(state));
  state=safeState(remote.state);
  current.revision=remote.revision;
  current.dirty=false;
  localStorage.removeItem(storageKey()+":dirty");
  localStorage.setItem(storageKey()+":revision",String(remote.revision));
  persist(false);
  render();
  for(const [id,value] of draft)if(value!==undefined&&$(id))$(id).value=value;
  if(formIds.includes(focused))$(focused)?.focus({preventScroll:true});
}
function receiveCloud(current,remote){
  if(session!==current||remote.revision<=current.revision)return;
  if(current.busy){
    if(!current.pending||remote.revision>current.pending.revision)current.pending=remote;
    return;
  }
  if(current.dirty){
    current.blocked=true;
    setCloudStatus(`Конфликт версий (устройство: ${current.revision}, Firebase: ${remote.revision}). Правки сохранены. Откройте «Семья → Сверить копии / повторить».`);
    return;
  }
  try{
    applyCloud(current,remote);
    setCloudStatus("Получены изменения из Firebase.");
  }catch(e){setCloudStatus(e.message)}
}
async function resolveCloud(){
  const current=session;
  if(!current||current.busy)return;
  current.busy=true;
  try{
    const remote=await BratikCloud.loadVersion(current.uid);
    if(session!==current)return;
    if(remote.state&&current.dirty&&current.revision!==remote.revision){
      if(confirm("Принять облачную копию? Текущая копия будет сохранена как резервная.")){
        applyCloud(current,remote);
      }else if(confirm("Отправить локальную копию поверх облачной?")){
        current.revision=remote.revision;
      }else return;
    }else if(remote.state&&!current.dirty){
      applyCloud(current,remote);
    }else if(!remote.state&&!current.dirty){
      if(!confirm("Облако пусто. Начать синхронизацию данных этого аккаунта?"))return;
      current.dirty=true;
      localStorage.setItem(storageKey()+":dirty","1");
    }
    current.ready=true;
    current.blocked=false;
    subscribe(current);
    setCloudStatus("Синхронизация подключена");
    scheduleUpload(current);
  }catch(e){if(session===current)setCloudStatus(e.message)}
  finally{current.busy=false;drainCloud(current)}
}
function subscribe(current){
  if(current.unsubscribe)return;
  current.unsubscribe=BratikCloud.subscribeVersion(
    data=>receiveCloud(current,data),
    error=>{if(session===current){current.unsubscribe=null;current.blocked=true;setCloudStatus(error.message)}},
    current.uid
  );
}
function setupCloud(){
  if(!window.BratikCloud||setupCloud.done)return;
  setupCloud.done=true;
  BratikCloud.onUser(async user=>{
    if(session){clearTimeout(session.timer);session.unsubscribe?.()}
    scanGeneration++;scanRows=[];scanInfo=null;scanFile=null;setPreview("");
    cloudUser=user;
    const key=storageKey();
    try{state=safeState(JSON.parse(localStorage.getItem(key)||"{}"))}
    catch{state=safeState({})}
    const current=user?{
      uid:user.uid,revision:Number(localStorage.getItem(key+":revision")||0),
      dirty:localStorage.getItem(key+":dirty")==="1",ready:false,blocked:false
    }:null;
    session=current;
    setCloudStatus(user?"Загрузка семейных данных…":"Войдите в семейный аккаунт");
    if(page!=="settings")page="home";
    render();
    if(!current)return;
    try{
      const remote=await BratikCloud.loadVersion(current.uid);
      if(session!==current)return;
      if(remote.state){
        if(!current.dirty)applyCloud(current,remote);
        else if(remote.revision!==current.revision){
          current.blocked=true;
          setCloudStatus("Конфликт копий. Локальные изменения сохранены.");
        }
        current.ready=true;
        if(!current.blocked)setCloudStatus("Синхронизация подключена");
        subscribe(current);
        scheduleUpload(current);
      }else setCloudStatus("Облако пусто. Для подключения нажмите «Сверить копии / повторить».");
    }catch(e){if(session===current)setCloudStatus("Облако недоступно: "+e.message)}
  });
}
window.addEventListener("bratik-cloud-ready",setupCloud,{once:true});
window.addEventListener("pageshow",refreshCloud);
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden)refreshCloud();
});
if(window.BratikEmulator)setInterval(()=>{
  if(!document.hidden)refreshCloud();
},15000);
window.addEventListener("online",()=>{
  if(session?.ready&&session.dirty) {
    if(session.busy){
      session.retryAfterReconnect=true;
      return;
    }
    session.blocked=false;
    scheduleUpload(session);
  }
});
if(window.BratikCloud)setupCloud();
theme();init();
