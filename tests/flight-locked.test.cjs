'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const app=readFileSync('app.js','utf8'),html=readFileSync('index.html','utf8'),css=readFileSync('styles.css','utf8');
const start=app.indexOf('const TRANSFER_MODES='),end=app.indexOf('function normalizeSouvenirs(',start);
const fmtStart=app.indexOf('function fmtTime(min,day){'),fmtSrc=app.slice(fmtStart,app.indexOf('\n',fmtStart));
const json=v=>JSON.stringify(v);
function harness(places=[],dates=true){
 const state={places,transfers:[],startDate:dates?'2027-02-21':'',endDate:dates?'2027-02-26':''};
 const error={textContent:'',hidden:true},messages=[];
 const parse=v=>{const [y,m,d]=v.split('-').map(Number);return new Date(y,m-1,d,12);};
 const context={
  state,START_MIN:360,END_MIN:1380,PX_PER_MIN:44/60,selectedDay:0,
  $:s=>s==='#transferError'?error:null,id:()=>'f'+Math.random().toString(36).slice(2),structuredClone,undoSnapshot:null,undoMessage:'',
  hasTripDates:()=>!!state.startDate,
  dayCount:()=>state.startDate?Math.round((parse(state.endDate)-parse(state.startDate))/86400000)+1:0,
  dateAt:i=>{const d=parse(state.startDate);d.setDate(d.getDate()+i);return d;},
  dateKey:d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`,
  persist:()=>{},renderTimeline:()=>{},renderItinerary:()=>{},closeModal:()=>{},
  showToast:m=>messages.push(m),showUndoToast:m=>messages.push(m),
  esc:v=>String(v),icon:()=>'',cat:()=>({color:'#000'})
 };
 const f=runInNewContext(app.slice(start,end)+';'+fmtSrc+';({normalizeTransfers,transferSegments,transfersOn,transferConflict,transferIsMovable,renderTransferRow,saveTransfer,daySheet,dayRange,localToSheet,fmtTime,computeFlightArrival,tzOffsetMin})',context);
 return {...f,state,error,messages};
}
const event=values=>({preventDefault(){},currentTarget:{elements:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,k==='locked'?{checked:!!v}:{value:String(v)}]))}});
const outbound={id:'',day:'0',mode:'flight',start:'21:00',end:'09:00',depTz:'Asia/Tokyo',arrTz:'Pacific/Honolulu',from:'成田空港',to:'ホノルル空港',line:'JL782',note:'',locked:true,zone:''};

test('flights are fixed by default and ordinary events stay movable',()=>{
 const h=harness();
 const [flight,bus]=h.normalizeTransfers([
  {id:'a',day:0,mode:'flight',start:1260,end:540,arriveDay:0,depTz:'Asia/Tokyo',arrTz:'Pacific/Honolulu'},
  {id:'b',day:2,mode:'bus',start:600,end:630}
 ]);
 assert.equal(flight.locked,true);assert.equal(flight.depTz,'Asia/Tokyo');
 assert.equal(bus.locked,false);
 assert.equal(h.transferIsMovable(flight),false);assert.equal(h.transferIsMovable(bus),true);
});
test('arrival date and flight time are worked out from the two time zones',()=>{
 const h=harness();
 const out=h.computeFlightArrival(0,21*60,9*60,'Asia/Tokyo','Pacific/Honolulu');
 assert.equal(out.arriveDay,0);assert.equal(out.minutes,7*60);
 const back=h.computeFlightArrival(5,13*60,17*60+30,'Pacific/Honolulu','Asia/Tokyo');
 assert.equal(back.arriveDay,6);assert.equal(back.minutes,9*60+30);
 assert.equal(h.tzOffsetMin('Pacific/Honolulu',Date.UTC(2027,1,21)),-600);
});
test('crossing the date line eastward turns the day into one continuous Tokyo→Honolulu sheet',()=>{
 const h=harness([{id:'morning',name:'朝食',day:0,start:7*60,duration:60},{id:'beach',name:'ビーチ',day:0,start:10*60,duration:120}]);
 h.saveTransfer(event(outbound));
 assert.equal(h.state.transfers.length,1,h.error.textContent);
 const s=h.daySheet(0);
 assert.equal(s.split,true);assert.equal(s.startMin,0);assert.equal(s.endMin,43*60);
 assert.equal(s.changes[0].min,28*60);
 assert.equal(h.fmtTime(21*60,0),'21:00');assert.equal(h.fmtTime(28*60,0),'09:00');
 // Places keep their wall-clock time: 07:00 stays in Japan, 10:00 becomes Honolulu time after landing.
 const [morning,beach]=h.state.places;
 assert.equal(morning.start,7*60);
 assert.equal(beach.start,h.localToSheet(0,10*60,'Pacific/Honolulu'));
 assert.equal(h.fmtTime(beach.start,0),'10:00');
 // The flight blocks 21:00 JST – 09:00 HST only.
 assert.equal(h.transferConflict(0,22*60,23*60),true);
 assert.equal(h.transferConflict(0,h.localToSheet(0,12*60,'Pacific/Honolulu'),h.localToSheet(0,13*60,'Pacific/Honolulu')),false);
 const [from,to]=h.dayRange(0);assert.equal(from,360);assert.equal(to,42*60);
 assert.match(h.renderTransferRow(h.state.transfers[0]),/JL782/);
 // Following days are plain Honolulu days.
 assert.equal(h.daySheet(1).split,false);assert.equal(h.fmtTime(600,1),'10:00');
});
test('the westbound return flight ends one day and starts the next at the arrival time',()=>{
 const h=harness();
 h.saveTransfer(event(outbound));
 h.saveTransfer(event({...outbound,day:'5',start:'13:00',end:'17:30',depTz:'Pacific/Honolulu',arrTz:'Asia/Tokyo',line:'JL783'}));
 assert.equal(h.state.transfers.length,2,h.error.textContent);
 const back=h.state.transfers.find(t=>t.line==='JL783');
 assert.equal(back.arriveDay,6);
 const segs=h.transferSegments(back);
 assert.equal(json(segs.map(s=>[s.day,s.part])),json([[5,'whole']]));
 assert.equal(h.daySheet(5).endMin,22*60+30);
 assert.equal(h.transfersOn(5).length,1);
});
test('ordinary events can be locked; form and styles expose time zones',()=>{
 const h=harness([],false);
 h.saveTransfer(event({...outbound,mode:'event',start:'18:00',end:'20:00',line:'ディナー予約',locked:true}));
 assert.equal(h.error.textContent,'日付を選び直してください');
 const h2=harness();
 h2.saveTransfer(event({...outbound,mode:'event',start:'18:00',end:'20:00',line:'ディナー予約',locked:true}));
 assert.equal(h2.state.transfers[0].locked,true);
 assert.equal(h2.transferIsMovable(h2.state.transfers[0]),false);
 for(const name of ['depTz','arrTz','zone','locked'])assert.match(html,new RegExp('name="'+name+'"'));
 assert.match(html,/value="flight"/);assert.match(html,/id="flightSummary"/);
 assert.match(css,/\.timeline-transfer\.is-locked/);assert.match(css,/\.tz-divider\{/);
 assert.match(app,/if\(transferGesture\|\|!transferIsMovable\(record\)\)return;/);
 assert.match(app,/\[START_MIN,END_MIN\]=dayRange\(selectedDay\)/);
});
