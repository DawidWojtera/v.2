"use strict";
const zone = 'Europe/Warsaw';
const localTime = new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function clock(t = new Date()){
  const x = Object.fromEntries(localTime.formatToParts(t).map(k=>[k.type,k.value]));
  return {day:x.year+'-'+x.month+'-'+x.day, time:x.hour+':'+x.minute,seconds:+x.hour*3600+ +x.minute*60+ +x.second};
}
const atNoon = day=>new Date(day+'T12:00:00Z');
const iso = d=> d.toISOString().slice(0,10);
const shift = (day,n)=>iso(new Date(+atNoon(day)+n*86400000));
const diffDays = (a,b)=>Math.round((atNoon(a)-atNoon(b))/86400000);
const fmt = (day,opts)=>atNoon(day).toLocaleDateString('pl-PL',{timeZone:zone,...opts});
const dateName = day=>fmt(day,{month:'long',day:'numeric'});
const shortDate = day=>fmt(day,{month:'short',day:'numeric'});
const weekday = day=>fmt(day,{weekday:'long'});
const cap = s=>s.charAt(0).toUpperCase()+s.slice(1);
function rangeName(dates, short=false){
  const first=dates[0],last=dates.at(-1),format=short?shortDate:dateName;
  if(first===last)return format(first);
  return (first.slice(0,7)===last.slice(0,7)?Number(first.slice(8)):format(first))+'–'+format(last);
}
function sec(t){
  const [h,m]=t.split(':').map(Number);
  return h*3600+m*60;
}
const pad=n=>String(n).padStart(2,'0');
function timer(n){
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(pad).join(':');
}
const online = x=>/\b(?:kno|online)\b/i.test([x.typ,x.sala,x.przedmiot].join(' '));
function contactFor(contacts, name){
  const person=name.toLocaleLowerCase('pl').trim().replace(/\s+/g,' ');
  return contacts.find(c=>person===c.match||person.endsWith(' '+c.match));
}
function selectClasses(rows,sel) {
  return rows.filter(x=>(!x.groups || x.groups.includes(sel.grupa)) &&
    (!x.languages || !sel.jezyk || x.languages.includes(sel.jezyk)) &&
    (!sel.seminar || !/^seminarium/i.test(x.typ) || x.grupa===sel.seminar));
}
function daysOf(rows){
  const byDay=new Map();
  for(const x of rows) {
    if(!byDay.has(x.data))byDay.set(x.data,[]);
    byDay.get(x.data).push(x);
  }
  return byDay;
}
function weekends(byDay){
  const groups=[];
  for(const [d,rows] of byDay){
    if(rows.every(online))continue;
    if(!groups.length || diffDays(d,groups.at(-1).dates.at(-1))>2)groups.push({dates:[],items:[]});
    groups.at(-1).dates.push(d);
    groups.at(-1).items.push(...rows);
  }
  return groups;
}
const breaks = ['08:45','09:40','10:35','11:30','12:25','13:20','14:15','15:05','16:00','16:55','17:50','18:45','19:40'].map(t=>[sec(t),sec(t)+(t==='14:15'?300:600)]);
const bell = (c,now)=>breaks.find(([s,e])=>s>sec(c.od)&&e<sec(c.do)&&e>now);
function meals(day){
  const n=atNoon(day).getUTCDay();
  if(n===0)return [['Śniadanie','07:30','08:30'],['Obiad','13:00','14:30']];
  const result=[['Śniadanie','06:30','08:00'],['Obiad','12:15','15:00']];
  if(n===6)result.push(['Kolacja','18:00','19:30']);
  return result;
}
const esc = s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
function normalizeSelection(raw,profiles){
  const p=profiles.find(p=>p.id===raw?.profileId)||profiles[0];
  const known=p.id===raw?.profileId;
  const grupa=known&&p.groups.includes(raw.grupa)?raw.grupa:(p.groups[0]||'');
  const languages=p.languages.filter(x=>!x.includes('(gr.')||x.includes('(gr. '+grupa[0]+')'));
  return {profileId:p.id,grupa,
   jezyk:known&&(raw.jezyk===''||languages.includes(raw.jezyk))?raw.jezyk:(languages[0]||''),
   seminar:known&&typeof raw.seminar==='string'?raw.seminar:''};
}
const icsText = s=>String(s||'').replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[;,]/g,'\\$&');
function folded(line){
  let out='',length=0;
  for(const ch of line){
    const n=new TextEncoder().encode(ch).length;
    if(length+n>75){out+='\r\n ';length=1}
    out+=ch;length+=n;
  }
  return out;
}
function calendarFile(classes,profile,now=new Date()){
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Plan APol//PL','CALSCALE:GREGORIAN',
    'BEGIN:VTIMEZONE','TZID:Europe/Warsaw','BEGIN:DAYLIGHT','DTSTART:19960331T020000',
    'TZOFFSETFROM:+0100','TZOFFSETTO:+0200','RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU','END:DAYLIGHT',
    'BEGIN:STANDARD','DTSTART:19961027T030000','TZOFFSETFROM:+0200','TZOFFSETTO:+0100',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU','END:STANDARD','END:VTIMEZONE'];
  const stamp=now.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z', seen=new Map();
  for(const x of classes){
    const key=[profile,x.grupa,x.data,x.od,x.przedmiot,x.typ].map(encodeURIComponent).join('/');
    const count=(seen.get(key)||0)+1;seen.set(key,count);
    const when=x.data.replace(/-/g,'')+'T';
    lines.push('BEGIN:VEVENT','UID:'+key+'/'+count+'@plan-apol','DTSTAMP:'+stamp,
      'DTSTART;TZID=Europe/Warsaw:'+when+x.od.replace(':','')+'00',
      'DTEND;TZID=Europe/Warsaw:'+when+x.do.replace(':','')+'00',
      'SUMMARY:'+icsText(x.przedmiot),'LOCATION:'+icsText(x.sala),
      'DESCRIPTION:'+icsText([x.typ,x.dydaktyk,x.grupa,x.status].filter(Boolean).join(' · ')),'END:VEVENT');
  }
  return [...lines,'END:VCALENDAR',''].map(folded).join('\r\n');
}
