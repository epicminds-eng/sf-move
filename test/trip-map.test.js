/* SF Move — Trip map framing, map popups, and the app-wide wording rules.
 *
 *   NODE_PATH=$(npm root -g) node test/trip-map.test.js
 *
 * The frame assertions compare the map's OWN reported frame (mapFrame(), the region actually on
 * screen in map units) against the app's own projected coordinates — no viewBox numbers are retyped.
 */
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'..','index.html');
const EXE=process.env.CHROMIUM_PATH||'/opt/pw-browsers/chromium';
const SECS=['overview','daily','charging','places','hotels','itinerary'];

let FAIL=0;
const ok=(c,m)=>{console.log((c?'  PASS  ':'  FAIL  ')+m);if(!c)FAIL++;};
const r2=n=>Math.round(n*100)/100;
const same=(a,b)=>a&&b&&['x','y','w','h'].every(k=>Math.abs(a[k]-b[k])<0.5);
const holds=(f,p,slack)=>p.x>=f.x-(slack||0)&&p.y>=f.y-(slack||0)&&p.x<=f.x+f.w+(slack||0)&&p.y<=f.y+f.h+(slack||0);
const box=f=>`${r2(f.x)},${r2(f.y)} ${r2(f.w)}×${r2(f.h)}`;

(async()=>{
const b=await chromium.launch({executablePath:EXE});
for(const [w,h] of [[393,852],[1194,834]]){
  console.log(`\n===== ${w}×${h} =====`);
  const c=await b.newContext({viewport:{width:w,height:h}});
  const p=await c.newPage();const errs=[];
  p.on('pageerror',e=>errs.push('pageerror: '+e.message));
  p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text());});
  await p.goto(URL);await p.waitForTimeout(900);
  await p.click('#nav-trip');await p.waitForTimeout(700);

  const seg=async k=>{await p.evaluate(s=>setTripSeg(s),k);await p.waitForTimeout(900);};
  const frame=()=>p.evaluate(()=>mapFrame());
  const settle=async()=>{await p.waitForTimeout(800);};

  /* the Reset frame is the reference for "full route" */
  await p.evaluate(()=>resetMapZoom(false));await settle();
  const reset=await frame();

  /* ---------- 1. Overview, Charging, Itinerary and Hotels open on the full route ---------- */
  for(const s of ['overview','charging','itinerary','hotels']){
    await p.evaluate(()=>centerOn(120,120,3.2,0.5));await settle();   /* pan somewhere else first, so a pass means the switch re-framed */
    await seg(s);
    ok(same(await frame(),reset), `${w} ${s} frames the full route, identical to Reset (${box(await frame())} vs ${box(reset)})`);
  }

  /* ---------- 2. Daily frames the day's leg ---------- */
  await seg('daily');
  const dly=await p.evaluate(()=>{
    const d=frameDay(),st=stopForDay(d),k=STOPS.indexOf(st);
    return {d:d,f:mapFrame(),
      from:proj(STOPS[Math.max(0,k-1)].lat,STOPS[Math.max(0,k-1)].lng),to:proj(st.lat,st.lng),
      chg:CHARGES.filter(x=>!x.planned&&x.date&&x.lat&&dayForDate(parseYMD(x.date))===d).map(x=>proj(x.lat,x.lng)),
      names:[STOPS[Math.max(0,k-1)].short,st.short]};});
  ok(holds(dly.f,dly.from)&&holds(dly.f,dly.to),
     `${w} Daily holds both stops of Day ${dly.d} (${dly.names.join(' → ')}) in ${box(dly.f)}`);
  ok(dly.chg.every(q=>holds(dly.f,q)), `${w} and all ${dly.chg.length} of the day's chargers`);
  ok(dly.f.w<reset.w-0.5&&dly.f.h<reset.h-0.5, `${w} Daily is tighter than the full route (${r2(dly.f.w)} vs ${r2(reset.w)} wide)`);
  /* padded: neither stop sits on the edge */
  const edge=Math.min(dly.from.x-dly.f.x,dly.f.x+dly.f.w-dly.to.x,dly.to.x-dly.f.x,dly.f.x+dly.f.w-dly.from.x);
  ok(edge>1.5, `${w} Daily pads its leg — nearest stop is ${r2(edge)} units off the edge`);

  /* the day selector re-frames with it */
  const other=await p.evaluate(()=>{const d=frameDay(),n=d>1?d-1:d+1;
    document.querySelector('#trDaily [data-day="'+n+'"]').click();return n;});
  await settle();
  const df2=await p.evaluate(()=>({d:frameDay(),f:mapFrame(),to:proj(stopForDay(frameDay()).lat,stopForDay(frameDay()).lng)}));
  ok(df2.d===other&&holds(df2.f,df2.to)&&!same(df2.f,dly.f), `${w} picking Day ${other} re-frames onto its leg (${box(df2.f)})`);

  /* ---------- 3. Places frames that day's places ---------- */
  await seg('places');
  const plc=await p.evaluate(()=>{
    const d=frameDay();
    let pts=allPlaces().filter(x=>x.lat&&x.lng&&dayForDate(parseYMD(x.date))===d);
    const day=pts.length?d:null;
    if(!pts.length)pts=allPlaces().filter(x=>x.lat&&x.lng);
    return {day:day,f:mapFrame(),n:pts.length,pts:pts.map(x=>({n:x.name,...proj(x.lat,x.lng)}))};});
  ok(plc.n>0, `${w} Places has ${plc.n} place${plc.n===1?'':'s'} to frame${plc.day===null?' (the day marked none, so every place)':' (Day '+plc.day+')'}`);
  const out=plc.pts.filter(q=>!holds(plc.f,q));
  ok(out.length===0, `${w} every one of them is inside the frame ${box(plc.f)}${out.length?' — outside: '+out.map(q=>q.n).join(', '):''}`);
  const pad=Math.min(...plc.pts.map(q=>Math.min(q.x-plc.f.x,plc.f.x+plc.f.w-q.x,q.y-plc.f.y,plc.f.y+plc.f.h-q.y)));
  ok(pad>1.5, `${w} and padded, not sitting on an edge (${r2(pad)} units clear)`);

  /* ---------- 4. Daily → Overview restores the Reset frame ---------- */
  await seg('daily');const dback=await frame();
  await seg('overview');
  ok(!same(dback,reset)&&same(await frame(),reset), `${w} Daily → Overview restores the Reset frame`);

  /* ---------- layer toggles do NOT re-frame ---------- */
  await seg('daily');const beforeLayer=await frame();
  for(const m of ['chg','places','hotel']){await p.evaluate(k=>setMapMode(k),m);await settle();}
  ok(same(await frame(),beforeLayer), `${w} layer toggles change what is drawn, not the frame`);
  await p.evaluate(()=>setMapMode('route'));await settle();

  /* ---------- 5. nothing rendered contains a tilde ---------- */
  const tScan=await p.evaluate(secs=>{
    const hits=[];const seen={};
    const scan=where=>{const t=document.body.innerText||'';
      t.split('\n').forEach(l=>{if(l.indexOf('~')>=0&&!seen[l]){seen[l]=1;hits.push(where+': '+l.trim());}});};
    const pages=['move','sort','pack','trip','spend'];
    pages.forEach(pg=>{document.getElementById('nav-'+pg).click();
      if(pg==='trip'){secs.forEach(s=>{setTripSeg(s);scan('trip/'+s);});}else scan(pg);});
    document.getElementById('nav-trip').click();setTripSeg('overview');
    return hits;},SECS);
  ok(tScan.length===0, `${w} no rendered text contains "~"${tScan.length?' — '+tScan.slice(0,3).join(' | '):''}`);

  /* ---------- 6. no label announces that it is a link ---------- */
  const words=await p.evaluate(secs=>{
    const bad=[],seen={},re=/open in|link to|tap to|go to|\bview\b|\bclick\b/i;
    const scan=where=>{document.querySelectorAll('.page.active a, .page.active button, .page.active [role=button]').forEach(el=>{
      const t=(el.innerText||el.getAttribute('aria-label')||'').replace(/\s+/g,' ').trim();
      if(t&&re.test(t)&&!seen[t]){seen[t]=1;bad.push(where+': "'+t+'"');}});};
    ['move','sort','pack','trip','spend'].forEach(pg=>{document.getElementById('nav-'+pg).click();
      if(pg==='trip'){secs.forEach(s=>{setTripSeg(s);scan('trip/'+s);});}else scan(pg);});
    document.getElementById('nav-trip').click();setTripSeg('overview');
    return bad;},SECS);
  ok(words.length===0, `${w} no link or button announces that it is a link${words.length?' — '+words.slice(0,4).join(' | '):''}`);

  /* ---------- 7. every map popup is exactly two text lines + one chevron ---------- */
  const pops=[];
  for(const [mode,sec] of [['places','places'],['hotel','hotels'],['chg','charging'],['life','charging']]){
    await seg(sec);
    await p.evaluate(m=>{setMapMode(m);},mode);await p.waitForTimeout(600);
    const n=await p.evaluate(()=>document.querySelectorAll('#pinG [data-pin]').length);
    for(let i=0;i<Math.min(n,4);i++){
      const r=await p.evaluate(j=>{pinPopOpen(j);
        const el=document.getElementById('pinPop');if(!el||el.hidden)return null;
        const a=el.querySelector('a.pp'),t=el.querySelector('b'),m=el.querySelector('.pp-m'),ch=el.querySelectorAll('.pp-c');
        const lines=[t,m].filter(Boolean).map(x=>x.textContent.trim()).filter(Boolean);
        const oneLine=x=>{const lh=parseFloat(getComputedStyle(x).lineHeight)||parseFloat(getComputedStyle(x).fontSize)*1.2;
          return x.getBoundingClientRect().height<=lh*1.6;};
        return {mode:mapMode(),href:a?a.getAttribute('href'):null,lines:lines,
          blocks:el.querySelectorAll('b,.pp-m,.l,p,div').length,
          chev:ch.length,close:el.querySelectorAll('[data-close]').length,
          wraps:[t,m].filter(Boolean).filter(x=>!oneLine(x)).map(x=>x.textContent.trim()),
          whole:!!(a&&a.contains(t)&&a.contains(m)),
          w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)};},i);
      if(r)pops.push(r);
    }
    await p.evaluate(()=>pinPopClose());
  }
  ok(pops.length>=6, `${w} sampled ${pops.length} popups across place / hotel / charger / lifetime`);
  ok(pops.every(x=>x.lines.length===2), `${w} every popup has exactly two text lines${pops.filter(x=>x.lines.length!==2).map(x=>' — '+x.lines.join(' / ')).slice(0,2).join('')}`);
  ok(pops.every(x=>!x.wraps.length), `${w} neither line wraps${pops.flatMap(x=>x.wraps).slice(0,2).map(t=>' — "'+t+'"').join('')}`);
  ok(pops.every(x=>x.chev===1), `${w} exactly one chevron on each`);
  ok(pops.every(x=>x.close===0), `${w} no close button left inside the pill`);
  ok(pops.every(x=>x.whole&&/^https:\/\/maps\.apple\.com\//.test(x.href||'')), `${w} the whole pill is the Apple Maps link`);
  ok(pops.every(x=>x.w<=230&&x.h<=110), `${w} pill dimensions unchanged (widest ${Math.max(...pops.map(x=>x.w))}px, tallest ${Math.max(...pops.map(x=>x.h))}px)`);
  console.log('  popups: '+pops.map(x=>x.lines.join(' / ')).join('  |  '));

  /* ---------- Highlights opens on Trip ---------- */
  const hl=await p.evaluate(()=>{localStorage.removeItem('sfMoveApp_v1');return 0;});
  await p.goto(URL);await p.waitForTimeout(900);await p.click('#nav-trip');await p.waitForTimeout(600);
  await p.evaluate(()=>setTripSeg('charging'));await p.waitForTimeout(700);
  const hlp=await p.evaluate(()=>{const sel=document.querySelector('#trCharging select[data-sel=hlScope]');
    const lab=sel?sel.closest('.grp-h').innerText.replace(/\s+/g,' ').trim():null;
    return {opts:sel?[...sel.options].map(o=>o.value+'='+o.text):[],value:sel?sel.value:null,label:lab};});
  ok(hlp.opts[0]&&hlp.opts[0].indexOf('all=Trip')===0, `${w} Highlights lists Trip first (${hlp.opts.join(' | ')})`);
  ok(hlp.value==='all'&&/Trip/.test(hlp.label||''), `${w} and opens on it by default (${hlp.label})`);

  /* ---------- a place row title is one line ---------- */
  await p.evaluate(()=>setTripSeg('places'));await p.waitForTimeout(700);
  const rows=await p.evaluate(()=>[...document.querySelectorAll('#trPlaces .row.one .t1')].map(el=>{
    const lh=parseFloat(getComputedStyle(el).lineHeight)||18;
    return {t:el.textContent.trim(),lines:Math.round(el.getBoundingClientRect().height/lh)};}));
  ok(rows.length>0&&rows.every(r=>r.lines===1), `${w} every place row title is one line${rows.filter(r=>r.lines!==1).map(r=>' — "'+r.t+'"').join('')}`);

  /* ---------- the picker and its section stay BELOW the map at every width; from 768 the side column
     follows the sub-tab: Your route on Overview, and a 3-number strip plus a one-line list elsewhere ---------- */
  {
    const wide=w>=768;
    for(const sec of SECS){
      await seg(sec);
      const L=await p.evaluate(()=>{
        const box=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,r:r.right,b:r.bottom};};
        const map=document.querySelector('.trmap'),segEl=document.getElementById('tripSeg');
        const active=document.querySelector('.trsec.on'),rail=document.getElementById('tripRail');
        const one=el=>{const lh=parseFloat(getComputedStyle(el).lineHeight)||parseFloat(getComputedStyle(el).fontSize)*1.2;
          return el.getBoundingClientRect().height<=lh*1.6;};
        const rows=rail?[...rail.querySelectorAll('.row')]:[];
        const strips=rail?[...rail.querySelectorAll('.statrow')]:[];
        return {activeId:active.id,
          segBelowMap:segEl.getBoundingClientRect().top>=map.getBoundingClientRect().bottom-1,
          activeBelowSeg:active.getBoundingClientRect().top>=segEl.getBoundingClientRect().bottom-1,
          inMapCard:!!map.contains(segEl)||!!map.contains(active),
          railVisible:!!(rail&&rail.offsetParent),
          route:rail?rail.querySelectorAll('.trstep').length:0,stops:STOPS.length,
          strips:strips.length,stripCells:strips.map(s=>s.querySelectorAll('.st').length),
          stripVals:strips.map(s=>[...s.querySelectorAll('.st')].map(c=>c.querySelector('b').textContent.trim())),
          titles:rail?[...rail.querySelectorAll('.grp-h')].map(e=>e.textContent.trim()):[],
          rows:rows.length,
          wraps:rows.filter(r=>[...r.querySelectorAll('.t1,.v1')].some(e=>!one(e))).map(r=>r.innerText.replace(/\s+/g,' ')),
          clipped:rows.filter(r=>[...r.querySelectorAll('.t1')].some(e=>getComputedStyle(e).textOverflow!=='ellipsis')).length,
          tappable:rows.filter(r=>r.getAttribute('role')==='button').length};});
      ok(L.segBelowMap&&L.activeBelowSeg&&!L.inMapCard, `${w}/${sec} picker and section stay below the map (${L.activeId})`);
      if(!wide){ ok(!L.railVisible, `${w}/${sec} no column on the phone`); continue; }
      if(sec==='overview'){
        ok(L.route===L.stops&&L.strips===0&&L.rows===0,
           `${w}/overview the column is Your route alone — ${L.route} steps, no strip, no list`);
      }else{
        ok(L.route===0, `${w}/${sec} no Your route here`);
        ok(L.strips===1&&L.stripCells[0]===3, `${w}/${sec} exactly one 3-value strip (${L.stripVals[0].join(' · ')})`);
        ok(L.rows>0&&L.tappable===L.rows-(sec==='daily'?1:0), `${w}/${sec} ${L.rows} list rows, tappable${sec==='daily'?' bar the ETA line':''}`);
        ok(L.wraps.length===0, `${w}/${sec} nothing wraps${L.wraps.length?' — '+L.wraps[0]:''}`);
        ok(L.clipped===0, `${w}/${sec} every title ellipsizes at the end`);
      }
    }
    if(wide){
      /* every strip figure is the one the section below the map already renders — never a second computation */
      const same=(a,b)=>a===b;
      await seg('charging');
      /* the strip is stops · AT CHARGERS · spend — so the middle cell compares against the section's
         "at chargers" tile, not its kWh one; each is matched by the tile's own label, never by index */
      const C=await p.evaluate(()=>{
        const tile={};document.querySelectorAll('#trCharging .statrow .st').forEach(c=>{tile[c.querySelector('span').textContent.trim()]=c.querySelector('b').textContent.trim();});
        const cells=[...document.querySelectorAll('#tripRail .statrow .st')].map(c=>({v:c.querySelector('b').textContent.trim(),l:c.querySelector('span').textContent.trim()}));
        return {cells,tile,rows:[...document.querySelectorAll('#tripRail .row .v1')].map(e=>e.textContent.trim())};});
      ok(C.cells.map(c=>c.l).join('|')==='stops|at chargers|spend', `${w} Charging strip is stops · at chargers · spend (${C.cells.map(c=>c.v).join(' · ')})`);
      ok(C.cells[0].v===C.tile['stops']&&C.cells[2].v===C.tile['spent'], `${w} its stops and spend are the section's own (${C.cells[0].v}, ${C.cells[2].v})`);
      ok(C.cells[1].v===C.tile['at chargers'], `${w} and the middle cell IS the "at chargers" tile (${C.cells[1].v})`);
      ok(C.rows.length>0&&C.rows.every(t=>/ min · \$/.test(t))&&!C.rows.some(t=>/kWh/.test(t)),
         `${w} every Today's charges row reads minutes and cost, not kWh (${C.rows.join(' | ')})`);
      await seg('hotels');
      const H=await p.evaluate(()=>({strip:[...document.querySelectorAll('#tripRail .statrow .st b')].map(e=>e.textContent.trim()),
        below:[...document.querySelectorAll('#trHotels .statrow .st b')].map(e=>e.textContent.trim()).slice(0,3)}));
      ok(H.strip.join('|')===H.below.join('|'), `${w} Hotels strip = the section's own stat row (${H.strip.join(' · ')})`);
      await seg('daily');
      const Dl=await p.evaluate(()=>{
        const strip=[...document.querySelectorAll('#tripRail .statrow .st')].map(c=>c.querySelector('b').textContent.trim()+'/'+c.querySelector('span').textContent.trim());
        const mapStrip={};document.querySelectorAll('#tripStrip .tr-c').forEach(c=>{mapStrip[c.querySelector('span').textContent.trim()]=c.querySelector('b').textContent.trim();});
        const hero=[...document.querySelectorAll('#trDaily .statrow .st')].map(c=>c.querySelector('b').textContent.trim()+'/'+c.querySelector('span').textContent.trim());
        return {strip,mapStrip,hero,day:tripDayNow()};});
      ok(Dl.strip[1].split('/')[0]===Dl.mapStrip['time to go'], `${w} Daily strip "time to go" = the strip under the map (${Dl.strip[1]})`);
      ok(Dl.strip[2].split('/')[0]===Dl.mapStrip['spent today'], `${w} Daily strip "spent today" = the strip under the map (${Dl.strip[2]})`);
      ok(Dl.hero.join(' ').indexOf(Dl.strip[0].split('/')[0])>=0, `${w} Daily strip miles = the day card below (${Dl.strip[0]} vs ${Dl.hero[0]})`);
      /* the Daily column is TODAY and nothing else */
      const only=await p.evaluate(()=>{const cur=tripDayNow();
        const rows=[...document.querySelectorAll('#tripRail .row')].map(r=>r.innerText.replace(/\s+/g,' ').trim());
        const otherDay=[];
        CHARGES.filter(c=>!c.planned&&c.date&&dayForDate(parseYMD(c.date))!==cur)
          .forEach(c=>{if(rows.some(t=>t.indexOf(chgPlace(c)+' \u00b7 '+fmtTime(chgWall(c)))===0))otherDay.push(c.id);});
        allPlaces().filter(pl=>pl.date&&dayForDate(parseYMD(pl.date))!==cur)
          .forEach(pl=>{if(rows.some(t=>t.indexOf(pl.name)===0))otherDay.push(pl.id);});
        nightsList().filter(n=>n.day!==cur&&n.needsRoom)
          .forEach(n=>{if(rows.some(t=>t.indexOf(hotelName(n.s))===0))otherDay.push(n.s.id);});
        return {otherDay,cur,rows};});
      ok(only.otherDay.length===0, `${w} the Daily column carries nothing from another day (Day ${only.cur}: ${only.rows.length} rows)`);
      /* Places and Itinerary strips reconcile with their own data */
      await seg('places');
      const P=await p.evaluate(()=>{const pls=allPlaces().filter(x=>x.date);const d={};let sp=0;
        pls.forEach(x=>{d[dayForDate(parseYMD(x.date))]=1;sp+=x.cost||0;});
        return {strip:[...document.querySelectorAll('#tripRail .statrow .st b')].map(e=>e.textContent.trim()),
          want:[String(pls.length),String(Object.keys(d).length),money(sp)]};});
      ok(P.strip.join('|')===P.want.join('|'), `${w} Places strip reconciles with the places themselves (${P.strip.join(' · ')})`);
      await seg('itinerary');
      const I=await p.evaluate(()=>({strip:[...document.querySelectorAll('#tripRail .statrow .st b')].map(e=>e.textContent.trim()),
        want:[num(TOTAL_MI),String(TRIP_DAYS),fmtShort(addDays(departDate(),TRIP_DAYS-1))],
        days:document.querySelectorAll('#tripRail .row').length,today:document.querySelectorAll('#tripRail .row.today').length}));
      ok(I.strip.join('|')===I.want.join('|'), `${w} Itinerary strip reconciles with the route (${I.strip.join(' · ')})`);
      ok(I.days===6&&I.today===1, `${w} one row per day with today highlighted (${I.days} rows, ${I.today} today)`);
      await seg('overview');
    }
  }

  /* ---------- no retired-stop marker is drawn, on any layer ---------- */
  {
    const marks=await p.evaluate(()=>{
      const out={};
      const at=(el)=>({x:+(el.getAttribute('cx')||el.getAttribute('data-cx')||NaN),y:+(el.getAttribute('cy')||el.getAttribute('data-cy')||NaN)});
      out.backupPts=BACKUPS.map(b=>({id:b.id,...proj(b.lat,b.lng)}));
      out.byLayer={};
      ['route','chg','places','hotel','life'].forEach(m=>{
        setMapMode(m);
        const node=[...document.querySelectorAll('#nodeG circle')].map(at);
        const lod=[...document.querySelectorAll('#lodG circle')].map(at);
        const near=[...node,...lod].filter(q=>out.backupPts.some(b=>Math.hypot(b.x-q.x,b.y-q.y)<1.2));
        out.byLayer[m]={bk:document.querySelectorAll('#tripSvg .bk').length,bl:document.querySelectorAll('#tripSvg .bl').length,
          td:document.querySelectorAll('#tripSvg .td').length,onBackup:near.length,
          nodeCircles:node.length,lodCircles:lod.length};
      });
      setMapMode('route');
      /* every circle left in #nodeG must BE a real stop */
      const stops=STOPS.map(s=>proj(s.lat,s.lng));
      const orphans=[...document.querySelectorAll('#nodeG circle')].map(at)
        .filter(q=>!stops.some(sp=>Math.hypot(sp.x-q.x,sp.y-q.y)<1.2)).length;
      out.orphans=orphans;out.nStops=STOPS.length;
      out.nodeCircles=document.querySelectorAll('#nodeG circle').length;
      out.townNames=document.querySelectorAll('#lodG .tn').length;
      return out;});
    const layers=Object.keys(marks.byLayer);
    ok(layers.every(m=>marks.byLayer[m].bk===0&&marks.byLayer[m].bl===0), `${w} no backup dot or label on any layer (${layers.join(', ')})`);
    ok(layers.every(m=>marks.byLayer[m].td===0), `${w} no town dot on any layer`);   /* scoped to #tripSvg: .bl is also the bar-row label class elsewhere in the app */
    ok(layers.every(m=>marks.byLayer[m].onBackup===0), `${w} nothing is drawn at any of the ${marks.backupPts.length} retired stops (${marks.backupPts.map(b=>b.id).join(', ')})`);
    ok(marks.orphans===0&&marks.nodeCircles===marks.nStops, `${w} every route marker left IS a real stop (${marks.nodeCircles} for ${marks.nStops} stops)`);
    ok(marks.townNames>0, `${w} town NAMES stay for orientation (${marks.townNames})`);
    /* the data and the stop cards are untouched */
    const chips=await p.evaluate(()=>{
      setTripSeg('itinerary');
      const withBackup=STOPS.filter(s=>s.backup).map(s=>s.backup);
      const txt=document.getElementById('tripStops').textContent;   /* the chip lives in the collapsed More fold, invisible to innerText */
      return {want:withBackup,shown:withBackup.filter(id=>{
        const b=BACKUPS.filter(x=>x.id===id)[0];return b&&txt.indexOf(b.name.split(',')[0])>=0;})};});
    ok(chips.want.length>0&&chips.shown.length===chips.want.length,
       `${w} the backup chips on the stop cards are unchanged (${chips.shown.join(', ')})`);
    await seg('overview');
  }

  ok(errs.length===0, `${w} no page or console errors${errs.length?' — '+errs[0]:''}`);
  await c.close();
}

/* ---------- chg-032 Pleasanton: the Day 6 session. Counts are read from CHARGES in the page and from
   what the Charging strip actually prints — the "30" is the expectation, the strip is the evidence ---------- */
for(const [w,h] of [[390,844],[1194,834]]){
  console.log(`\n===== chg-032 @ ${w}×${h} =====`);
  const c=await b.newContext({viewport:{width:w,height:h}});
  const p=await c.newPage();const errs=[];
  p.on('pageerror',e=>errs.push('pageerror: '+e.message));
  p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text());});
  await p.goto(URL);await p.waitForTimeout(900);
  await p.click('#nav-trip');await p.waitForTimeout(600);
  await p.evaluate(()=>setTripSeg('charging'));await p.waitForTimeout(700);
  const d=await p.evaluate(()=>{
    const c=CHARGES.find(x=>x.id==='chg-032'),real=CHARGES.filter(x=>!x.planned);
    const day=c?dayForDate(parseYMD(c.date)):null,ds=day?dayStats(day):null;
    const strip=document.querySelector('#trCharging .statrow');
    const cells=strip?[].slice.call(strip.querySelectorAll('.st')).map(e=>e.innerText.replace(/\s+/g,' ').trim()):[];
    setMapMode('chg');
    const cl=pinClusters(),mine=cl.filter(g=>g.list.some(x=>x.id==='chg-032'));
    /* Lifetime: the export ends before this date, so the merged log must gain exactly this row */
    const rows=lifeRows(),seen={};LIFETIME.forEach(r=>{seen[r.d+'T'+r.t]=1;});
    const wantLife=LIFETIME.length+real.filter(x=>x.date&&x.time&&x.lat!==undefined&&!seen[x.date+'T'+x.time]).length;
    const nums=real.map(x=>+(x.id.match(/^chg-(\d+)$/)||[])[1]).filter(n=>n>0),lastN=Math.max.apply(null,nums);
    const gaps=[];for(let i=1;i<=lastN;i++)if(nums.indexOf(i)<0)gaps.push(i);
    return {c:c,last:CHARGES[CHARGES.length-1].id,lastN:lastN,gaps:gaps,dupes:CHARGES.length-new Set(CHARGES.map(x=>x.id)).size,
      real:real.length,tz:c?chgTz(c):null,day:day,dayN:ds?ds.ch.length:null,dayIds:ds?ds.ch.map(x=>x.id):[],
      cell0:cells[0]||'',pins:mine.length,pinSize:mine.length?mine[0].list.length:0,pinPlanned:mine.length?!!mine[0].planned:null,
      life:rows.length,wantLife:wantLife,lifeHas:rows.some(r=>r.d==='2026-09-11'&&r.t==='07:38'&&/Pleasanton/.test(r.s))};});
  ok(d.c&&d.c.kwh===30.5787&&d.c.rate===0.48&&d.c.cost===14.67&&d.c.min===14&&d.c.time==='07:38'&&d.c.lat===37.695&&d.c.lng===-121.881,
     `chg-032 fields exact (${d.c&&d.c.kwh} kWh, $${d.c&&d.c.cost}, ${d.c&&d.c.min} min @ ${d.c&&d.c.time})`);
  ok(d.last==='chg-032'&&d.dupes===0, `appended last, no duplicate ids`);
  ok(d.tz==='America/Los_Angeles', `tz derives from the address state: ${d.tz}`);
  /* the count is structural, not a retyped literal: ids run chg-001.. with no gap, none planned, so the
     number of logged sessions must equal the last id's number — a lost or doubled entry breaks this */
  ok(d.real===d.lastN&&d.gaps.length===0, `${d.real} logged sessions in CHARGES — ids contiguous to chg-${String(d.lastN).padStart(3,'0')}${d.gaps.length?', gaps: '+d.gaps.join(','):''}`);
  ok(d.cell0.replace(/\D/g,'')===String(d.real), `Charging strip prints that count — "${d.cell0}"`);
  ok(d.day===6&&d.dayN===1&&d.dayIds.join()==='chg-032', `Day 6 has exactly one stop, and it is chg-032`);
  ok(d.pins===1&&d.pinSize===1&&d.pinPlanned===false, `one Pleasanton ⚡ pin on the map, located by id, a real session`);
  ok(d.life===d.wantLife&&d.lifeHas, `Lifetime layer carries it via lifeRows() (${d.life} rows)`);
  if(process.env.SHOTS){   /* named by the live footer — a verify-pass artefact, not a per-run one: SHOTS=1 */
    await p.waitForTimeout(400);
    await p.screenshot({path:path.resolve(__dirname,'..','design','verify',`v${await p.evaluate(()=>(document.querySelector('.appver').textContent.match(/v(\d+)/)||[])[1])}-pleasanton-${w}.png`)});
  }
  /* Spend: the row lands on the Day 6 card */
  const sp=await p.evaluate(()=>{
    document.getElementById('nav-spend').click();renderSpend();
    const e=state.spend.entries.filter(x=>x.id==='chg-032');
    const card=document.querySelector('#spendDays .spday[data-day="6"]');
    const txt=card?card.innerText.replace(/\s+/g,' '):'';
    return {n:e.length,a:e.length?e[0].amount:null,d:e.length?e[0].day:null,cat:e.length?e[0].cat:null,
      hasCard:!!card,rowText:txt.includes('Pleasanton')&&txt.includes('14.67'),
      dupes:state.spend.entries.length-new Set(state.spend.entries.map(x=>x.id)).size};});
  ok(sp.n===1&&sp.a===14.67&&sp.d===6&&sp.cat==='charging', `seeds one Day 6 charging row at $${sp.a}`);
  ok(sp.hasCard&&sp.rowText, `Spend's Day 6 card shows the $14.67 Pleasanton row`);
  ok(sp.dupes===0, `no duplicate spend ids`);
  ok(errs.length===0, `no page or console errors${errs.length?' — '+errs[0]:''}`);
  await c.close();
}

/* ---------- the home-type stop rule (v121) ----------
   Board ruling, Dec 11 2026: a stop with no hotel is city-level. It has no address line, no note and no maps
   link, its coordinates have at most two decimals, and its waypoint sits on the same point. No seed note
   carries a long digit run. Hotels draws no stored confirmation line, and the leaf it used to read is
   removed once. Fixtures are letter markers, never a real value. */
for(const [w,h] of [[393,852],[1194,834]]){
  console.log(`\n===== home-type stops @ ${w}×${h} =====`);
  const c=await b.newContext({viewport:{width:w,height:h}});
  const p=await c.newPage();const errs=[];
  p.on('pageerror',e=>errs.push('pageerror: '+e.message));
  p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text());});
  await p.goto(URL);await p.waitForTimeout(900);
  /* A. the data */
  const A=await p.evaluate(()=>{
    const dp=v=>{const s=String(v),i=s.indexOf('.');return i<0?0:s.length-i-1;},bad=[];let n=0;
    STOPS.filter(s=>!s.hotel).forEach(s=>{n++;
      ['addr','note','url','maps','linkLabel','detail'].forEach(f=>{if(s[f]!==undefined)bad.push(s.id+' carries '+f);});
      ['lat','lng'].forEach(f=>{if(dp(s[f])>2)bad.push(s.id+' '+f+' has '+dp(s[f])+' decimals');});
      const wp=WAYPTS.filter(x=>x.stop===s.id);
      if(wp.length!==1)bad.push(s.id+' has '+wp.length+' waypoints');
      else if(wp[0].lat!==s.lat||wp[0].lng!==s.lng)bad.push(s.id+' waypoint is not on the stop');});
    return {n:n,hotels:STOPS.filter(s=>s.hotel).length,bad:bad};});
  ok(A.n>0&&A.hotels>0, `STOPS has stops with a hotel (${A.hotels}) and without (${A.n})`);
  ok(A.bad.length===0, `a stop with no hotel has no address, note or maps link, at most two decimals, and its waypoint on the same point${A.bad.length?' — '+A.bad.join(' | '):''}`);
  /* C. no long digit run in any note the seed carries or writes */
  const C=await p.evaluate(()=>{const bad=[];let n=0;
    [['stop',STOPS],['charge',CHARGES],['expense',EXPENSES],['spend row',state.spend.entries]].forEach(g=>g[1].forEach(r=>{
      if(r&&r.note!==undefined){n++;if(/\d{9,}/.test(String(r.note)))bad.push(g[0]+' '+r.id);}}));
    return {n:n,bad:bad};});
  ok(C.n>0&&C.bad.length===0, `no note on a stop, charge, expense or seeded spend row has a run of nine or more digits (${C.n} notes)${C.bad.length?' — '+C.bad.join(', '):''}`);
  /* B. what is drawn: every Trip sub-tab visited, every night opened */
  await p.click('#nav-trip');await p.waitForTimeout(600);
  const drawn={};
  for(const k of SECS){
    await p.evaluate(s=>setTripSeg(s),k);await p.waitForTimeout(500);
    if(k==='itinerary')drawn.cards=await p.evaluate(()=>STOPS.map(s=>{const card=document.querySelector('#tripStops .card[data-stop="'+s.id+'"]');
      const maps=card?[].slice.call(card.querySelectorAll('a[href*="maps.apple.com"]')).map(a=>a.getAttribute('href')):null;
      const charger=s.q?'https://maps.apple.com/?q='+s.q:(s.sc2||null);
      return {id:s.id,hotel:!!s.hotel,found:!!card,other:maps?maps.filter(u=>u!==charger).length:-1,own:!!(maps&&s.maps&&maps.indexOf(s.maps)>=0)};}));
    if(k==='hotels'){
      const nights=await p.evaluate(()=>[].slice.call(document.querySelectorAll('#trHotels [data-night]')).map(e=>e.getAttribute('data-night')));
      drawn.nights=[];
      for(const n of nights){
        await p.evaluate(n=>{const r=document.querySelector('#trHotels [data-night="'+n+'"]');if(r&&r.getAttribute('aria-expanded')!=='true')toggleHotel(n);},n);
        await p.waitForTimeout(300);
        drawn.nights.push(await p.evaluate(n=>{const s=STOPS.filter(x=>x.id===n)[0],det=document.querySelector('#trHotels .hoteldet');
          return {id:n,hotel:!!(s&&s.hotel),open:!!det,maps:det?det.querySelectorAll('a[href*="maps.apple.com"]').length:-1,label:det?/Confirmation/.test(det.textContent):false};},n));
      }
    }
  }
  const homeCards=drawn.cards.filter(x=>!x.hotel),hotelCards=drawn.cards.filter(x=>x.hotel);
  ok(homeCards.length>0&&homeCards.every(x=>x.found), `Itinerary draws a card for every stop with no hotel (${homeCards.map(x=>x.id).join(', ')})`);
  ok(homeCards.every(x=>x.other===0), `…and none of them draws a maps link other than its charger search${homeCards.filter(x=>x.other!==0).map(x=>' — '+x.id).join('')}`);
  ok(hotelCards.length>0&&hotelCards.every(x=>x.own), `every hotel card still draws its own maps link`);
  const homeNights=drawn.nights.filter(x=>!x.hotel),hotelNights=drawn.nights.filter(x=>x.hotel);
  ok(drawn.nights.length>0&&drawn.nights.every(x=>x.open), `Hotels opened every night (${drawn.nights.length})`);
  ok(homeNights.every(x=>x.maps===0), `a night at a stop with no hotel draws no maps link${homeNights.filter(x=>x.maps!==0).map(x=>' — '+x.id).join('')}`);
  ok(hotelNights.length>0&&hotelNights.every(x=>x.maps>0), `a hotel night still draws its maps link`);
  ok(drawn.nights.every(x=>!x.label), `no night draws a confirmation line`);
  ok(errs.length===0, `no page or console errors${errs.length?' — '+errs[0]:''}`);
  await c.close();
  /* E. a store that carries the old confirmation leaf: removed on one load, and a second load changes nothing */
  const c2=await b.newContext({viewport:{width:w,height:h}});
  const q=await c2.newPage();const errs2=[];
  q.on('pageerror',e=>errs2.push('pageerror: '+e.message));
  await q.goto(URL);await q.waitForTimeout(600);
  await q.evaluate(()=>{const s=JSON.parse(localStorage.getItem('sfMoveApp_v1'));delete s.tripConfRetiredV1;s.trip.conf={coalinga:'ZQXJ-CONF-MARKER'};localStorage.setItem('sfMoveApp_v1',JSON.stringify(s));});
  const planted=await q.evaluate(()=>localStorage.getItem('sfMoveApp_v1').indexOf('ZQXJ-CONF-MARKER')>=0);
  await q.reload();await q.waitForTimeout(900);
  const once=await q.evaluate(()=>{const raw=localStorage.getItem('sfMoveApp_v1'),s=JSON.parse(raw);return {raw:raw,left:raw.indexOf('ZQXJ-CONF-MARKER')>=0,leaf:s.trip.conf!==undefined,flag:s.tripConfRetiredV1===true};});
  ok(planted&&!once.left&&!once.leaf&&once.flag, `a stored confirmation leaf is removed on the first load (planted ${planted}, left ${once.left}, flag ${once.flag})`);
  await q.reload();await q.waitForTimeout(900);
  ok((await q.evaluate(()=>localStorage.getItem('sfMoveApp_v1')))===once.raw, `a second load changes no byte of the store`);
  /* opening a night is itself a stored choice, so the drawing check comes after the byte check */
  await q.click('#nav-trip');await q.waitForTimeout(400);await q.evaluate(()=>setTripSeg('hotels'));await q.waitForTimeout(400);
  await q.evaluate(()=>toggleHotel('coalinga'));await q.waitForTimeout(300);
  ok(await q.evaluate(()=>document.getElementById('trHotels').textContent.indexOf('ZQXJ')<0), `…and Hotels draws none of it`);
  ok(errs2.length===0, `no page errors on the store with the old leaf${errs2.length?' — '+errs2[0]:''}`);
  await c2.close();
}

await b.close();
console.log(FAIL?`\n${FAIL} FAILURE(S)`:'\nALL CHECKS PASSED');
process.exit(FAIL?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
