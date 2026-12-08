'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const app=readFileSync('app.js','utf8'),html=readFileSync('index.html','utf8'),css=readFileSync('styles.css','utf8');
const start=app.indexOf('const TRANSFER_MODES='),end=app.indexOf('function normalizeSouvenirs(',start);
function harness(places=[]){
 const state={places,transfers:[]},error={textContent:'',hidden:true},messages=[];
 const context={
  state,START_MIN:360,END_MIN:1380,PX_PER_MIN:44/60,selectedDay:0,
  $:s=>s==='#transferError'?error:null,id:()=>'f1',structuredClone,undoSnapshot:null,undoMessage:'',
  dayCount:()=>7,persist:()=>{},renderTimeline:()=>{},renderItinerary:()=>{},closeModal:()=>{},
  showToast:m=>messages.push(m),showUndoToast:m=>messages.push(m),
  fmtTime:m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'),
  esc:v=>String(v),icon:()=>'',cat:()=>({color:'#000'})
 };
 const f=runInNewContext(app.slice(start,end)+';({normalizeTransfers,transferSegments,transfersOn,transferConflict,transferIsMovable,renderTransferRow,saveTransfer})',context);
 return {...f,state,error,messages};
}
const event=values=>({preventDefault(){},currentTarget:{elements:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,k==='locked'?{checked:!!v}:{value:String(v)}]))}});
const base={id:'',day:'1',mode:'flight',start:'21:00',end:'09:00',arriveDay:'1',from:'成田空港',to:'ホノルル空港',line:'JL782',note:'',locked:true};

test('flights are fixed by default and keep the arrival day',()=>{
 const h=harness();
 const [flight,bus]=h.normalizeTransfers([
  {id:'a',day:1,mode:'flight',start:1260,end:540,arriveDay:1},
  {id:'b',day:2,mode:'bus',start:600,end:630}
 ]);
 assert.equal(flight.locked,true);assert.equal(flight.arriveDay,1);
 assert.equal(bus.locked,false);
 assert.equal(h.transferIsMovable(flight),false);
 assert.equal(h.transferIsMovable(bus),true);
});
test('a same-day time-zone flight blocks the departure evening and the arrival morning',()=>{
 const h=harness();
 h.saveTransfer(event(base));
 assert.equal(h.state.transfers.length,1,h.error.textContent);
 const segs=h.transferSegments(h.state.transfers[0]);
 assert.equal(JSON.stringify(segs.map(s=>[s.day,s.start,s.end])),JSON.stringify([[1,1260,1440],[1,0,540]]));
 assert.equal(h.transferConflict(1,480,600),true);
 assert.equal(h.transferConflict(1,600,720),false);
 assert.equal(h.transferConflict(1,1290,1320),true);
 assert.match(h.renderTransferRow(h.state.transfers[0]),/現地時間/);
});
test('an overnight flight appears on the arrival day too',()=>{
 const h=harness();
 h.saveTransfer(event({...base,day:'0',start:'22:00',end:'06:30',arriveDay:'1'}));
 const flight=h.state.transfers[0];
 assert.equal(flight.arriveDay,1);
 assert.equal(h.transfersOn(0).length,1);assert.equal(h.transfersOn(1).length,1);
 assert.equal(h.transferConflict(1,360,420),true);
 assert.match(h.renderTransferRow(flight,1),/到着/);
});
test('ordinary events can be locked and the form exposes the lock',()=>{
 const h=harness();
 h.saveTransfer(event({...base,mode:'event',start:'18:00',end:'20:00',line:'ディナー予約',locked:true}));
 assert.equal(h.state.transfers[0].locked,true);
 assert.equal(h.transferIsMovable(h.state.transfers[0]),false);
 assert.match(html,/value="flight"/);assert.match(html,/name="locked"/);assert.match(html,/name="arriveDay"/);
 assert.match(css,/\.timeline-transfer\.is-locked/);
 assert.match(app,/if\(transferGesture\|\|!transferIsMovable\(record\)\)return;/);
});
