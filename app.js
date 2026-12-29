"use strict";
const $=s=>document.querySelector(s);
const REFRESH_MS=1800000; // 30 minut pomiędzy automatycznymi kontrolami planu.
const routeList=[['plan','CalendarDays','Mój plan'],['zjazdy','CalendarRange','Zjazdy'],['online','MonitorPlay','Online'],['kontakty','UsersRound','Kontakty']];
const I=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
function btn(action,icon,title,style='ico',text='',v=''){
  return `<button type="button" class="${style}" data-do="${action}" data-value="${esc(v)}" aria-label="${esc(title)}" title="${esc(title)}">${icon?I(icon):''}${text?'<span>'+esc(text)+'</span>':''}</button>`;
}
const storagePrefix='apol2:'+new URL('./',location.href).pathname+':';
const store={get(key){try{return JSON.parse(localStorage.getItem(storagePrefix+key))}catch{return null}},
 set(key,v){try{localStorage.setItem(storagePrefix+key,JSON.stringify(v))}catch{}}};
function theme(dark){
  document.documentElement.dataset.mode=dark?'dark':'light';
  $('#theme').innerHTML=I(dark?'Sun':'Moon',20);
  $('#theme').title=dark?'Jasny motyw':'Ciemny motyw';
  $('meta[name=theme-color]').content=dark?'#122423':'#07594b';
}
let toastId;
function toast(message){
  $('#toast').textContent=message;$('#toast').hidden=false;
  clearTimeout(toastId);toastId=setTimeout(()=>$('#toast').hidden=true,3800);
}
function modal(title,content){
  $('#modalName').textContent=title;
  $('#dialogBody').innerHTML=content;
  if(!$('#modal').open)$('#modal').showModal();
  $('#modal').scrollTop=0;
}
const closeModal=()=>$('#modal').close();
let profiles=[],contacts=[],sel,profile,loaded,rows=[],byDay=new Map(),trips=[],focusDay='',month='',tab='plan',query='',fetchSerial=0,lastSync;
let netError=false,ready=false,loading=false,stickyDate=false;
const now=()=>clock();
const isoMonth=d=>d.slice(0,7)+'-01';
let waiting=false,lastDownload=null,catalog=null;
const keyCache=id=>'apol-pages-v2-'+id;
function navigation(){
  const target=location.hash.slice(1);
  tab=routeList.some(x=>x[0]===target)||target==='instalacja'?target:'plan';
  $('#nav').innerHTML=routeList.map(([key,icon,label])=>`<a href="#${key}" ${key===tab?'aria-current="page"':''}>${I(icon,19)}${key==='zjazdy'&&weekly()?'Tygodnie':label}</a>`).join('');
}
const modeOf=p=>p.mode||'Niestacjonarne';
const levelName=d=>({'1':'I stopień','2':'II stopień',inz:'I stopień inżynierski',podyplomowe:'Podyplomowe',erasmus:'Erasmus'})[d]||d;
const groupName=g=>g==='Wszystkie'?'Wszystkie grupy':'Grupa '+g;
const hasPlan=p=>p.available!==false;
const sourceURL='https://wu.apol.edu.pl/wu/extPages/prezentacja_harmonogramu_zajec/index.html';
function updateProfile(){
  if(!profile)return;
  const details=[modeOf(profile),levelName(profile.degree),profile.year.split(' (')[0]].join(' · ');
  const choice=hasPlan(profile)?groupName(sel.grupa)+(sel.jezyk?' · '+sel.jezyk:''):'Zmień rocznik';
  const actions=hasPlan(profile)?btn('share','Share2','Udostępnij plan grupy','ico','') + btn('export','CalendarPlus','Eksportuj plan','btn outlined','Eksportuj'):'';
  $('#profile').innerHTML=`<button data-do="profile" class="user" aria-label="Wybierz kierunek i grupę">
    <span><b>${esc(profile.name)}</b><span class="division"></span><span class="year">${esc(details)}</span></span>
    <span class="group">${esc(choice)}${I('ChevronDown',16)}</span></button>
    <div class="tools">${actions}</div>`;
}
function statusLine(){
  if(!profile){$('#status').textContent=loading?'Ładowanie profili…':'Brak danych.';return}
  const pretty=x=>x?new Date(x).toLocaleString('pl-PL',{timeZone:zone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
  const date=lastDownload;
  $('#preview').hidden=loaded?.snapshot!==true;
  if(!hasPlan(profile)){
    $('#notice').innerHTML='';
    $('#status').innerHTML=btn('refresh','RefreshCw','Odśwież katalog')+'<span>'+(netError?'Kopia katalogu na urządzeniu':loading?'Sprawdzanie katalogu…':'Katalog kierunków · '+pretty(date))+'</span>';
    return;
  }
  const notice=netError||!navigator.onLine?'Brak potwierdzenia z GitHub Pages.':'';
  $('#notice').innerHTML=notice&&loaded?`<div class="warning">${I('Info')}<span>${notice} Widzisz ostatnią dostępną wersję.</span>${btn('refresh','RefreshCw','Odśwież')}</div>`:'';
  $('#status').innerHTML=`${btn('refresh','RefreshCw','Pobierz najnowszy plan z serwera')}<span>${loaded?.snapshot?'Kopia początkowa':(netError?'Kopia na urządzeniu':'Sprawdzono stronę '+pretty(date))} · Zmiana planu ${pretty(loaded?.updatedAt)}</span>`;
}
function activeRows(){
  const c=now();
  return (byDay.get(c.day)||[]).filter(r=>r.od<=c.time&&r.do>c.time);
}
function upcoming(){
  const c=now();
  return trips.find(z=>z.items.some(r=>r.data>c.day||r.data===c.day&&r.do>c.time));
}
function choose(day,sticky=true){
  focusDay=day;month=isoMonth(day);stickyDate=sticky;
}
// W trybie stacjonarnym grupuj zajęcia według tygodni od poniedziałku.
function weekly(){
  return profile?.mode==='Stacjonarne';
}
function schoolWeeks(byDay){
  const blocks=new Map();
  for(const [d,entries] of byDay){
    const monday=shift(d,-((atNoon(d).getUTCDay()+6)%7));
    if(!blocks.has(monday))blocks.set(monday,{dates:[],items:[]});
    const week=blocks.get(monday);
    week.dates.push(d);week.items.push(...entries);
  }
  return [...blocks.values()];
}
const seminarRow=x=>/^seminarium/i.test(x.typ)||/^seminarium\b/i.test(x.przedmiot);
function recalc(reset){
  const source=loaded?.zajecia||[];
  const eligible=sel.seminar?source.filter(x=>!seminarRow(x)||x.grupa===sel.seminar):source;
  rows=sel.grupa==='Wszystkie'
    ?eligible.filter(x=>!sel.jezyk||!x.languages||x.languages.includes(sel.jezyk))
    :selectClasses(eligible,sel);
  byDay=daysOf(rows);
  trips=weekly()?schoolWeeks(byDay):weekends(byDay);
  if(reset||!stickyDate){
    const c=now(),next=rows.find(x=>x.data>c.day||x.data===c.day&&x.do>c.time);
    choose(byDay.has(c.day)?c.day:((weekly()?next?.data:upcoming()?.dates[0])||next?.data||c.day),false);
  }
}
function banner(){
  const z=upcoming(), current=now(), live=activeRows(), first=rows.find(r=>r.data>current.day||r.data===current.day&&r.do>current.time);
  let title='',label='',meta='',action='',tag='';
  if(live.length){
    const x=live[0];
    label='Teraz trwają zajęcia';title=x.przedmiot;
    meta=`${I('Clock3',16)} ${esc(x.od)}–${esc(x.do)} &nbsp;·&nbsp; ${esc(x.sala||'Sala niepodana')}${live.length>1?' · Równocześnie '+live.length+' zajęć':''}`;
    action=btn('day','CalendarDays','Dzisiejszy plan','cta','Dzisiejszy plan',current.day);
  } else if(first?.data===current.day){
    label='Dzisiaj o '+first.od;title=first.przedmiot;
    meta=I('Clock3',16)+' <span id="untilClass" data-start="'+esc(first.od)+'"></span> · '+esc(online(first)?'Online':first.sala||'Sala niepodana');
    action=btn('day','CalendarDays','Dzisiejszy plan','cta','Dzisiejszy plan',current.day);
  } else if(z) {
    const n=diffDays(z.dates[0],current.day);
    label=weekly()?(n<=0?'Ten tydzień':'Najbliższy tydzień'):(n<=0?'Trwa zjazd':'Najbliższy zjazd');
    tag=n>0?(n===1?'Jutro':'Za '+n+' dni'):(n===0?'Dzisiaj':'');
    title=rangeName(z.dates);
    const start=z.dates[0],end=z.dates.at(-1);
    meta=`${I('CalendarDays',17)} ${cap(weekday(start))}${start===end?'':' – '+weekday(end)}<i></i>${z.items.length} ${countName(z.items.length)}`;
    const show=weekly()?'Zobacz plan tygodnia':'Zobacz plan zjazdu';
    action=btn('trip','ArrowRight',show,'cta',show,start);
  } else if(first) {
    label='Następne zajęcia';title=first.przedmiot;
    meta=dateName(first.data)+' · '+first.od+'–'+first.do;
    action=btn('day','CalendarDays','Pokaż dzień','cta','Pokaż dzień',first.data);
  } else {
    label='Twój plan';title='Brak kolejnych zajęć';meta='Możesz przejrzeć zakończone zajęcia.';
    const show=weekly()?'Zobacz tygodnie':'Zobacz zjazdy';
    action=btn('goTrips','ArrowRight',show,'cta',show);
  }
  return `<section class="banner"><div><div class="eyebrow"><span class="signal"></span>${label}${tag?'<b>'+tag+'</b>':''}</div>
    <h1 class="${title.length>24?'long':''}">${esc(title)}</h1><p>${meta}</p>${action}</div></section>`;
}
const countName=n=>n===1?'zajęcie':n%10>=2&&n%10<=4&&!(n%100>=12&&n%100<=14)?'zajęcia':'zajęć';
function cards(items){
  return items.map(x=>{
    const current=now(),isLive=x.data===current.day&&x.od<=current.time&&x.do>current.time;
    const type=online(x)?'remote':/wykład/i.test(x.typ)?'lecture':/język/i.test(x.typ)?'lang':'work';
    const kind=(x.typ==='--'||!x.typ?'Zajęcia':x.typ.replace(/\s*-\s*KNO/i,''));
    const who=x.dydaktyk&&x.dydaktyk!=='brak nauczyciela'?x.dydaktyk:'';
    const place=online(x)?'Online':x.sala||'Sprawdź salę w WU';
    return `<article class="lesson ${type} ${isLive?'live':''}">
     <div class="time"><b>${esc(x.od)}</b><small>${esc(x.do)}</small></div>
     <div class="cardBody"><div class="labels"><span class="type">${esc(kind)}${online(x)?' · KNO':''}</span>
      ${x.status?'<span class="sub">'+esc(cap(x.status))+'</span>':''}
      ${x.verify?'<span class="sub">Sprawdź grupę w WU</span>':''}
      ${isLive?'<span class="liveTag">W trakcie</span>':''}</div>
      <h3>${esc(x.przedmiot)}</h3>
      <div class="details">${who?'<span>'+I('UserRound',15)+esc(who)+'</span>':''}<span>${I(online(x)?'Video':'MapPin',15)}${esc(place)}</span>${x.godziny?'<span>'+esc(x.godziny)+' godz. dyd.</span>':''}</div>
      ${sel.grupa==='Wszystkie'||(!sel.jezyk&&x.languages)||x.verify||seminarRow(x)?'<small>'+esc(x.grupa)+'</small>':''}
      ${isLive?`<div class="progress" data-index="${rows.indexOf(x)}"><progress max="100"></progress><small></small></div>`:''}</div>
    </article>`;
  }).join('');
}
function calendar(){
  const start=shift(month,-((atNoon(month).getUTCDay()+6)%7)), d=atNoon(month);
  const end=iso(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)));
  const count=7*Math.ceil((diffDays(end,start)+1)/7),today=now().day;
  return `<section class="box cal"><div class="split"><h3>${cap(fmt(month,{month:'long',year:'numeric'}))}</h3>
    <div class="arrows">${btn('monthPrev','ChevronLeft','Poprzedni miesiąc')+btn('monthNext','ChevronRight','Następny miesiąc')}</div></div>
    <div class="grid">${['Pn','Wt','Śr','Cz','Pt','So','Nd'].map(s=>'<small>'+s+'</small>').join('')}
    ${Array.from({length:count},(_,i)=>{
      const date=shift(start,i),list=byDay.get(date)||[],normal=list.some(x=>!online(x)),kno=list.some(online);
      return `<button class="day ${isoMonth(date)!==month?'other':''} ${date===today?'today':''}" aria-pressed="${date===focusDay}" aria-label="${dateName(date)}, zajęć ${list.length}" data-do="day" data-value="${date}">${+date.slice(-2)}<span>${normal?'<i></i>':''}${kno?'<i class="purple"></i>':''}</span></button>`;
    }).join('')}</div>
    <div class="legend"><span><i></i>Na uczelni</span><span><i class="purple"></i>Online</span></div></section>`;
}
function canteen(){
  const date=focusDay;
  if(!trips.some(t=>t.dates.includes(date)))return '';
  return `<section class="box food"><h3>${I('Utensils')} Stołówka <small>${shortDate(date)}</small></h3>${meals(date).map(([m,s,e])=>`<p><span>${m}</span><b>${s}–${e}</b></p>`).join('')}<small id="mealTimer"></small></section>`;
}
function soonOnline(){
  const c=now(),next=rows.find(x=>online(x)&&(x.data>c.day||x.data===c.day&&x.do>c.time));
  return next?`<button class="box next" data-do="day" data-value="${next.data}">
  <span>${I('MonitorPlay',17)} Najbliższe online ${I('ArrowUpRight',17)}</span><b>${esc(next.przedmiot)}</b><small>${dateName(next.data)} · ${next.od}–${next.do}</small></button>`:'';
}
function agenda(){
  const list=byDay.get(focusDay)||[];
  return `<section id="agenda"><div class="split heading"><h2>${cap(weekday(focusDay))}, ${dateName(focusDay)}</h2>
    <div class="arrows">${btn('prev','ChevronLeft','Poprzedni dzień z zajęciami')+btn('next','ChevronRight','Następny dzień z zajęciami')}</div></div>
    ${list.length?cards(list):`<div class="box empty">${I('CalendarCheck',28)}<h3>Tego dnia nie ma zajęć</h3>${btn('reset','CalendarDays','Wróć do planu','btn primary','Wróć do planu')}</div>`}</section>`;
}
function home(){
  return `${banner()}<div class="cols"><div><div class="split sectionTitle"><h2>Plan zajęć</h2><div class="tools">${btn('showCal','CalendarDays','Wybierz dzień','ico thin onlySmall')+btn('today','','Dzisiaj','btn thin','Dzisiaj')+btn('search','Search','Szukaj w planie','ico thin')}</div></div>
  ${agenda()}</div><aside>${calendar()+soonOnline()+canteen()}</aside></div>`;
}
function groupsHtml(list){
  return [...daysOf(list)].map(([day,items])=>`<div class="split heading"><h2>${cap(weekday(day))}, ${dateName(day)} ${day.slice(0,4)}</h2></div>${cards(items)}`).join('') || '<p class="empty">Brak pasujących zajęć.</p>';
}
function tripView(){
  const today=now().day;
  const labels=[['Nadchodzące',false],['Zakończone',true]];
  return `<div class="sectionTitle"><h1>${weekly()?'Tygodnie':'Zjazdy'}</h1></div>${labels.map(([label,old])=>{
   const data=trips.filter(z=>(z.dates.at(-1)<today)===old);
   if(!data.length)return '';
   if(old)data.reverse();
   return `<h3 class="groupTitle">${label}</h3><div class="tripGrid">${data.map(z=>`<button class="box trip" data-do="trip" data-value="${z.dates[0]}"><span class="tripicon">${I('CalendarRange',22)}</span><span><b>${rangeName(z.dates)} ${z.dates.at(-1).slice(0,4)}</b><small>${z.items.length} ${countName(z.items.length)} · ${z.items.filter(online).length} online</small></span>${I('ChevronRight')}</button>`).join('')}</div>`;
  }).join('')||'<p class="empty">Brak zajęć w tym widoku.</p>'}`;
}
function contactList(){
  const people=new Map();
  for(const x of rows){
    if(!x.dydaktyk||x.dydaktyk==='brak nauczyciela')continue;
    if(!people.has(x.dydaktyk))people.set(x.dydaktyk,new Set());
    people.get(x.dydaktyk).add(x.przedmiot);
  }
  return [...people.keys()].sort((a,b)=>a.localeCompare(b,'pl')).map(name=>{
    const subject=[...people.get(name)].join(' · ');
    if(!matches([name,subject]))return '';
    const c=contactFor(contacts,name);
    return `<article class="box contact"><h3>${esc(name)}</h3><p>${esc(subject)}</p>${c?`<p>${esc(c.room)} · ${esc(c.hours)}</p>
      <div class="details"><a href="mailto:${esc(c.email)}">${I('Mail',16)} ${esc(c.email)}</a>${c.phone?`<a href="tel:${c.phone.replace(/\D/g,'')}">${I('Phone',16)}${esc(c.phone)}</a>`:''}</div>`:''}</article>`;
  }).join('')||'<p class="empty">Brak pasujących prowadzących.</p>';
}
const matches=fields=>fields.join(' ').toLocaleLowerCase('pl').includes(query.trim().toLocaleLowerCase('pl'));
const searchInput=()=>`<label class="find">${I('Search')}<input type="search" value="${esc(query)}" placeholder="${tab==='kontakty'?'Nazwisko lub przedmiot':'Przedmiot, sala lub prowadzący'}" aria-label="Wyszukaj"></label>`;
function searchResults(){
  if(tab==='kontakty')return contactList();
  const data=rows.filter(x=>(tab!=='online'||online(x))&&matches([x.przedmiot,x.dydaktyk,x.sala,x.data,x.typ]));
  const c=now(),done=x=>x.data<c.day||x.data===c.day&&x.do<=c.time;
  const past=data.filter(done),future=data.filter(x=>!done(x));
  const output=groupsHtml(future);
  return (future.length||!past.length?output:'')+(past.length?`<details class="past" ${query?'open':''}><summary>Zakończone zajęcia (${past.length})</summary>${groupsHtml(past)}</details>`:'');
}
function auxiliary(){
  const people=tab==='kontakty';
  return `<div class="sectionTitle"><h1>${people?'Kontakty':tab==='online'?'Zajęcia online':'Szukaj w planie'}</h1></div>${searchInput()}<div id="results" class="${people?'tripGrid':'fullList'}">${searchResults()}</div>`;
}
function showTrip(first){
  const z=trips.find(x=>x.dates[0]===first);
  if(!z)return;
  modal((weekly()?'Tydzień · ':'Zjazd · ')+rangeName(z.dates),z.dates.map(day=>`<div class="split heading"><h2>${cap(weekday(day))}, ${dateName(day)}</h2>${btn('day','ArrowRight','Przejdź do dnia','ico thin','',day)}</div>${cards(byDay.get(day))}`).join('')+btn('print','Printer','Drukuj plan','btn outlined','Drukuj plan'));
  tick();
}

let promptEvent=null,installedThisSession=false;
const isIOS=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const isApp=()=>installedThisSession||matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function installContent(){
  const platform=isIOS()?'ios':/android/i.test(navigator.userAgent)?'android':'desktop';
  const guides=[
    ['ios','Smartphone','iPhone i iPad · Safari',['Otwórz tę stronę w Safari.','Stuknij <b>Udostępnij</b> (kwadrat ze strzałką). Czasem znajduje się w menu •••.','Wybierz <b>Dodaj do ekranu początkowego</b>. Jeśli pojawi się opcja otwierania jako aplikacji webowej, włącz ją.','Sprawdź nazwę i wybierz <b>Dodaj</b>.']],
    ['android','Smartphone','Android · Chrome lub Edge',['Otwórz stronę w Chrome lub Edge i dotknij menu •••.','W Chrome poszukaj <b>Zainstaluj i utwórz skrót</b>, a następnie <b>Zainstaluj</b>. W zależności od przeglądarki możesz też zobaczyć <b>Dodaj do ekranu głównego</b> lub <b>Zainstaluj aplikację</b>.','Potwierdź instalację i otwórz Plan APol z ekranu głównego.']],
    ['desktop','Monitor','Komputer · Chrome lub Edge',['Kliknij ikonę instalacji w pasku adresu lub otwórz menu •••.','W Chrome wybierz <b>Przesyłaj, zapisuj i udostępniaj</b>, a potem <b>Zainstaluj stronę jako aplikację</b>. W Edge szukaj opcji instalacji w sekcji <b>Aplikacje</b>.','Potwierdź instalację, aby otwierać plan w osobnym oknie.']]
  ];
  return `<p class="lead">Otwieraj plan z ikony na swoim urządzeniu. Wcześniej pobrane zajęcia możesz sprawdzić także bez internetu. To nieoficjalny plan studencki.</p>
    ${isApp()?'<p class="warning">Korzystasz już z zainstalowanej aplikacji.</p>':''}
    ${/FBAN|FBAV|Instagram|WhatsApp|Messenger|; wv\)/i.test(navigator.userAgent)?'<p class="warning">Otwórz link w przeglądarce poza komunikatorem.</p>':''}
    <button class="btn primary" id="native" data-do="native" ${promptEvent&&!isApp()?'':'hidden'}>${I('Download')} Zainstaluj teraz</button>
    <p role="status" id="installMessage"></p>
    ${guides.sort((a,b)=>Number(b[0]===platform)-Number(a[0]===platform)).map(([p,icon,name,steps])=>`<details class="guide" ${p===platform?'open':''}><summary>${I(icon,20)} ${name}${I('ChevronDown')}</summary><ol>${steps.map(s=>'<li>'+s+'</li>').join('')}</ol></details>`).join('')}
    <p class="hint">Możliwość instalacji zależy od przeglądarki. Po powrocie do sieci aplikacja pobierze aktualny plan. Czas zmiany dotyczy zajęć. W razie wątpliwości sprawdź plan w Wirtualnej Uczelni.</p>
    <a class="btn outlined" href="./Plan_APol_student.pdf" target="_blank" rel="noopener">Instrukcja dla studentów (PDF)</a>`;
}
function installation(){
  return `<div class="installPage"><div class="banner"><div><div class="eyebrow">Plan APol</div><h1>Instalacja</h1></div></div><div class="box">${installContent()}<a href="#plan" class="btn primary">Otwórz plan ${I('ArrowRight')}</a></div></div>`;
}
function refreshInstall(){
  $('#install').hidden=isApp();
  if($('#native'))$('#native').hidden=!promptEvent||isApp();
}
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptEvent=event;refreshInstall()});
window.addEventListener('appinstalled',()=>{
  installedThisSession=true;promptEvent=null;refreshInstall();closeModal();
  if(tab==='instalacja')render();
  toast('Zainstalowano Plan APol');
});
async function install(){
  if(!promptEvent||isApp())return;
  const event=promptEvent;promptEvent=null;refreshInstall();
  const msg=$('#installMessage');
  try{
    await event.prompt();const {outcome}=await event.userChoice;
    msg.textContent=outcome==='accepted'?'Zaakceptowano instalację.':'Anulowano instalację. Możesz skorzystać z instrukcji poniżej.';
  }catch{msg.textContent='Skorzystaj z poniższej instrukcji.'}
}
const opts=(list,selected)=>list.map(([val,label])=>`<option value="${esc(val)}" ${selected===val?'selected':''}>${esc(label)}</option>`).join('');
const unique=a=>[...new Set(a)];
// Pozycje bez zajęć są dostępne, ale nie zasłaniają planów z terminami.
function sortedOptions(list,selected){
  const active=list.filter(x=>x[2]),other=list.filter(x=>!x[2]);
  if(!other.length)return opts(active,selected);
  const group=(title,rows)=>rows.length?`<optgroup label="${title}">${opts(rows,selected)}</optgroup>`:'';
  return group('Z planem',active)+group('Bez zajęć w tym okresie',other);
}
function profileModal(){
  const modes=unique(profiles.map(modeOf)).sort((a,b)=>a.localeCompare(b,'pl'));
  modal('Twój plan',`<form id="selection">
    <div class="studyType"><label>Tryb studiów<select id="studyMode">${opts(modes.map(m=>[m,m]),modeOf(profile))}</select></label>
    <label>Poziom studiów<select id="level"></select></label></div>
    <label>Kierunek<select id="course"></select></label>
    <small id="courseName"></small>
    <label>Rok studiów / rocznik<select id="year"></select></label>
    <small id="faculty"></small>
    <div id="noDates" hidden role="status">Ten rocznik nie ma zajęć w pobranym okresie. Możesz wybrać inny rocznik lub sprawdzić terminy w WU.</div>
    <div id="subgroups">
      <label>Grupa dziekańska<select id="group"></select></label>
      <label>Grupa językowa<select id="language"></select></label><small id="teacher"></small>
      <label id="semLabel" hidden>Seminarium<select id="sem"></select></label><small id="semText"></small>
    </div><button class="btn primary" id="showPlan">Pokaż plan</button></form>`);
  const chosen=()=>profiles.find(q=>q.id===$('#year').value);
  const byMode=()=>profiles.filter(x=>modeOf(x)===$('#studyMode').value);
  const byLevel=()=>byMode().filter(x=>x.degree===$('#level').value);
  function groups(){
    const p=chosen();
    $('#courseName').textContent=p.name.length>(matchMedia('(max-width: 380px)').matches?23:34)?p.name:'';
    $('#faculty').textContent=p.faculty||'';
    $('#noDates').hidden=hasPlan(p);
    $('#subgroups').hidden=!hasPlan(p);
    $('#showPlan').textContent=hasPlan(p)?'Pokaż plan':'Sprawdź rocznik';
    $('#group').innerHTML=opts(p.groups.map(g=>[g,groupName(g)]),p===profile?sel.grupa:'');
    const seminars=p.seminars||((p===profile)?unique((loaded?.zajecia||[]).filter(seminarRow).map(x=>x.grupa)):[]);
    $('#semLabel').hidden=!seminars.length;
    $('#sem').innerHTML=opts([['','Wszystkie seminaria'],...seminars.map(t=>[t,t])],p===profile?sel.seminar:'');
    const displaySem=()=>$('#semText').textContent=$('#sem').value;
    $('#sem').onchange=displaySem;displaySem();
    language();
  }
  function language(){
    const p=chosen(),division=$('#group').value[0];
    const langs=p.languages.filter(x=>!x.includes('(gr.')||x.includes('(gr. '+division+')'));
    $('#language').disabled=!langs.length;
    $('#language').innerHTML=opts(langs.length?[['','Wszystkie lektoraty'],...langs.map(l=>[l,l])]:[['','Brak lektoratów']],p===profile?sel.jezyk:'');
    const showTeacher=()=>$('#teacher').textContent=p.teachers?.[$('#language').value]||$('#language').value||'';
    $('#language').onchange=showTeacher;showTeacher();
  }
  function years(){
    const q=byLevel().filter(x=>x.name===$('#course').value).sort((a,b)=>(b.yearStart||0)-(a.yearStart||0));
    const label=p=>{
      if(!q.some(x=>x.id!==p.id&&x.year===p.year))return p.year;
      const abbr=p.faculty.split(' ').filter(x=>x!=='i').map(x=>x[0]).join('');
      return p.year+' · '+abbr;
    };
    $('#year').innerHTML=sortedOptions(q.map(x=>[x.id,label(x),hasPlan(x)]),sel.profileId);
    groups();
  }
  function courses(){
    const q=byLevel();
    const names=unique(q.map(x=>x.name)).sort((a,b)=>a.localeCompare(b,'pl'));
    const previous=$('#course').value||profile.name;
    const usePrevious=q.some(x=>x.name===previous&&hasPlan(x))||!q.some(hasPlan)||q.includes(profile);
    $('#course').innerHTML=sortedOptions(names.map(n=>[n,n,q.some(x=>x.name===n&&hasPlan(x))]),usePrevious?previous:'');
    years();
  }
  function levels(){
    const q=byMode();
    const list=['1','2','inz','podyplomowe','erasmus'].filter(v=>q.some(x=>x.degree===v));
    $('#level').innerHTML=sortedOptions(list.map(v=>[v,levelName(v),q.some(x=>x.degree===v&&hasPlan(x))]),$('#level').value||profile.degree);
    courses();
  }
  levels();
  $('#studyMode').onchange=levels;$('#level').onchange=courses;$('#course').onchange=years;$('#year').onchange=groups;$('#group').onchange=language;
  $('#selection').onsubmit=e=>{
    e.preventDefault();
    if(!chosen()){closeModal();profileModal();return}
    const next={profileId:$('#year').value,grupa:$('#group').value,jezyk:$('#language').value,seminar:$('#sem').value};
    closeModal();query='';stickyDate=false;
    if(location.protocol!=='file:')history.replaceState(null,'',location.pathname+'#plan');
    else location.hash='plan';
    switchProfile(next);
  };
}
function share(){
  const link=new URL('./',location.href);
  link.searchParams.set('p',sel.profileId);link.searchParams.set('g',sel.grupa);link.searchParams.set('l',sel.jezyk);
  if(sel.seminar)link.searchParams.set('s',sel.seminar);
  modal('Udostępnij plan',`<p class="lead">Link ustawia kierunek, rocznik i wybrane grupy na urządzeniu odbiorcy.</p><input aria-label="Link do grupy" id="shareUrl" readonly value="${esc(link.href)}">${btn('copy','Copy','Kopiuj link','btn primary','Kopiuj link')}`);
}
function downloadICS(){
  const data=calendarFile(rows,sel.profileId),a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type:'text/calendar;charset=utf-8'}));
  a.download='plan-'+sel.profileId+'-'+sel.grupa+'.ics';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function render(){
  updateProfile();refreshInstall();statusLine();
  const main=$('#view');
  $('#profile').hidden=tab==='instalacja';$('#notice').hidden=tab==='instalacja';
  if(tab==='instalacja'){main.innerHTML=installation();return}
  if(waiting&&!profile){
    main.innerHTML='<section class="banner"><div><div class="eyebrow">Plan APol</div><h1>Czekamy na pierwszy plan</h1><p>Strona działa. Zajęcia pojawią się po synchronizacji z uczelnią.</p></div></section><div class="box">'+btn('refresh','RefreshCw','Odśwież','btn primary','Odśwież')+'</div>';
    $('#status').textContent='Oczekiwanie na dane';return
  }
  if(profile&&!hasPlan(profile)){
    main.innerHTML=`<section class="box empty noPlan"><h2>Brak zajęć w pobranym okresie</h2>
      <p>${esc(profile.name)} · ${esc(profile.year)}<br>${esc(profile.faculty||'')}</p>
      <p>Aplikacja pobiera plan od 14 dni wstecz do 210 dni naprzód. Inne daty możesz sprawdzić w Wirtualnej Uczelni.</p>
      <a class="link" href="${sourceURL}" target="_blank" rel="noopener">Otwórz harmonogram APol ↗</a>
      ${btn('profile','CalendarDays','Zmień rocznik','btn primary','Wybierz inny rocznik')}</section>`;
    return;
  }
  if(!profile||!loaded){
    main.innerHTML=loading?'<div class="empty">Wczytywanie planu…</div>':`<div class="box empty"><h2>Plan jest teraz niedostępny</h2><p>Sprawdź połączenie lub wybierz inny rocznik.</p>${btn('refresh','RefreshCw','Spróbuj ponownie','btn primary','Spróbuj ponownie')}</div>`;
    return;
  }
  main.innerHTML=tab==='plan'?home():tab==='zjazdy'?tripView():auxiliary();
  tick();
}
function tick(){
  const c=now();
  const next=$('#untilClass');
  if(next)next.textContent='Za '+timer(Math.max(0,sec(next.dataset.start)-c.seconds));
  document.querySelectorAll('.progress').forEach(el=>{
    const row=rows[Number(el.dataset.index)];if(!row)return;
    const s=sec(row.od),e=sec(row.do),b=bell(row,c.seconds);
    el.querySelector('progress').value=Math.min(100,Math.max(0,100*(c.seconds-s)/(e-s)));
    el.querySelector('small').textContent='Do końca '+timer(Math.max(e-c.seconds,0))+(b?(b[0]>c.seconds?' · Przerwa za '+timer(b[0]-c.seconds):' · Powrót za '+timer(b[1]-c.seconds)):'');
  });
  const mt=$('#mealTimer');
  if(mt&&focusDay===c.day){
    const meal=meals(c.day).find(([,s,e])=>sec(e)>c.seconds);
    if(meal)mt.textContent=meal[0]+(c.seconds<sec(meal[1])?' za '+timer(sec(meal[1])-c.seconds):' do końca '+timer(sec(meal[2])-c.seconds));
    else if(trips.some(z=>z.dates.includes(shift(c.day,1))))mt.textContent='Śniadanie jutro za '+timer(86400-c.seconds+sec(meals(shift(c.day,1))[0][1]));
    else mt.textContent='Koniec wydawania posiłków';
  }
}
function jump(d){
  closeModal();choose(d);
  if(tab!=='plan'){
    if(location.hash!=='#plan'){location.hash='plan';return}
    tab='plan';navigation();
  }
  render();
  $('#agenda')?.scrollIntoView({block:'nearest'});
}
function neighbor(dir){
  const ds=[...byDay.keys()];
  const day=dir>0?ds.find(d=>d>focusDay):ds.reverse().find(d=>d<focusDay);
  if(day)jump(day);else toast('Nie ma więcej dni z zajęciami w pobranym planie.');
}
function moveMonth(n){
  const d=atNoon(month);d.setUTCMonth(d.getUTCMonth()+n);month=iso(d);
  for(const el of document.querySelectorAll('.cal'))el.outerHTML=calendar();
}
function act(name,v){
  switch(name){
    case 'day':jump(v);break;
    case 'prev':neighbor(-1);break;
    case 'next':neighbor(1);break;
    case 'today':jump(now().day);break;
    case 'reset':stickyDate=false;recalc(true);render();break;
    case 'trip':showTrip(v);break;
    case 'goTrips':location.hash='zjazdy';break;
    case 'monthPrev':moveMonth(-1);break;
    case 'monthNext':moveMonth(1);break;
    case 'showCal':modal('Wybierz dzień',calendar());break;
    case 'theme':{const dark=document.documentElement.dataset.mode!=='dark';theme(dark);store.set('apol_v2_dark',dark?1:0);break}
    case 'profile':profileModal();break;
    case 'install':if(tab==='instalacja')window.scrollTo(0,0);else modal('Zainstaluj Plan APol',installContent());break;
    case 'native':install();break;
    case 'search':query='';tab='search';render();$('#results')?.previousElementSibling.querySelector('input').focus();break;
    case 'share':share();break;
    case 'copy':{const field=$('#shareUrl');field.select();
      if(navigator.clipboard)navigator.clipboard.writeText(field.value).then(()=>{closeModal();toast('Link skopiowany')},()=>{field.focus();field.select()});
      break}
    case 'export':modal('Eksportuj plan',`<p class="lead">Kalendarz obejmuje wszystkie zajęcia wybranej grupy. Plik ICS jest kopią planu z chwili eksportu.</p>${btn('ics','CalendarPlus','Pobierz plik ICS','btn primary','Pobierz kalendarz (.ics)') + btn('printView','Printer','Drukuj widok lub zapisz PDF','btn outlined','Drukuj widok / PDF')}`);break;
    case 'printView':closeModal();window.print();break;
    case 'print':document.body.classList.add('printTrip');window.print();break;
    case 'ics':downloadICS();closeModal();break;
    case 'refresh':if(!profile)boot(true);else reload(true);break;
    case 'close':closeModal();break;
  }
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-do]');if(el)act(el.dataset.do,el.dataset.value)});
document.addEventListener('input',e=>{if(e.target.type==='search'){query=e.target.value;$('#results').innerHTML=searchResults();tick()}});
window.addEventListener('hashchange',()=>{query='';closeModal();navigation();render();window.scrollTo(0,0)});
$('#nav').addEventListener('click',e=>{if(e.target.closest('a')?.hash==='#plan'&&tab==='search'){tab='plan';query='';render()}});
$('.brand').addEventListener('click',()=>{if(tab==='search'){tab='plan';query='';render()}});
$('#modal').addEventListener('click',e=>{
  if(e.target!==$('#modal'))return;
  const r=e.target.getBoundingClientRect();
  if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)closeModal();
});
$('#modal').addEventListener('close',()=>{if(!$('#modal').open)$('#dialogBody').replaceChildren();document.body.classList.remove('printTrip')});
window.addEventListener('afterprint',()=>document.body.classList.remove('printTrip'));
async function json(url,manual=false){
  const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),12000);
  try{
    const path=new URL('./'+url,location.href);
    if(url.startsWith('data/'))path.searchParams.set('ui','211');
    if(url.startsWith('data/'))path.searchParams.set('v',String(manual?Date.now():Math.floor(Date.now()/REFRESH_MS)));
    const r=await fetch(path,{signal:ctrl.signal,cache:'no-cache'});
    if(!r.ok)throw Error('HTTP '+r.status);
    return await r.json();
  }finally{clearTimeout(timeout)}
}
function switchProfile(next){
  sel=normalizeSelection(next,profiles);
  profile=profiles.find(p=>p.id===sel.profileId);
  navigation();
  store.set('apol_v2_sel',sel);
  loaded=hasPlan(profile)?store.get(keyCache(sel.profileId)):null;
  if(!Array.isArray(loaded?.zajecia))loaded=null;
  lastSync=null;lastDownload=null;loading=true;netError=false;
  recalc(true);render();reload(false);
}
function stateMismatch(report){
  const active=new Set(profiles.filter(hasPlan).map(p=>p.id));
  const live=Object.keys(report.profiles||{}).filter(k=>report.profiles[k].count);
  return live.length!==active.size||live.some(id=>!active.has(id));
}
let lastAttempt=0;
async function reload(manual=false){
  if(!profile)return;
  const serial=++fetchSerial,pid=profile.id;
  lastAttempt=Date.now();
  try{
    const report=await json('data/status.json',manual).catch(()=>null);
    if(serial!==fetchSerial)return;
    if(report?.catalog&&((catalog!==null&&catalog!==report.catalog)||manual||(catalog===null&&stateMismatch(report)))){
      const updatedList=await json('data/profiles.json',true);
      if(serial!==fetchSerial)return;
      if(Array.isArray(updatedList)&&updatedList.length&&JSON.stringify(profiles)!==JSON.stringify(updatedList)){
        profiles=updatedList;catalog=report.catalog;store.set('apol_v2_profiles',profiles);
        switchProfile(sel);return;
      }
    }
    if(report?.catalog)catalog=stateMismatch(report)?'pending':report.catalog;else if(report?.ready===false)catalog='initial';
    if(serial!==fetchSerial)return;
    const state=report?.profiles?.[pid];
    if(!hasPlan(profile)){
      loading=false;netError=!report||!navigator.onLine;
      if(!netError)lastDownload=new Date().toISOString();
      statusLine();
      if(manual)toast(netError?'Nie udało się potwierdzić katalogu.':'W katalogu nadal brak zajęć dla tego rocznika.');
      return;
    }
    let update=manual||!loaded||!state?.updatedAt||state.updatedAt!==loaded.updatedAt||!!state.snapshot!==!!loaded.snapshot;
    const fresh=update?await json('data/'+pid+'.json',manual):loaded;
    if(serial!==fetchSerial)return;
    if(!Array.isArray(fresh?.zajecia)||!fresh.updatedAt)throw Error('Błąd danych');
    if(loaded&&!loaded.snapshot&&fresh.snapshot)throw Error('Przejściowa kopia archiwalna');
    if(state&&state.updatedAt!==fresh.updatedAt&&loaded)throw Error('Trwa publikacja');
    lastSync=state;netError=!state||!navigator.onLine||state.updatedAt!==fresh.updatedAt;loading=false;
    if(!netError)lastDownload=new Date().toISOString();
    if(update){
      const changed=loaded&&loaded.updatedAt!==fresh.updatedAt;
      loaded=fresh;
      store.set(keyCache(pid),loaded);
      if(sel.seminar&&!loaded.zajecia.some(x=>x.grupa===sel.seminar))sel.seminar='';
      recalc(false);render();
      if(changed&&!netError)toast('Plan został zaktualizowany.');
    }else statusLine();
    if(manual)toast(fresh.snapshot?'Trwa oczekiwanie na pierwszą synchronizację.':netError?'Wyświetlono kopię planu.':'Pobrano plan z serwera.');
  }catch{
    if(serial!==fetchSerial)return;
    netError=true;loading=false;render();
    if(manual)toast('Nie udało się pobrać planu.');
  }
}
async function boot(manual=false){
  loading=true;lastAttempt=Date.now();
  const list=await json('data/profiles.json',manual).catch(()=>null);
  waiting=Array.isArray(list)&&!list.length;
  if(Array.isArray(list)&&list.length){
    profiles=list;
    store.set('apol_v2_profiles',profiles);
  }else profiles=waiting?[]:(store.get('apol_v2_profiles')||[]);
  if(!profiles.length){loading=false;netError=!waiting;render();return}
  const params=new URLSearchParams(location.search);
  const preset=params.has('p')?{profileId:params.get('p'),grupa:params.get('g'),jezyk:params.get('l')||'',seminar:params.get('s')}:
    (store.get('apol_v2_sel'))||{profileId:'krym-2st-1rok',grupa:'F-4',jezyk:'NIEM1'};
  switchProfile(preset);ready=true;
  contacts=await json('wykladowcy.json').catch(()=>[]);
  if(tab==='kontakty')render();
}
function resume(){
  if(document.hidden)return;
  if(!ready){if(!loading)boot();return}
  if(Date.now()-lastAttempt>=REFRESH_MS||netError)reload();
}
document.querySelectorAll('[data-icon]').forEach(x=>x.innerHTML=I(x.dataset.icon,x.classList.contains('logo')?26:18));
theme(!!store.get('apol_v2_dark'));navigation();refreshInstall();
if('serviceWorker' in navigator&&location.protocol!=='file:'){
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>toast('Tryb offline jest niedostępny.'));
}
window.addEventListener('online',resume);
window.addEventListener('offline',()=>{netError=true;statusLine()});
document.addEventListener('visibilitychange',resume);
let lastMinute=now();
setInterval(()=>{
  if(document.hidden)return;
  if(!ready){if(!loading&&Date.now()-lastAttempt>=REFRESH_MS)boot();return}
  const c=now();
  if(c.day!==lastMinute.day||c.time!==lastMinute.time){
    const dayChanged=c.day!==lastMinute.day;
    const startEnd=rows.some(x=>x.data===c.day&&(x.od===c.time||x.do===c.time));
    const gap=c.seconds-lastMinute.seconds>65;
    lastMinute=c;
    if(dayChanged||startEnd||gap){
      if(dayChanged&&!stickyDate)recalc(true);
      if(tab!=='kontakty'&&tab!=='search'&&tab!=='instalacja')render();
    }
    statusLine();
  }
  if(Date.now()-lastAttempt>=REFRESH_MS){if(!loading)reload()}
  tick();
},1000);
boot();
