// Regression tests for review findings F1–F8 (see CLAUDE_FINDINGS.txt).
// Runs real source slices from the current HTML in node:vm. Unlike priority-tests.cjs, the
// module-level helpers are evaluated in a context with NO global `symbol`, matching the browser.
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync('outputs/optionstrat_color_lab.html','utf8');
const slice=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);if(i<0||j<0)throw Error('Missing source slice: '+a);return html.slice(i,j);};
const enums=slice('      const OptionType','      /*');
const core=slice('      function cdf','      const formatCurrency');
const data=slice('      const deepExtract','      const TRADE_CACHE')+slice('      const chainContractPrice','      const generatePythonCode');
const helpers=slice('      const validateStrategyImport','      const comparisonRows');
const fetchSrc=slice('        const handleYahooFetch =','        // --- Initial auto-load');
const loadSrc=slice('        const loadSavedStrategy =','        const deleteSavedStrategy');
const persistSrc=slice('        const storageReady = useRef(false);','        // Initial market load');
const updateSrc=slice('        const updateLeg =','        const totalCost');
const saveSrc=slice('        const saveCurrentStrategy =','        const loadSavedStrategy');
const results=[];const pending=[];
const test=(name,fn)=>pending.push((async()=>{try{await fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:e.message})}})());
const setterNames=['MarketLoading','MarketError','CallCount','DataRelay','Market','Symbol','DraftSymbol','UnderlyingSource','CurrentPrice','LastUpdated','Iv','SelectedExpiryEpoch','LoadNotice','Model','StrategyType','CodeVerified'];
const baseContext=()=>{const ctx=vm.createContext({console,Math,Date,Number,Map,Set,String,JSON,Promise,Error,Array,Object});vm.runInContext(enums+core+data+helpers+';globalThis.normalizeCboeOptions=normalizeCboeOptions;',ctx);return ctx;};
const chainFor=(sym,spot)=>{const e=new Date(Date.now()+30*864e5);const ymd=String(e.getUTCFullYear()).slice(2)+String(e.getUTCMonth()+1).padStart(2,'0')+String(e.getUTCDate()).padStart(2,'0');const k=String(spot*1000).padStart(8,'0');
  return {timestamp:'2026-11-20 16:15:00',data:{current_price:spot,iv30:18,options:[{option:`${sym}${ymd}C${k}`,bid:9,ask:9.2,iv:.2},{option:`${sym}${ymd}P${k}`,bid:8,ask:8.2,iv:.22}]}};};
// Runs handleYahooFetch inside a closure that owns App-like state, as in the browser.
const runFetch=async({symbol,previous,chain,fetchSymbol,opts={}})=>{
  const ctx=baseContext();const state={};const calls={apply:[],history:[]};
  ctx.normalized=chain?ctx.normalizeCboeOptions(chainFor(fetchSymbol,chain)):null;
  ctx.getTradeData=async s=>({symbol:s,price:chain||100,fetchedAt:Date.now(),quote:{name:s,source:'Yahoo regular market quote',timestamp:Date.now(),delay:null,prevClose:null},chain:ctx.normalized});
  ctx.applyStrategy=async(t,p,v)=>{calls.apply.push({t,p,v})};ctx.setHistory=v=>calls.history.push(v);
  for(const n of setterNames)ctx['set'+n]=v=>{state[n]=v};
  vm.runInContext(`(function(){let symbol=${JSON.stringify(symbol)},draftSymbol=symbol,iv=20,strategyType='Custom';const requestVersion={current:0},previousSymbolRef={current:${JSON.stringify(previous)}},marketRef={current:null};${fetchSrc};globalThis.fetchQuote=handleYahooFetch;})()`,ctx);
  await ctx.fetchQuote(fetchSymbol,opts);return {state,calls};
};

// ---- F1 ----
test('F1 atmIvFromChain runs without a global symbol',()=>{const ctx=baseContext();ctx.chain=ctx.normalizeCboeOptions(chainFor('SPY',600));
  const iv=vm.runInContext('atmIvFromChain({symbol:"SPY",price:600,chain},600,30,"SPY")',ctx);assert(Math.abs(iv-21)<1e-9,'ATM IV '+iv);
  assert.equal(vm.runInContext('atmIvFromChain({symbol:"SPY",price:600,chain},600,30,"QQQ")',ctx),null);});
test('F1 live fetch with a chain sets IV and rebuilds without error',async()=>{const {state,calls}=await runFetch({symbol:'SPY',previous:null,chain:600,fetchSymbol:'SPY',opts:{rebuild:true,template:'Iron Condor'}});
  assert.equal(state.MarketError,null,'error: '+state.MarketError);assert.equal(state.Iv,21);assert.equal(state.CurrentPrice,600);
  assert.equal(calls.apply.length,1);assert.equal(calls.apply[0].t,'Iron Condor');assert.equal(calls.apply[0].p,600);});
test('F1 new ticker with a chain rebuilds at the new spot',async()=>{const {state,calls}=await runFetch({symbol:'SPY',previous:'SPY',chain:230,fetchSymbol:'AAPL'});
  assert.equal(state.MarketError,null,'error: '+state.MarketError);assert.equal(state.Symbol,'AAPL');assert.equal(calls.apply.length,1);assert.equal(calls.apply[0].p,230);});

// ---- F2 ----
test('F2 loading a saved strategy records its symbol',()=>{const ctx=baseContext();const prev={current:'SPY'};ctx.previousSymbolRef=prev;
  Object.assign(ctx,{marketRef:{current:{}},model:{rate:.05},invalidateQuote:()=>{},setLegs:()=>{},replaceLegs:()=>{},setHistory:()=>{},window:{scrollTo:()=>{}}});
  for(const n of setterNames)ctx['set'+n]=()=>{};
  vm.runInContext(loadSrc+'loadSavedStrategy({symbol:"AAPL",underlyingPrice:230,underlyingIv:25,legs:[],model:{rate:.04}});',ctx);
  assert.equal(prev.current,'AAPL');});
test('F2 refresh of the loaded symbol keeps the loaded legs',async()=>{const {calls}=await runFetch({symbol:'AAPL',previous:'AAPL',chain:null,fetchSymbol:'AAPL'});
  assert.equal(calls.apply.length,0,'applyStrategy called');assert(!calls.history.some(h=>Array.isArray(h)&&!h.length),'history cleared');});
test('F2 explicit fetch of a different ticker still rebuilds',async()=>{const {calls}=await runFetch({symbol:'AAPL',previous:'AAPL',chain:null,fetchSymbol:'MSFT'});assert.equal(calls.apply.length,1);});

// ---- F3 ----
const model={rate:.05,dividend:0,commission:0,stockCommission:0,slippage:0};
const leg={id:'a',type:'Call',action:'Buy',strike:600,expiry:30,iv:18,price:9,contracts:1,model};
const saved=(extra={})=>({id:'s',name:'n',symbol:'SPY',timestamp:1,underlyingPrice:600,underlyingIv:18,model,legs:[leg],...extra});
// Runs the two real persistence effects, in commit order, against a fake localStorage.
const runPersistence=(storedValue,session=[])=>{const ctx=baseContext();const store=new Map();if(storedValue!==undefined)store.set('optionstrat_saved_strategies',storedValue);
  const effects=[];let savedStrategies=session,notice=null;
  Object.assign(ctx,{persistStrategies:true,localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))},
    useRef:(()=>{const ref={current:false};return ()=>ref;})(),useEffect:fn=>effects.push(fn),setStorageNotice:v=>notice=v,setSavedStrategies:v=>{savedStrategies=typeof v==='function'?v(savedStrategies):v}});
  vm.runInContext('const STORAGE_KEY="optionstrat_saved_strategies",STORAGE_BACKUP_KEY="optionstrat_saved_strategies_backup";globalThis.getSaved=()=>savedStrategies;',ctx);
  ctx.savedStrategies=session;
  vm.runInContext('(function(){'+persistSrc+'})()',ctx);
  effects.forEach(fn=>fn());                                    // commit that enables persistence
  ctx.savedStrategies=savedStrategies;effects.length=0;
  vm.runInContext('(function(){'+persistSrc+'})()',ctx);         // re-render after setSavedStrategies
  effects[1]();                                                 // only the [savedStrategies] effect re-runs
  return {store,savedStrategies,notice,effects,ctx};
};
test('F3 one invalid stored entry no longer wipes the valid ones',()=>{const raw=JSON.stringify([saved(),saved({legs:[]})]);const r=runPersistence(raw);
  assert.equal(r.savedStrategies.length,1);assert.equal(r.store.get('optionstrat_saved_strategies_backup'),raw,'original not backed up');assert(/1 saved strategy was invalid/.test(r.notice||''),'notice '+r.notice);});
test('F3 corrupt JSON is backed up before the main key is rewritten',()=>{const r=runPersistence('{not json');assert.equal(r.store.get('optionstrat_saved_strategies_backup'),'{not json');assert(r.notice);});
test('F3 clean storage loads without backup or notice',()=>{const r=runPersistence(JSON.stringify([saved(),saved()]));assert.equal(r.savedStrategies.length,2);assert(!r.store.has('optionstrat_saved_strategies_backup'));assert.equal(r.notice,null);});
test('F3 parseStoredStrategies validates per entry',()=>{const ctx=baseContext();const p=vm.runInContext('parseStoredStrategies',ctx);
  const r=p(JSON.stringify([saved(),saved({legs:[{...leg,iv:600}]}),null,saved()]));assert.equal(r.valid.length,2);assert.equal(r.rejected,2);assert(r.needsBackup);
  assert.deepEqual({...p('{}'),valid:[]},{valid:[],rejected:0,needsBackup:true});});
const trySave=(legs,{price=600,iv=18,name='My strategy'}={})=>{const ctx=baseContext();const out={alerts:[],saved:null};
  Object.assign(ctx,{strategyType:'Custom',symbol:'SPY',legs,currentPrice:price,iv,model,alert:m=>out.alerts.push(m),setSavedStrategies:f=>{out.saved=f([])},
    // AR6: the name now comes from the in-page dialog; answer it the way the user would.
    setDialog:spec=>{out.dialog=spec;if(spec.validate&&spec.validate(name))return;spec.onOk(name);}});
  vm.runInContext(saveSrc+'saveCurrentStrategy();',ctx);return out;};
for(const [label,legs,opts] of [['zero legs',[]],['41 legs',Array(41).fill(leg)],['leg IV 600',[{...leg,iv:600}]],['DTE 4000',[{...leg,expiry:4000}]],['underlying 200000',[leg],{price:200000}]])
  test(`F3 save rejects strategy the loader would reject: ${label}`,()=>{const r=trySave(legs,opts);assert.equal(r.saved,null);assert.equal(r.alerts.length,1);assert(/Cannot save/.test(r.alerts[0]));});
test('F3 valid strategy saves and round-trips through the loader',()=>{const r=trySave([leg]);assert.equal(r.alerts.length,0);assert.equal(r.saved.length,1);assert.equal(r.saved[0].name,'My strategy');
  const ctx=baseContext();const p=vm.runInContext('parseStoredStrategies',ctx)(JSON.stringify(r.saved));assert.equal(p.valid.length,1);assert.equal(p.rejected,0);});

// ---- F4 ----
test('F4 enabling persistence merges session and stored strategies',()=>{const session=[saved({id:'sess',name:'session one'})];
  const r=runPersistence(JSON.stringify([saved({id:'b',timestamp:123})]),session);
  assert.deepEqual(r.savedStrategies.map(s=>s.id),['sess','b']);assert.equal(r.savedStrategies[1].timestamp,123);
  const written=JSON.parse(r.store.get('optionstrat_saved_strategies'));assert.deepEqual(written.map(s=>s.id),['sess','b'],'merged list persisted');});
test('F4 session copy wins when ids collide; no duplicates',()=>{const r=runPersistence(JSON.stringify([saved({id:'same',name:'stored'})]),[saved({id:'same',name:'session'})]);
  assert.equal(r.savedStrategies.length,1);assert.equal(r.savedStrategies[0].name,'session');});
test('F4 bad timestamps become null and duplicate or unsafe ids are renamed',()=>{const ctx=baseContext();const p=vm.runInContext('parseStoredStrategies',ctx);
  const r=p(JSON.stringify([saved({id:'d',timestamp:'yesterday'}),saved({id:'d',timestamp:Date.now()+1e12}),saved({id:'<script>',timestamp:5})]));
  assert.deepEqual(r.valid.map(s=>s.id),['d','stored-1','stored-2']);assert.deepEqual(r.valid.map(s=>s.timestamp),[null,null,5]);});

// ---- F5 / F8 (leg editor) ----
const runUpdate=(start,field,value,extra={})=>{const ctx=baseContext();let o;Object.assign(ctx,{legs:[start],stockPrice:600,iv30:18,model:{rate:.05,dividend:0},chainLookup:null,setLegs:x=>o=x,spotProvenance:()=>({premiumSource:'Underlying: Yahoo regular market quote',quoteTimestamp:1234}),...extra});
  vm.runInContext('{'+updateSrc+`updateLeg("x",${JSON.stringify(field)},${JSON.stringify(value)});}`,ctx);return o[0];};
const callLeg={id:'x',type:'Call',action:'Buy',strike:600,expiry:30,iv:18,price:12,contracts:1,premiumSource:'CBOE bid/ask midpoint'};
test('F5 Stock -> Call restores 30 DTE and the current IV, and prices it',()=>{const st=runUpdate(callLeg,'type','Stock');const back=runUpdate(st,'type','Call');
  assert.equal(back.expiry,30);assert.equal(back.iv,18);assert(back.price>5&&back.price<30,'price '+back.price);assert.equal(back.premiumSource,'Theoretical model');});
test('F5 Stock -> Put falls back to 30% IV when no IV is known',()=>{const st=runUpdate(callLeg,'type','Stock');const back=runUpdate(st,'type','Put',{iv30:null});assert.equal(back.iv,30);assert.equal(back.expiry,30);});
test('F5 Call -> Put keeps the existing DTE and IV',()=>{const r=runUpdate({...callLeg,expiry:45,iv:25},'type','Put');assert.equal(r.expiry,45);assert.equal(r.iv,25);});
test('F8 Call -> Stock is labelled with the underlying source',()=>{const st=runUpdate(callLeg,'type','Stock');assert.equal(st.premiumSource,'Underlying: Yahoo regular market quote');assert.equal(st.quoteTimestamp,1234);assert.equal(st.price,600);});
test('F8 Call -> Stock without provenance is labelled unknown, not theoretical',()=>{const st=runUpdate(callLeg,'type','Stock',{spotProvenance:undefined});assert.equal(st.premiumSource,'Underlying spot (source unknown)');});
const provSrc=slice('        const spotProvenance =','        const applyStrategy');
const applySrc=slice('        const applyStrategy =','        // --- LIVE CHAIN ENRICHMENT');
const hedgeSrc=slice('        const handleDeltaHedge =','        const saveCurrentStrategy');
test('F8 template and hedge stock legs carry spot provenance',async()=>{const ctx=baseContext();let built=null,hedged=null,type=null;
  Object.assign(ctx,{marketRef:{current:{source:'Yahoo regular market quote',quoteTimestamp:99}},underlyingSource:'Manual underlying',model:{rate:.05,dividend:0},symbol:'SPY',
    setStrategyType:t=>type=t,setLoadNotice:()=>{},enrichLegsFromChain:async l=>{built=l},legs:[{...callLeg,model:{rate:.05,dividend:0}}],currentPrice:600,setLegs:l=>hedged=l,alert:()=>{}});
  vm.runInContext('(function(){'+provSrc+applySrc+hedgeSrc+'globalThis.apply=applyStrategy;globalThis.hedge=handleDeltaHedge;globalThis.prov=spotProvenance;})()',ctx);
  await ctx.apply('Covered Call (Buy-Write)',600,18);const stock=built.find(l=>l.type==='Stock');
  assert.equal(stock.premiumSource,'Underlying: Yahoo regular market quote');assert.equal(stock.quoteTimestamp,99);
  assert.equal(built.find(l=>l.type==='Call').premiumSource,'Theoretical model');
  ctx.hedge();const h=hedged[hedged.length-1];assert.equal(h.type,'Stock');assert.equal(h.premiumSource,'Underlying: Yahoo regular market quote');assert.equal(type,'Custom');
  ctx.marketRef.current=null;const p=ctx.prov();assert.equal(p.premiumSource,'Underlying: Manual underlying');assert.equal(p.quoteTimestamp,null);});

// ---- F6 ----
// Shape and values from the live Yahoo SPY response retrieved 2026-11-22 (session of 2026-11-20).
const liveShape={meta:{regularMarketPrice:689.81,regularMarketTime:1795208404,chartPreviousClose:754.37},
  timestamp:[1794843000,1794929400,1795015800,1795102200,1795188600],indicators:{quote:[{close:[739.95,732.44,730.2,715.87,689.81]}]}};
const prevClose=()=>vm.runInContext('yahooPreviousClose',baseContext());
test('F6 previous close is the prior session, not chartPreviousClose',()=>assert.equal(prevClose()(liveShape),715.87));
test('F6 meta.previousClose is preferred when present',()=>assert.equal(prevClose()({...liveShape,meta:{...liveShape.meta,previousClose:716}}),716));
test('F6 later bars, null closes and missing data are handled',()=>{const f=prevClose();
  assert.equal(f({...liveShape,timestamp:[...liveShape.timestamp,1795275000],indicators:{quote:[{close:[...liveShape.indicators.quote[0].close,null]}]}}),715.87);
  assert.equal(f({...liveShape,indicators:{quote:[{close:[739.95,732.44,730.2,null,689.81]}]}}),730.2);
  assert.equal(f({meta:{chartPreviousClose:1}}),null);});

// ---- F7 ----
const gtdSrc=slice('      const getTradeData','      const chainContractPrice');
const runGtd=async(yahoo,cboe)=>{const ctx=baseContext();ctx.mock=u=>u.includes('yahoo')?yahoo:cboe;
  vm.runInContext(`(function(){const fetchViaRelay=async u=>{const v=globalThis.mock(u);if(v instanceof Error)throw v;return v;};const TRADE_CACHE=new Map();${gtdSrc};globalThis.g=getTradeData;})()`,ctx);return ctx.g('SPY');};
test('F7 string price from a relay is rejected instead of reaching state',async()=>{await assert.rejects(runGtd({chart:{result:[{meta:{regularMarketPrice:'600.5'}}]}},Error('x')),/Neither Yahoo nor CBOE/);});
test('F7 non-finite / out-of-range prices are rejected',async()=>{for(const p of [Infinity,-5,0,2e6,NaN])await assert.rejects(runGtd({chart:{result:[{meta:{regularMarketPrice:p}}]}},Error('x')));});
test('F7 Yahoo without a price falls back to CBOE and is not labelled Yahoo',async()=>{const d=await runGtd({chart:{result:[{meta:{symbol:'SPY',regularMarketTime:5}}]}},{timestamp:'t',data:{current_price:601,options:[]}});
  assert.equal(d.price,601);assert.equal(d.quote.source,null);assert.equal(d.quote.timestamp,null);});
const ymd=()=>{const e=new Date(Date.now()+30*864e5);return String(e.getUTCFullYear()).slice(2)+String(e.getUTCMonth()+1).padStart(2,'0')+String(e.getUTCDate()).padStart(2,'0');};
test('F7 CBOE string and garbage fields are ignored; numeric ones parse',()=>{const ctx=baseContext();const y=ymd();
  const n=ctx.normalizeCboeOptions({timestamp:{evil:1},data:{current_price:'600',iv30:'x',options:[null,{option:42},{option:`SPY${y}C00600000`,bid:'9',ask:'9.2',last_trade_price:8.5,iv:'0.2',delta:7},{option:`SPY${y}P00600000`,bid:8,ask:8.2,iv:0.22,prev_day_close:'1'}]}});
  assert.equal(n.price,null);assert.equal(n.iv30,null);assert.equal(n.asOf,null);const rows=Object.values(n.chains)[0];const c=rows.calls[0],p=rows.puts[0];
  assert.equal(c.mid,0);assert.equal(c.price,8.5);assert.equal(c.premiumSource,'CBOE last trade');assert.equal(c.iv,null);assert.equal(c.delta,0);
  assert.equal(p.mid,8.1);assert.equal(p.iv,22);});
test('F7 crossed CBOE quote (ask < bid) is not used as a midpoint',()=>{const ctx=baseContext();
  const n=ctx.normalizeCboeOptions({data:{options:[{option:`SPY${ymd()}C00600000`,bid:9,ask:3,theo:6}]}});const c=Object.values(n.chains)[0].calls[0];
  assert.equal(c.mid,0);assert.equal(c.premiumSource,'CBOE theoretical');assert.equal(c.price,6);});
test('F7 app root is wrapped in an error boundary',()=>{assert(/<AppErrorBoundary>\s*<App \/>\s*<\/AppErrorBoundary>/.test(html));assert(html.includes('static getDerivedStateFromError(error) { return { error }; }'));});

// ---- S1 (saved strategies age to today) ----
const DAY=86400000;
const helpersApi=()=>{const ctx=baseContext();return vm.runInContext('({ageSavedLegs,stampExpiryDates,describeAging,validateStrategyImport,parseStoredStrategies})',ctx);};
test('S1 ageSavedLegs uses expiryAt, then savedAt, and leaves stock alone',()=>{const {ageSavedLegs}=helpersApi();const now=Date.UTC(2026,10,22,12);
  const r=ageSavedLegs([{...leg,expiry:30,expiryAt:now+20*DAY},{...leg,expiry:30},{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:600,contracts:1}],now-9*DAY,now);
  assert.deepEqual(r.legs.map(l=>l.expiry),[20,21,0]);assert.equal(r.changed,2);assert.equal(r.expired,0);assert.equal(r.unknown,0);assert.equal(r.legs[1].expiryAt,now+21*DAY);});
test('S1 expired legs drop to 0 DTE and are counted',()=>{const {ageSavedLegs}=helpersApi();const now=Date.now();
  const r=ageSavedLegs([{...leg,expiry:5,expiryAt:now-DAY},{...leg,expiry:30,expiryAt:now+30*DAY}],now-40*DAY,now);
  assert.deepEqual(r.legs.map(l=>l.expiry),[0,30]);assert.equal(r.expired,1);assert.equal(r.changed,1);});
test('S1 with no save date or expiry date the DTE is kept and flagged unknown',()=>{const {ageSavedLegs,describeAging}=helpersApi();const r=ageSavedLegs([{...leg,expiry:30}],null);
  assert.equal(r.legs[0].expiry,30);assert.equal(r.unknown,1);assert(/Save date unknown/.test(describeAging(r,null)));});
test('S1 notice states elapsed days, expiries and unchanged premiums',()=>{const {ageSavedLegs,describeAging}=helpersApi();const now=Date.now();
  const r=ageSavedLegs([{...leg,expiry:5},{...leg,expiry:30}],now-9*DAY-3600000,now);const t=describeAging(r,now-9*DAY-3600000,now);
  assert(/Saved 9 days ago/.test(t),t);assert(/1 option leg has expired/.test(t),t);assert(/Entry premiums are unchanged/.test(t),t);
  assert.equal(describeAging(ageSavedLegs([{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:1,contracts:1}],now),now),null);});
test('S1 stampExpiryDates sets dates, keeps consistent ones and replaces edited ones',()=>{const {stampExpiryDates}=helpersApi();const now=Date.now();
  const r=stampExpiryDates([{...leg,expiry:30},{...leg,expiry:20,expiryAt:now+20*DAY+3600000},{...leg,expiry:45,expiryAt:now+20*DAY},{type:'Stock',expiry:0,expiryAt:123}],now);
  assert.equal(r[0].expiryAt,now+30*DAY);assert.equal(r[1].expiryAt,now+20*DAY+3600000);assert.equal(r[2].expiryAt,now+45*DAY);assert.equal(r[3].expiryAt,null);});
test('S1 import validation: expiryAt kept when valid, rejected when malformed; bad timestamp becomes null',()=>{const {validateStrategyImport:v}=helpersApi();const at=Date.now()+10*DAY;
  const ok=v(saved({timestamp:Date.now()+5*DAY,legs:[{...leg,expiryAt:at}]}));assert.equal(ok.legs[0].expiryAt,at);assert.equal(ok.timestamp,null);
  assert.equal(v(saved()).legs[0].expiryAt,null);assert.equal(v(saved({legs:[{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:600,contracts:1,expiryAt:'x'}]})).legs[0].expiryAt,null);
  for(const bad of ['soon',-1,Date.now()+4000*DAY])assert.throws(()=>v(saved({legs:[{...leg,expiryAt:bad}]})),/expiry date/);});
test('S1 save stamps dates; reload 5 days later ages 30 DTE to 25',()=>{const r=trySave([leg]);const rec=r.saved[0];assert.equal(typeof rec.timestamp,'number');
  assert(Math.abs(rec.legs[0].expiryAt-(rec.timestamp+30*DAY))<1,'expiryAt');const {parseStoredStrategies,ageSavedLegs}=helpersApi();
  const loaded=parseStoredStrategies(JSON.stringify(r.saved)).valid[0];assert.equal(loaded.legs[0].expiry,30);
  assert.equal(ageSavedLegs(loaded.legs,loaded.timestamp,rec.timestamp+5*DAY).legs[0].expiry,25);});
test('S1 loadSavedStrategy applies the aged legs and sets the notice',()=>{const ctx=baseContext();let replaced=null,notice=null;
  Object.assign(ctx,{previousSymbolRef:{current:'SPY'},marketRef:{current:{}},model:{rate:.05},invalidateQuote:()=>{},replaceLegs:l=>replaced=l,setLegs:()=>{throw Error('load must not create an undo entry')},
    setHistory:()=>{},window:{scrollTo:()=>{}}});for(const n of setterNames)ctx['set'+n]=()=>{};ctx.setLoadNotice=v=>notice=v;
  ctx.savedIn={symbol:'SPY',timestamp:Date.now()-10*DAY,underlyingPrice:600,underlyingIv:18,model,legs:[{...leg,expiry:30}]};
  vm.runInContext(loadSrc+'loadSavedStrategy(savedIn);',ctx);assert.equal(replaced[0].expiry,20);assert(/Saved 10 days ago/.test(notice),notice);});

// ---- S5 (undo history) ----
const legsSrc=slice('        const rawLegsRef=useRef','        const [compareSnapshot');
const ar58Steps=slice('      // AR58: undo / redo as pure steps','      // AR47: keep the browser');
const undoHarness=()=>{const ctx=vm.createContext({});const st={raw:[],history:[],type:null};
  Object.assign(ctx,{useRef:v=>({current:v}),useState:v=>[v,()=>{}],setFuture:()=>{},setRawLegs:v=>{st.raw=v},setCodeVerified:()=>{},setStrategyType:t=>{st.type=t},StrategyTemplate:{Custom:'Custom'},
    setHistory:v=>{st.history=typeof v==='function'?v(st.history):v;ctx.__h=st.history;}});
  // `history` is read from scope by undo(); keep it pointed at the latest state, as a re-render would.
  vm.runInContext(`(function(){Object.defineProperty(globalThis,'history',{get:()=>globalThis.__h||[],configurable:true});${ar58Steps};${legsSrc};globalThis.api={setLegs,replaceLegs,undo};})()`,ctx);ctx.__h=[];return {api:ctx.api,st};};
test('S5 a handler created once records the real previous legs (no stale closure)',()=>{const {api,st}=undoHarness();const handler=api.setLegs;
  handler(['A']);handler(['A','B']);assert.deepEqual(st.history,[[],['A']]);assert.deepEqual(st.raw,['A','B']);});
test('S5 functional updates apply to current legs',()=>{const {api,st}=undoHarness();api.setLegs(p=>[...p,'x']);api.setLegs(p=>[...p,'y']);assert.deepEqual(st.raw,['x','y']);assert.equal(st.history.length,2);});
test('S5 replaceLegs makes no undo entry and clears history; undo walks back',()=>{const {api,st}=undoHarness();api.setLegs(['A']);api.replaceLegs(['L']);assert.deepEqual(st.history,[]);
  api.setLegs(['L','M']);api.undo();assert.deepEqual(st.raw,['L']);assert.deepEqual(st.history,[]);assert.equal(st.type,'Custom');api.undo();assert.deepEqual(st.raw,['L']);});
test('S5 history keeps at most 30 entries',()=>{const {api,st}=undoHarness();for(let i=0;i<40;i++)api.setLegs([i]);assert.equal(st.history.length,30);assert.deepEqual(st.history.at(-1),[38]);});
test('S5 startup build and rebuild fetch leave no undo history',async()=>{assert(html.includes('applyStrategy(StrategyTemplate.IronCondor, 450, 20).then(() => setHistory([]));'));
  const {calls}=await runFetch({symbol:'SPY',previous:null,chain:null,fetchSymbol:'SPY',opts:{rebuild:true,template:'Iron Condor'}});
  assert(calls.history.some(h=>Array.isArray(h)&&!h.length),'history not cleared after startup rebuild');});

// ---- S2 (exchange timestamps are US Eastern) ----
const parseTs=()=>vm.runInContext('parseExchangeTimestamp',baseContext());
test(`S2 naive CBOE times are read as New York time (process TZ=${process.env.TZ||'system'})`,()=>{const p=parseTs();
  assert.equal(p('2026-11-20 16:15:00'),Date.UTC(2026,10,20,21,15));   // EST, UTC-5
  assert.equal(p('2026-07-01 16:15:00'),Date.UTC(2026,6,1,20,15));     // EDT, UTC-4
  assert.equal(p('2026-07-01T09:30'),Date.UTC(2026,6,1,13,30));
  assert.equal(p('2026-03-08 03:30:00'),Date.UTC(2026,2,8,7,30));      // just after spring-forward
  assert.equal(p('2026-03-08 01:30:00'),Date.UTC(2026,2,8,6,30));      // just before
  assert([Date.UTC(2026,10,1,5,30),Date.UTC(2026,10,1,6,30)].includes(p('2026-11-01 01:30:00')),'ambiguous fall-back hour');});
test('S2 explicit offsets and epoch numbers are respected',()=>{const p=parseTs();
  assert.equal(p('2026-11-20T16:15:00Z'),Date.UTC(2026,10,20,16,15));assert.equal(p('2026-11-20T16:15:00+01:00'),Date.UTC(2026,10,20,15,15));
  assert.equal(p(1795208404),1795208404000);assert.equal(p(1795208404000),1795208404000);});
test('S2 unrecognised or invalid values give null, not a wrong time',()=>{const p=parseTs();
  for(const v of ['yesterday','2026-13-01 10:00:00','2026-11-20 25:00:00','Nov 20 2026 4:15 PM','',{},null,undefined,-1,NaN,Infinity])assert.equal(p(v),null,String(v));});
test('S2 normalizeCboeOptions stores epoch ms for the chain and each contract',()=>{const ctx=baseContext();
  const n=ctx.normalizeCboeOptions({timestamp:'2026-11-20 16:15:00',data:{options:[{option:`SPY${ymd()}C00600000`,bid:9,ask:9.2}]}});
  assert.equal(n.asOf,Date.UTC(2026,10,20,21,15));assert.equal(Object.values(n.chains)[0].calls[0].quoteTimestamp,Date.UTC(2026,10,20,21,15));});
test('S2 formatStamp shows a zone name and handles legacy strings',()=>{const f=vm.runInContext('formatStamp',baseContext());
  const a=f(Date.UTC(2026,10,20,21,15)),b=f('2026-11-20 16:15:00');assert.equal(a,b);assert(/2026/.test(a)&&/(GMT|UTC|[A-Z]{2,4}T)/.test(a),a);assert.equal(f('junk'),null);});

// ---- S3 (governance text matches the data flows) ----
const charter=()=>{const ctx=baseContext();vm.runInContext(slice('      const AGENT_CHARTER','      // Illustrative reference values')+';globalThis.gov={AGENT_CHARTER,FORBIDDEN_ACTIONS,DATA_FLOWS,DATA_KEPT_LOCAL};globalThis.relays=CORS_RELAYS;',ctx);return ctx;};
test('S3 every relay host in CORS_RELAYS is disclosed in DATA_FLOWS and the known limitations',()=>{const ctx=charter();
  const hosts=ctx.relays.filter(r=>r.name!=='direct').map(r=>new URL(r.fetch('https://example.com/x')).hostname);assert.equal(hosts.length,3);
  const flows=JSON.stringify(ctx.gov.DATA_FLOWS),lim=ctx.gov.AGENT_CHARTER.knownLimitations.join(' ');
  for(const h of hosts){assert(flows.includes(h),'DATA_FLOWS missing '+h);assert(lim.includes(h),'limitations missing '+h);}});
test('S3 every external library/font host in the page is disclosed',()=>{const ctx=charter();const flows=JSON.stringify(ctx.gov.DATA_FLOWS);
  const hosts=new Set([...html.matchAll(/(?:src|href)="https:\/\/([^/"]+)/g),...html.matchAll(/"https:\/\/([^/"]+)\/[^"]*@\d/g)].map(m=>m[1]));
  assert(hosts.size>=4,[...hosts].join());for(const h of hosts)assert(flows.includes(h)||(/fonts\.(googleapis|gstatic)\.com/.test(h)&&flows.includes('Google Fonts')),'undisclosed host '+h);});
test('S3 no rule forbids what the code does by default; auto-load and LLM payload are disclosed',()=>{const ctx=charter();const forb=ctx.gov.FORBIDDEN_ACTIONS.join(' | ');
  assert(!/symbols/i.test(forb),'forbidden list still bans sending symbols: '+forb);assert(!/user-configured proxy/.test(forb));
  assert(html.includes("handleYahooFetch('SPY'"),'auto-load moved?');const flows=JSON.stringify(ctx.gov.DATA_FLOWS);
  assert(/Automatically for SPY when the page opens/.test(flows));assert(/every leg/.test(flows)&&/Generate/.test(flows));
  assert(!html.includes('user-initiated and unaffected'),'kill-switch text still claims fetches are user-initiated');
  for(const k of ['legs','model','symbol'])assert(new RegExp('\\$\\{[^}]*'+(k==='legs'?'legDescriptions':k==='model'?'JSON.stringify\\(legs\\[0\\]\\?\\.model':'symbol')).test(slice('      const generatePythonCode','      /*')),'LLM prompt no longer contains '+k);});

// ---- S4 (external-call counter counts real requests) ----
const res=(status,body)=>({ok:status>=200&&status<300,status,text:async()=>body});
const countingContext=(fetchImpl)=>{const ctx=baseContext();ctx.fetch=fetchImpl;ctx.AbortSignal={timeout:()=>undefined};
  const log=[];vm.runInContext('globalThis.__listen=fn=>externalCallListeners.add(fn);',ctx);ctx.__listen((k,ok)=>log.push(k+':'+(ok?'ok':'fail')));return {ctx,log};};
test('S4 every relay attempt is counted, failed ones included',async()=>{let n=0;
  const {ctx,log}=countingContext(async()=>{n++;if(n===1)throw Error('CORS');if(n===2)return res(500,'');if(n===3)return res(200,'<html>challenge</html>');return res(200,'{"a":1}');});
  vm.runInContext('preferredRelay=0',ctx);const out=await vm.runInContext('fetchViaRelay("https://example.com/q")',ctx);
  assert.deepEqual({...out},{a:1});assert.deepEqual(log,['data:fail','data:fail','data:fail','data:ok']);});
test('S4 a cache hit sends and counts nothing; the first fetch counts each request',async()=>{
  const {ctx,log}=countingContext(async u=>res(200,u.includes('yahoo')?JSON.stringify({chart:{result:[{meta:{regularMarketPrice:600,regularMarketTime:1}}]}}):JSON.stringify({data:{options:[]}})));
  vm.runInContext(`(function(){const TRADE_CACHE=new Map();${gtdSrc};globalThis.g=getTradeData;})()`,ctx);
  await ctx.g('SPY');assert.equal(log.length,2,log.join());await ctx.g('SPY');assert.equal(log.length,2,'cache hit was counted');});
test('S4 an LLM call is counted once (also on failure); no endpoint means nothing sent or counted',async()=>{
  const llmSrc=slice('      const getProxyUrl','      // Step 3 — Fetch returns');
  const run=async(win,fetchImpl)=>{const {ctx,log}=countingContext(fetchImpl);ctx.window=win;ctx.GoogleGenAI=function(){};vm.runInContext(llmSrc+';globalThis.cg=callGemini;',ctx);
    let err=null;try{await ctx.cg('q')}catch(e){err=e.message}return {log,err};};
  let r=await run({GEMINI_PROXY_URL:'https://proxy.test/x'},async()=>res(500,''));assert.deepEqual(r.log,['llm:fail']);assert(/Proxy error 500/.test(r.err));
  r=await run({GEMINI_PROXY_URL:'https://proxy.test/x'},async()=>({ok:true,status:200,json:async()=>({text:'hi'})}));assert.deepEqual(r.log,['llm:ok']);
  r=await run({},async()=>{throw Error('must not fetch')});assert.deepEqual(r.log,[]);assert(/No LLM endpoint/.test(r.err));});
test('S4 the App no longer hand-increments the counter',()=>{assert(!html.includes('setCallCount'));assert(html.includes('externalCallListeners.add(onCall)'));});

// ---- S7 (expiry time and same-day DTE) ----
const atNow=(nowMs)=>{const RealDate=Date;class FakeDate extends RealDate{constructor(...a){super(...(a.length?a:[nowMs]))}static now(){return nowMs}}
  const ctx=vm.createContext({console,Math,Date:FakeDate,Number,Map,Set,String,JSON,Promise,Error,Array,Object,Intl});vm.runInContext(enums+core+data+helpers+';globalThis.normalizeCboeOptions=normalizeCboeOptions;',ctx);return ctx;};
test('S7 contract expiry is 4:00 PM New York in winter and summer; bad dates rejected',()=>{const ctx=baseContext();const p=vm.runInContext('parseContractSymbol',ctx);
  assert.equal(p('SPY261218C00600000').expMs,Date.UTC(2026,11,18,21));assert.equal(p('SPY260717P00600000').expMs,Date.UTC(2026,6,17,20));
  assert.equal(p('SPY261318C00600000'),null);assert.equal(p('SPY261232C00600000'),null);});
test('S7 dteFromExpiry: whole days from 1 day out, fractions below, 0 after expiry',()=>{const f=vm.runInContext('dteFromExpiry',baseContext());const n=Date.UTC(2026,0,1);
  assert.equal(f(n+30.4*DAY,n),30);assert.equal(f(n+1*DAY,n),1);assert.equal(f(n+0.25*DAY,n),0.25);assert.equal(f(n+60000,n),0.01);assert.equal(f(n-1,n),0);assert.equal(f(n,n),0);});
test('S7 same-day contract stays listed until 4 PM ET in winter, with fractional DTE and a back-solvable IV',()=>{
  const opt={option:'SPY261218C00600000',bid:1,ask:1.2},gone={option:'SPY261217C00600000',bid:1,ask:1.2};
  let ctx=atNow(Date.UTC(2026,11,18,15));let n=ctx.normalizeCboeOptions({data:{options:[opt,gone]}});   // 10:00 AM EST
  assert.equal(n.expirations.length,1);assert.equal(n.expirations[0].dte,0.25);
  const iv=vm.runInContext('impliedVolFromPrice',ctx)(600,600,0.25/365,.05,1.1,true);assert(iv>0,'IV '+iv);
  ctx=atNow(Date.UTC(2026,11,18,20,30));n=ctx.normalizeCboeOptions({data:{options:[opt]}});              // 3:30 PM EST — old code had dropped it at 3:00
  assert.equal(n.expirations.length,1);assert.equal(n.expirations[0].dte,0.02);
  ctx=atNow(Date.UTC(2026,11,18,21,1));assert.equal(ctx.normalizeCboeOptions({data:{options:[opt]}}).expirations.length,0);});
test('S7 leg editor and saved-strategy aging keep fractional DTE',()=>{assert.equal(runUpdate(callLeg,'expiry','0.25').expiry,0.25);assert.equal(runUpdate(callLeg,'expiry','-3').expiry,0);
  const {ageSavedLegs}=helpersApi();const now=Date.now();assert.equal(ageSavedLegs([{...leg,expiry:1,expiryAt:now+6*3600000}],now-DAY,now).legs[0].expiry,0.25);});
test('S7 chain expiry labels use the New York date',()=>assert(html.includes("year: '2-digit', timeZone: 'America/New_York' })")));

// ---- S6 (typing in the ticker box does not silently drop an AI price suggestion) ----
// verificationStaleReason uses formatCurrency, which the real app defines globally before it.
const staleFn=()=>{const ctx=baseContext();ctx.Intl=Intl;vm.runInContext(slice('      const formatCurrency','      /* ===='),ctx);return vm.runInContext('verificationStaleReason',ctx);};
test('S6 staleness depends on the active underlying, not on typing',()=>{const f=staleFn();const basis={symbol:'SPY',price:600,fetchedAt:5};
  assert.equal(f(null,{symbol:'SPY',price:600,fetchedAt:5}),null);assert.equal(f({basis},{symbol:'SPY',price:600,fetchedAt:5}),null);
  assert(/SPY to QQQ/.test(f({basis},{symbol:'QQQ',price:600,fetchedAt:5})));assert(/refreshed or replaced/.test(f({basis},{symbol:'SPY',price:600,fetchedAt:9})));
  assert(/\$600\.00 to \$601\.00/.test(f({basis},{symbol:'SPY',price:601,fetchedAt:5})));assert.equal(f({result:{}},{symbol:'X',price:1,fetchedAt:null}),null);});
const llmFlowSrc=slice('        const handleFetchData = async','        const rejectVerification');
const llmFlow=(state)=>{const ctx=baseContext();const out={alerts:[],set:{},pending:state.pendingVerification??null};let resolveLlm;
  Object.assign(ctx,{externalCallsEnabled:true,isExternalConfigured:()=>true,fetchStockPriceDetailed:()=>new Promise(r=>resolveLlm=r),
    validateFetchResult:()=>({issues:[],warnings:[],isValid:true}),iv:20,requestVersion:{current:0},invalidateQuote:()=>{ctx.requestVersion.current++},
    alert:m=>out.alerts.push(m),setIsLoading:()=>{},setPendingVerification:v=>{out.pending=v},setMarket:()=>{},setLastUpdated:()=>{},
    setCurrentPrice:v=>{out.set.price=v},setUnderlyingSource:v=>{out.set.source=v},setIv:v=>{out.set.iv=v},...state});
  vm.runInContext('(function(){'+llmFlowSrc+'globalThis.fetchAi=handleFetchData;globalThis.accept=acceptVerifiedPrice;})()',ctx);
  return {ctx,out,resolve:v=>resolveLlm(v)};};
test('S6 typing while the AI request is in flight no longer discards the result',async()=>{
  const base={symbol:'SPY',currentPrice:600,marketRef:{current:{fetchedAt:5}},market:{fetchedAt:5},pendingVerification:null};
  const f=llmFlow(base);const p=f.ctx.fetchAi();f.ctx.invalidateQuote();f.ctx.invalidateQuote();   // two keystrokes
  f.resolve({ok:true,price:601,iv:21,priceCandidates:[601],ivCandidates:[21]});await p;
  assert(f.out.pending&&f.out.pending.result.price===601,'suggestion was dropped');assert.deepEqual({...f.out.pending.basis},{symbol:'SPY',price:600,fetchedAt:5});
  const g=llmFlow({...base,pendingVerification:f.out.pending});g.ctx.accept(601,21);                   // re-render with pending; accept
  assert.equal(g.out.set.price,601);assert.equal(g.out.set.iv,21);assert(/Human-verified/.test(g.out.set.source));assert.equal(g.out.alerts.length,0);});
test('S6 a suggestion made stale by a real underlying change is refused with a message',()=>{
  const pending={result:{price:601},validation:{issues:[],warnings:[]},symbol:'SPY',basis:{symbol:'SPY',price:600,fetchedAt:5}};
  for(const cur of [{symbol:'QQQ',currentPrice:600,market:{fetchedAt:5}},{symbol:'SPY',currentPrice:600,market:{fetchedAt:9}},{symbol:'SPY',currentPrice:610,market:null}]){
    const g=llmFlow({...cur,marketRef:{current:null},pendingVerification:pending});g.ctx.accept(601,21);
    assert.equal(g.out.set.price,undefined,'stale price applied');assert.equal(g.out.alerts.length,1);assert(/^Not applied: /.test(g.out.alerts[0]),g.out.alerts[0]);assert.equal(g.out.pending,null);}});
test('S6 the dialog shows the stale reason and disables Accept',()=>{assert(html.includes('staleReason={verificationStale}'));
  assert(html.includes("disabled={!checked || validation.issues.length > 0 || Boolean(staleReason)}"));assert(html.includes('This suggestion no longer applies.'));
  assert(!/pendingVerification\?\.ticket/.test(html),'old ticket check still present');});

// ---- S8 (chain enrichment keeps price, contract and label consistent) ----
const enrichSrc=slice('        const enrichLegsFromChain =','        const chainLookup');
test('S8 a listed contract without a quote is model-priced at the snapped strike and expiry, with no chain timestamp',async()=>{const ctx=baseContext();
  const y=ymd();const chain=ctx.normalizeCboeOptions({timestamp:'2026-11-20 16:15:00',data:{options:[
    {option:`SPY${y}C00600000`,iv:.25},{option:`SPY${y}C00610000`,bid:3,ask:3.2,iv:.2},{option:`SPY${y}P00590000`}]}});
  const mdl={rate:.05,dividend:.01};let out=null;
  Object.assign(ctx,{symbol:'SPY',model:mdl,marketRef:{current:{symbol:'SPY',price:600,chain}},setLegs:l=>out=l});
  vm.runInContext('(function(){'+enrichSrc+'globalThis.enrich=enrichLegsFromChain;})()',ctx);
  const base={action:'Buy',contracts:1,premiumSource:'Theoretical model',quoteTimestamp:null};
  await ctx.enrich([{...base,id:'a',type:'Call',strike:601,expiry:29,iv:18,price:99},{...base,id:'b',type:'Call',strike:611,expiry:29,iv:18,price:99},{...base,id:'c',type:'Put',strike:588,expiry:29,iv:22,price:99}],'SPY');
  const dte=chain.expirations[0].dte;const calc=vm.runInContext('calculateOptionPrice',ctx);const [a,b,c]=out;
  assert.equal(a.strike,600);assert.equal(a.expiry,dte);assert.equal(a.iv,25);assert.equal(a.price,+calc(600,600,dte/365,.05,.25,'Call',.01).toFixed(2));
  assert.equal(a.quoteTimestamp,null);assert(/^Theoretical model/.test(a.premiumSource),a.premiumSource);assert.notEqual(a.price,99);
  assert.equal(b.strike,610);assert.equal(b.price,3.1);assert.equal(b.premiumSource,'CBOE bid/ask midpoint');assert.equal(b.quoteTimestamp,Date.UTC(2026,10,20,21,15));assert.equal(b.iv,20);
  assert.equal(c.strike,590);assert.equal(c.iv,22,'no feed IV: keeps the leg IV');assert.equal(c.price,+calc(600,590,dte/365,.05,.22,'Put',.01).toFixed(2));assert.equal(c.quoteTimestamp,null);});

// ---- S9 (IV back-solve uses the shared rate and dividend yield) ----
const ivApi=()=>vm.runInContext('({iv:impliedVolFromPrice,price:calculateOptionPrice,civ:chainContractIv,legPL:calculateLegProfit})',baseContext());
test('S9 back-solve recovers the true IV under a non-default rate and dividend (calls and puts, ITM and OTM)',()=>{const a=ivApi();
  for(const [K,type] of [[560,'Call'],[640,'Call'],[560,'Put'],[640,'Put']]){const p=a.price(600,K,45/365,.03,.27,type,.025);
    const solved=a.iv(600,K,45/365,.03,p,type==='Call',.025);assert(Math.abs(solved-27)<1e-6,`${type} ${K}: ${solved}`);}});
test('S9 with dividends the old fixed-5%/no-dividend solve was biased; the new one is not',()=>{const a=ivApi();
  const p=a.price(600,600,60/365,.02,.22,'Call',.04);const now=a.iv(600,600,60/365,.02,p,true,.04),old=a.iv(600,600,60/365,.05,p,true,0);
  assert(Math.abs(now-22)<1e-6,'new '+now);assert(Math.abs(old-22)>1,'old approach would have been unbiased?! '+old);});
test('S9 an unchanged position re-prices to its entry at T+0 (chain IV from the shared model)',()=>{const a=ivApi();const mdl={rate:.01,dividend:.03,commission:0,stockCommission:0,slippage:0};
  const c={strike:540,mid:72.4,last:0,theo:0,iv:null};const dte=40;
  const ivNew=a.civ(c,600,dte,18,true,mdl),ivOld=a.civ(c,600,dte,18,true);
  const pl=iv=>Math.abs(a.legPL({type:'Call',action:'Buy',strike:540,expiry:dte,iv,price:72.4,contracts:1,model:mdl},600,0,0));
  assert(pl(ivNew)<5,`new T+0 P/L ${pl(ivNew)}`);assert(pl(ivNew)<pl(ivOld),`new ${pl(ivNew)} vs old ${pl(ivOld)}`);
  assert.equal(Math.round(ivNew*10)/10,ivNew,'IV rounded to 0.1');});
test('S9 prices outside what any volatility can produce give null, not 0.5%; chainContractIv then falls back to iv30',()=>{const a=ivApi();
  const T=30/365,intrinsicPut=700*Math.exp(-.05*T)-600;
  assert.equal(a.iv(600,700,T,.05,intrinsicPut*0.97,false,0),null,'below intrinsic');assert.equal(a.iv(600,500,T,.05,650,true,0),null,'above spot');
  assert.equal(a.iv(600,600,T,.05,0,true,0),null);assert.equal(a.civ({strike:700,mid:intrinsicPut*0.97,iv:null},600,30,18.5,false,{rate:.05,dividend:0}),18.5);});
test('S9 every chain IV call site passes the shared model',()=>{const n=(html.match(/chainContractIv\([^)]*,\s*model\)/g)||[]).length;assert.equal(n,3,'call sites with model: '+n);
  assert(html.includes('impliedVolFromPrice(spot, c.strike, viewChain.dte / 365, model.rate, chainContractPrice(c), !isPut, model.dividend)'),'chain panel ≈ IV not using model');});

// ---- S10 (chain shading per side) ----
test('S10 moneyness: calls ITM below spot, puts ITM above, neither at spot',()=>{const m=vm.runInContext('moneyness',baseContext());
  assert.equal(m(590,600,false),'itm');assert.equal(m(610,600,false),'otm');assert.equal(m(590,600,true),'otm');assert.equal(m(610,600,true),'itm');
  assert.equal(m(600,600,false),'atm');assert.equal(m(600,600,true),'atm');});
test('S10 the row-level shading and its "In the money" title are gone; cells carry their own state',()=>{
  assert(!html.includes("strike <= spot ? 'bg-yellow-400/5'"));assert(!html.includes("'In the money (shaded)'"));assert(html.includes('data-moneyness={m}'));
  assert(html.includes('Shaded cells are in the money: calls below spot, puts above it.'));});

// ---- S12 (number inputs commit on blur/Enter, not per keystroke) ----
// The real NumberField JSX is compiled with the bundled Babel and driven by a minimal hooks
// renderer: state and refs persist between renders, as in React.
const numberFieldHarness=(value,onCommit)=>{const babel=require('./babel.min.cjs');
  const src=babel.transform(slice('      const isNumericDraft','      const StrategyBuilder'),{presets:['react']}).code;
  const hooks=[];let i=0;const ctx=vm.createContext({React:{createElement:(type,props)=>({type,props})},
    useState:init=>{const k=i++;if(!(k in hooks))hooks[k]=init;return [hooks[k],v=>{hooks[k]=typeof v==='function'?v(hooks[k]):v;}]},
    useRef:init=>{const k=i++;if(!(k in hooks))hooks[k]={current:init};return hooks[k];}});
  vm.runInContext(src+';globalThis.NF=NumberField;globalThis.isNum=isNumericDraft;',ctx);
  const st={value};const render=()=>{i=0;return ctx.NF({value:st.value,onCommit,className:'x','aria-label':'f'}).props;};
  const ev={focus:()=>render().onFocus(),type:t=>render().onChange({target:{value:t}}),enter:()=>render().onKeyDown({key:'Enter',preventDefault(){}}),
    esc:()=>render().onKeyDown({key:'Escape',preventDefault(){}}),blur:()=>render().onBlur()};return {ctx,st,render,ev};};
test('S12 typing a new strike commits once, on Enter, not per keystroke',()=>{const commits=[];const h=numberFieldHarness(600,v=>{commits.push(v);});
  h.ev.focus();h.ev.type('');assert.equal(h.render().value,'');h.ev.type('6');h.ev.type('65');h.ev.type('650');assert.deepEqual(commits,[]);
  assert.equal(h.render().value,'650');h.ev.enter();assert.deepEqual(commits,['650']);});
test('S12 clearing a field and leaving it keeps the old value (no snap to spot / 1 / 0)',()=>{const commits=[];const h=numberFieldHarness(600,v=>{commits.push(v);});
  h.ev.focus();h.ev.type('');h.ev.blur();assert.deepEqual(commits,[]);assert.equal(h.render().value,'600');assert.equal(h.render()['aria-invalid'],undefined);});
test('S12 Escape reverts; an unchanged value does not commit',()=>{const commits=[];const h=numberFieldHarness(30,v=>{commits.push(v);});
  h.ev.focus();h.ev.type('45');h.ev.esc();assert.equal(h.render().value,'30');h.ev.blur();h.ev.focus();h.ev.blur();assert.deepEqual(commits,[]);});
test('S12 non-numbers and values the owner rejects are flagged, not applied',()=>{const commits=[];const h=numberFieldHarness(5,v=>{commits.push(v);return Number(v)<=100?undefined:false;});
  h.ev.focus();h.ev.type('abc');h.ev.blur();assert.deepEqual(commits,[]);assert.equal(h.render()['aria-invalid'],true);assert.equal(h.render().value,'5');
  h.ev.focus();h.ev.type('150');assert.equal(h.render()['aria-invalid'],undefined,'editing clears the flag');h.ev.enter();assert.deepEqual(commits,['150']);assert.equal(h.render()['aria-invalid'],true);
  assert(/previous value was kept/.test(h.render().title));});
test('S12 numeric draft rules',()=>{const {ctx}=numberFieldHarness(0,()=>{});for(const ok of ['1','-0.5','.5','5.','1e3','+2',' 7 '])assert(ctx.isNum(ok),ok);
  for(const bad of ['','-','.','1,000','abc','1e','Infinity','0x10','1.2.3'])assert(!ctx.isNum(bad),bad);});
test('S12 all leg, pricing and comparison number inputs use NumberField',()=>{assert.equal((html.match(/<input[^>]*type="number"/g)||[]).length,0);
  for(const l of ['quantity','days to expiry','strike','IV percent','premium'])assert(html.includes('aria-label={`Leg ${legIndex + 1} '+l+'`}'),l);
  assert(html.includes('<NumberField aria-label={label} invalidHint'));for(const c of ['Comparison days','Comparison common IV','Comparison IV shift'])assert(html.includes(`<NumberField aria-label="${c}"`),c);});

// ---- S13 (smaller items) ----
const extract=()=>vm.runInContext(slice('      const extractPriceCandidates','      // Step 3 — Fetch returns')+';extractPriceCandidates',baseContext());
test('S13 LLM price extraction: thousands separators, whole dollars, and IVs not taken as prices',()=>{const f=extract();
  assert.deepEqual([...f('Shares trade at $1,234.56 today.')],[1234.56]);assert.deepEqual([...f('Last price: $580, IV 18.5%')],[580]);
  assert.deepEqual([...f('SPY is at 691.25 with IV 19.50%.')],[691.25]);assert.deepEqual([...f('IV 19.50 % and price $ 690.10')],[690.1]);
  assert.deepEqual([...f('between $580.10 and $581.20, last $580.10')],[580.1,581.2]);assert.deepEqual([...f('no numbers here, 12%')],[]);});
test('S13 Duplicate no longer needs crypto.randomUUID (absent on plain-http LAN pages)',()=>assert(!html.includes('crypto.randomUUID')));
test('S13 header names the real source and labels the time as retrieval time',()=>{assert(!html.includes("'manual/quote'"));assert(html.includes('` · retrieved ${lastUpdated.toLocaleTimeString()}`'));
  assert(html.includes("{market.source || 'Quote'}{market.chain ? ' + CBOE chain (delayed)' : ''}"));});
test('S13 relay label comes from the relays that served this result, and says when it is cached',async()=>{
  const {ctx}=countingContext(async u=>u.startsWith('https://query1')?(()=>{throw Error('CORS')})():res(200,u.includes('yahoo')?JSON.stringify({chart:{result:[{meta:{regularMarketPrice:600,regularMarketTime:1}}]}}):JSON.stringify({data:{current_price:600,options:[{option:`SPY${ymd()}C00600000`,bid:1,ask:1.2}]}})));
  vm.runInContext('preferredRelay=0',ctx);vm.runInContext(`(function(){const TRADE_CACHE=new Map();${gtdSrc};globalThis.g=getTradeData;})()`,ctx);
  // Yahoo's direct request fails (mocked CORS) and falls through to r.jina.ai; CBOE's direct request succeeds.
  const d1=await ctx.g('SPY');assert.deepEqual({...d1.relays},{quote:'r.jina.ai',chain:'direct'});assert(!d1.fromCache);
  const d2=await ctx.g('SPY');assert.equal(d2.fromCache,true);
  const exprSrc=/setDataRelay\((data\.relays \?[^;]*)\);/.exec(html)[1];const label=data=>vm.runInContext(`(function(data){return ${exprSrc};})`,vm.createContext({}))(data);
  assert.equal(label(d1),`quote ${d1.relays.quote} · chain ${d1.relays.chain}`);assert.equal(label(d2),`quote ${d1.relays.quote} · chain ${d1.relays.chain} (cached)`);
  assert.equal(label({relays:{quote:'r.jina.ai'}}),'quote r.jina.ai');assert.equal(label({}),null);});
test('S13 color-regression.cjs now fails when the current app fails',()=>{const t=fs.readFileSync('work/color-regression.cjs','utf8');
  assert(t.includes("x.file==='outputs/optionstrat_color_lab.html'&&!x.pass))process.exitCode=1"));assert(!t.includes("x.file.includes('fixed')"));});

// ---- D1–D3 (import/export polish) ----
const exportApi=()=>{const ctx=baseContext();vm.runInContext(slice('      const LEG_COLORS','      const buildColorChartData')+';globalThis.ex={safeFileName,localDateStamp,csvText,scenarioCSV,buildScenarioMatrix};',ctx);return ctx.ex;};
test('D1 export filenames contain only safe characters',()=>{const {safeFileName:f}=exportApi();
  assert.equal(f('IC test 1/2 "Nov"'),'IC_test_1_2_Nov');assert.equal(f('BRK/B'),'BRK_B');assert.equal(f('^SPX'),'SPX');assert.equal(f('a:b*c?d<e>f|g\\h'),'a_b_c_d_e_f_g_h');
  assert.equal(f('..\\..\\evil'),'evil');assert.equal(f(''),'strategy');assert.equal(f('///'),'strategy');assert.equal(f(null,'symbol'),'symbol');assert.equal(f('x'.repeat(200)).length,80);
  for(const s of ['IC test 1/2 "Nov"','Café à 5%','../../x','CON:'])assert(/^[A-Za-z0-9._-]+$/.test(f(s)),s);
  assert(html.includes("a.setAttribute('download', fileName || `${safeFileName(strategy.name)}_${safeFileName(strategy.symbol, 'symbol')}.json`);"));
  assert(html.includes('exportToJSON(strategies, `color-lab-saved_${localDateStamp()}.json`)'),'backup name is fixed text plus a date');});
test('D2 CSV without meta is unchanged; with meta it appends a traceable assumptions block',()=>{const {scenarioCSV,buildScenarioMatrix}=exportApi();
  const legs=[{...leg,model:{rate:.0425,dividend:.013,commission:.65,stockCommission:.005,slippage:.02}}];const m=buildScenarioMatrix(legs,600);
  const plain=scenarioCSV(m).split('\r\n');assert.equal(plain.length,8);
  const t=scenarioCSV(m,{symbol:'SPY',spot:600,source:'Yahoo regular market quote',quoteTimestamp:Date.UTC(2026,10,20,21,0,4),model:legs[0].model,legCount:1,exportedAt:Date.UTC(2026,10,22,15)}).split('\r\n');
  assert.deepEqual(t.slice(0,8),plain,'table part changed');assert.equal(t[8],'');assert.equal(t[9],'Assumption,Value');
  const kv=Object.fromEntries(t.slice(10).map(l=>{const i=l.indexOf(',');return [l.slice(0,i),l.slice(i+1)];}));
  assert.equal(kv.Symbol,'SPY');assert.equal(kv['Underlying price'],'600.00');assert.equal(kv['Underlying source'],'Yahoo regular market quote');assert.equal(kv['Quote time (UTC)'],'2026-11-20T21:00:04.000Z');
  assert.equal(kv['Interest rate %'],'4.25');assert.equal(kv['Dividend yield %'],'1.3');assert.equal(kv['Option commission $/contract/side'],'0.65');assert.equal(kv['Legs'],'1');assert.equal(kv['Exported at (UTC)'],'2026-11-22T15:00:00.000Z');
  assert(/stock dividend cashflows excluded/.test(kv.Costs));});
test('D2 CSV text cells are quoted and formula-safe',()=>{const {csvText:c}=exportApi();assert.equal(c('plain'),'plain');assert.equal(c('a,b'),'"a,b"');assert.equal(c('say "hi"'),'"say ""hi"""');
  assert.equal(c('=HYPERLINK("x")'),`"'=HYPERLINK(""x"")"`);assert.equal(c('+1'),"'+1");assert.equal(c('@cmd'),"'@cmd");assert.equal(c(null),'');});
test('D2 CSV filename carries symbol and local date; ScenarioLab gets the meta it needs',()=>{const {localDateStamp}=exportApi();
  assert.equal(localDateStamp(new Date(2026,0,5)),'2026-01-05');assert(html.includes("a.download=`scenario_${safeFileName(meta.symbol, 'underlying')}_${localDateStamp()}.csv`"));
  assert(html.includes('<ScenarioLab legs={legs} stockPrice={currentPrice} meta={{ symbol, source: market?.source || underlyingSource, quoteTimestamp: market?.quoteTimestamp ?? null, model }} />'));});
test('D3 non-object files get a clear message; real strategies still validate',()=>{const {validateStrategyImport:v}=helpersApi();
  for(const bad of [null,[],[1,2],42,'SPY',true])assert.throws(()=>v(bad),/Not a strategy file/,JSON.stringify(bad));
  assert.throws(()=>v({symbol:42,legs:[leg]}),/Invalid symbol/);assert.throws(()=>v({symbol:'spy',legs:[leg]}),/Invalid symbol/);assert.equal(v(saved()).symbol,'SPY');});

// ---- F7 error boundary behaviour (the real class, compiled with the bundled Babel) ----
test('F7 AppErrorBoundary passes children through, then shows the fallback with the message and a Reload button',()=>{
  const babel=require('./babel.min.cjs');const src=babel.transform(slice('      // Top-level error boundary','      const rootElement'),{presets:['react']}).code;
  const logged=[];let reloaded=0;const text=n=>n==null||n===false?'':typeof n!=='object'?String(n):[].concat(n.props?.children??[]).map(text).join('');
  const find=(n,pred)=>!n||typeof n!=='object'?null:pred(n)?n:[].concat(n.props?.children??[]).map(c=>find(c,pred)).find(Boolean)||null;
  const ctx=vm.createContext({console:{error:(...a)=>logged.push(a)},window:{location:{reload:()=>reloaded++}},
    React:{Component:class{constructor(p){this.props=p}},createElement:(type,props,...children)=>({type,props:{...props,children:children.length<2?children[0]:children}})}});
  vm.runInContext(src+';globalThis.B=AppErrorBoundary;',ctx);
  const child={type:'app'};const b=new ctx.B({children:child});assert.equal(b.render(),child,'healthy render passes children through');
  const err=new Error('boom '+'x'.repeat(400));b.state=ctx.B.getDerivedStateFromError(err);b.componentDidCatch(err,{componentStack:'at X'});
  const out=b.render();const t=text(out);assert.equal(out.props.role,'alert');assert(/hit an error while rendering/.test(t));assert(t.includes('boom'));
  assert(!t.includes('x'.repeat(301)),'message is capped at 300 characters');assert(/No orders can be placed/.test(t));assert(/switch persistence on again in the Charter panel/.test(t),"persistence hint missing");
  assert.equal(logged.length,1);assert.equal(logged[0][0],'Render failure');
  const btn=find(out,n=>n.type==='button');assert(btn&&text(btn)==='Reload');btn.props.onClick();assert.equal(reloaded,1);
  b.state=ctx.B.getDerivedStateFromError('plain string thrown');assert(text(b.render()).includes('plain string thrown'));});

// ---- AR1 chart axis and breakeven labels (autoresearch) ----
const chartApi=()=>{const ctx=baseContext();vm.runInContext(slice('      const LEG_COLORS','      const buildScenarioMatrix')+';globalThis.ch={niceTicks,axisCurrency,breakevenLabelRows};',ctx);return ctx.ch;};
test('AR1 y-axis ticks are round, evenly stepped, include $0 and cover the data',()=>{const {niceTicks:n}=chartApi();
  for(const [lo,hi] of [[-2431,1018],[-500,0],[0,350],[-0.4,0.3],[-125000,48000],[0,0],[-3,-1]]){const t=[...n(lo,hi)];
    assert(t.includes(0),`0 missing for ${lo},${hi}: ${t}`);assert(t[0]<=Math.min(lo,0)+1e-9&&t[t.length-1]>=Math.max(hi,0)-1e-9,`range ${t}`);
    const step=t[1]-t[0];assert(t.every((v,i)=>!i||Math.abs(v-t[i-1]-step)<step*1e-6),`uneven ${t}`);
    const m=step/10**Math.floor(Math.log10(step));assert([1,2,2.5,5,10].some(k=>Math.abs(m-k)<1e-6),`odd step ${step}`);assert(t.length>=2&&t.length<=12,`count ${t.length}`);}
  assert.deepEqual([...n(-2431,1018)],[-2500,-2000,-1500,-1000,-500,0,500,1000,1500]);});
test('AR1 axis money labels are compact',()=>{const {axisCurrency:f}=chartApi();
  assert.equal(f(0),'$0');assert.equal(f(1500),'$1,500');assert.equal(f(-2500),'-$2,500');assert.equal(f(25000),'$25k');assert.equal(f(-125000),'-$125k');assert.equal(f(2500000),'$2.5M');assert.equal(f(0.5),'$0.5');});
test('AR1 close breakeven labels alternate rows; far ones stay on the top row',()=>{const {breakevenLabelRows:r}=chartApi();
  assert.deepEqual([...r([645,734],345,1035,300)],[0,1]);assert.deepEqual([...r([645,734],345,1035,1200)],[0,0]);assert.deepEqual([...r([100,101,102],0,200,600)],[0,1,0]);assert.deepEqual([...r([],0,1)],[]);
  assert(html.includes('ticks={yTicks}')&&html.includes("position:'insideTop', offset: 6 + beRows[i]*14"),'chart must use the helpers');});

test('AR2 chart time/IV step and reset buttons are named, type=button and use the 28px tap class',()=>{
  const chart=slice('                  <div className="flex items-center gap-2 text-xs text-tasty-accent font-bold','            <div className={`w-full relative group');
  const buttons=chart.match(/<button[\s\S]*?<\/button>/g)||[];assert.equal(buttons.length,6,'six step/reset buttons');
  for(const b of buttons){assert(/type="button"/.test(b),b);assert(/aria-label="[^"]+"/.test(b),b);assert(/className="chart-step /.test(b),b);}
  assert(/\.chart-step \{[^}]*min-width: 28px; min-height: 28px;/.test(html));});

test('AR3 strategy template select has a real label; banner Charter and Duplicate leg get 28px targets',()=>{
  assert(html.includes('<label htmlFor="strategy-template"')&&html.includes('<select id="strategy-template"'));
  assert(/className="tap-28 [^"]*">Duplicate leg<\/button>/.test(html));assert(/className="tap-28 text-\[10px\][^"]*"\s*>\s*<BookOpen size=\{12\} \/> Charter/.test(html));
  assert(/\.tap-28 \{ min-height: 28px;/.test(html));});

test('AR4 (L5) comparison IV starts at the current IV and can use each leg\'s own IV',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const comparisonRows','      const TradeComparison')+';globalThis.ic=initialComparisonIv;globalThis.cr=comparisonRows;',ctx);const f=ctx.ic;
  assert.equal(f(31.27),31.3);assert.equal(f(20),20);for(const bad of [undefined,null,NaN,0,-5,900,Infinity])assert.equal(f(bad),20,String(bad));
  assert(html.includes('ownIv?null:absoluteIv')&&html.includes("Use each leg's own IV")&&html.includes('currentIv={iv}'));
  const api={comparisonRows:ctx.cr};const leg=(iv)=>({id:'a',type:'Call',action:'Buy',strike:100,expiry:30,iv,price:3,contracts:1});
  const own=api.comparisonRows([leg(20)],[leg(40)],100,0,0,{rate:.05,dividend:0},null),common=api.comparisonRows([leg(20)],[leg(40)],100,0,0,{rate:.05,dividend:0},30);
  assert(Math.abs(common[1].a-common[1].b)<1e-9,'common IV makes identical legs equal');assert(own[1].b>own[1].a+1,'own IV keeps the higher-IV leg worth more');});

test('AR5 comparison says when spot moved since A was captured',()=>{
  const ctx=baseContext();ctx.Intl=Intl;vm.runInContext(slice('      const formatCurrency','      /* ====')+slice('      // A is captured at one spot','      const TradeComparison')+';globalThis.sd=spotDriftNote;',ctx);const f=ctx.sd;
  assert.equal(f(450,450),null);assert.equal(f(450,452),null);assert.equal(f(undefined,739),null,'old snapshots without spot stay silent');assert.equal(f(450,0),null);
  const n=f(450,739.21);assert(/\$450\.00/.test(n)&&/\$739\.21/.test(n)&&/\+64\.3%/.test(n),n);assert(/-10\.0%/.test(f(500,450)));
  assert(html.includes('setCompareSnapshot({symbol,spot:currentPrice,legs:'));});

test('AR6 no native prompt/confirm remains; manual price parser accepts $ and thousands commas only',()=>{
  assert(!/window\.prompt\(|window\.confirm\(/.test(html),'native dialog still used');
  const ctx=baseContext();vm.runInContext(slice('      // Manual underlying price','      // Local calendar date')+';globalThis.pm=parseManualPrice;',ctx);const p=ctx.pm;
  assert.equal(p('480'),480);assert.equal(p(' $480.25 '),480.25);assert.equal(p('1,234.5'),1234.5);assert.equal(p('.5'),0.5);assert.equal(p('100000'),100000);
  for(const bad of ['', ' ', '0', '-5', '100000.01', 'abc', '1e3', '12,34', '$', null, undefined, '4 80', 'Infinity'])assert.equal(p(bad),null,JSON.stringify(bad));});
test('AR6 save with a blank name is refused by the dialog; a padded name is trimmed',()=>{
  assert.equal(trySave([leg],{name:'   '}).saved,null);assert.equal(trySave([leg],{name:'  Condor A  '}).saved[0].name,'Condor A');});
test('AR6 AppDialog: validates, closes then calls onOk, Escape and Cancel close without onOk',()=>{
  const babel=require('./babel.min.cjs');const src=babel.transform(slice('      // Modal keyboard behaviour','      const PriceVerificationModal'),{presets:['react']}).code;
  let state=[],si=0;const hooks={useState:v=>{const i=si++;if(!(i in state))state[i]=typeof v==='function'?v():v;return [state[i],n=>{state[i]=n}]},useRef:()=>({current:null}),useEffect:()=>{}};
  const ctx=vm.createContext({...hooks,React:{createElement:(type,props,...children)=>({type,props:{...props,children:children.length<2?children[0]:children}})}});
  vm.runInContext(src+';globalThis.D=AppDialog;',ctx);
  const find=(n,pred)=>!n||typeof n!=='object'?null:pred(n)?n:[].concat(n.props?.children??[]).map(c=>find(c,pred)).find(Boolean)||null;
  const run=(spec)=>{state=[];const log=[];const render=()=>{si=0;return ctx.D({spec:{...spec,onOk:v=>log.push(['ok',v])},onClose:()=>log.push(['close'])});};return {render,log};};
  const d=run({title:'Set SPY price',input:true,initial:'450',validate:v=>v==='bad'?'nope':null});let out=d.render();
  const form=find(out,n=>n.type==='form');assert.equal(form.props.role,'dialog');assert.equal(form.props['aria-modal'],'true');
  find(out,n=>n.type==='input').props.onChange({target:{value:'bad'}});out=d.render();find(out,n=>n.type==='form').props.onSubmit({preventDefault(){}});out=d.render();
  assert.deepEqual(d.log,[]);assert(find(out,n=>n.props?.role==='alert'),'error shown');
  find(out,n=>n.type==='input').props.onChange({target:{value:'480'}});out=d.render();find(out,n=>n.type==='form').props.onSubmit({preventDefault(){}});
  assert.deepEqual(d.log.map(x=>[...x]),[['close'],['ok','480']]);
  const c=run({title:'Delete?',danger:true});out=c.render();find(out,n=>n.type==='button'&&n.props.children==='Cancel').props.onClick();
  out.props.onKeyDown({key:'Escape',stopPropagation(){}});assert.deepEqual(c.log.map(x=>[...x]),[['close'],['close']]);});

test('AR7 user-facing dollar amounts use formatCurrency (thousands separators), not "$" + toFixed(2)',()=>{
  const left=(html.match(/\$\$\{[^}]*toFixed\(2\)\}|\$\{[^}]*\.toFixed\(2\)\}(?=<|\s\(|\.|`\})/g)||[]).filter(s=>!s.includes('1e6'));
  assert.deepEqual(left,[],'still formatted by hand: '+left.join(' | '));
  const ctx=vm.createContext({Intl});vm.runInContext(slice('      const formatCurrency','      /* ====')+';globalThis.f=formatCurrency;',ctx);
  assert.equal(ctx.f(1234.5),'$1,234.50');assert.equal(ctx.f(-1586),'-$1,586.00');});

test('AR8 alert() inside App opens the in-page dialog; OK-only notices have no Cancel',()=>{
  const app=slice('      const App = () => {','      // Top-level error boundary').split('\n').filter(l=>!/^\s*\/\//.test(l)).join('\n');
  const decl=app.indexOf('const alert = message => setDialog(');assert(decl>0,'App-scoped alert missing');
  assert(app.indexOf('alert(')>=decl,'an alert() call appears before the App-scoped alert is declared');
  assert(!/window\.alert\(/.test(html));assert(/\{!spec\.infoOnly && <button type="button"/.test(html));
  assert(html.includes('whitespace-pre-line">{spec.message}'),'multi-line notices keep their line breaks');});

test('AR9 useModal: focuses inside, Tab wraps both ways, Escape closes, focus returns to the opener',()=>{
  const src=slice('      // Modal keyboard behaviour','      // In-page replacement');let cleanup=null,handler=null,closed=0;
  const doc={activeElement:null,contains:()=>true};const node=n=>({n,focus(){doc.activeElement=this},getClientRects:()=>[1]});
  const opener=node('opener'),a=node('a'),b=node('b'),c=node('c');doc.activeElement=opener;
  const el={contains:x=>[a,b,c].includes(x),querySelector:()=>a,querySelectorAll:()=>[a,b,c],addEventListener:(t,f)=>{handler=f},removeEventListener:()=>{handler=null},focus(){}};
  const ctx=vm.createContext({document:doc,useRef:v=>({current:v}),useEffect:f=>{cleanup=f()}});vm.runInContext(src+';globalThis.u=useModal;',ctx);
  ctx.u({current:el},()=>closed++,true);assert.equal(doc.activeElement,a,'focus moved inside');
  const key=(k,shift=false)=>{let prevented=false;handler({key:k,shiftKey:shift,preventDefault(){prevented=true},stopPropagation(){}});return prevented;};
  c.focus();assert(key('Tab'));assert.equal(doc.activeElement,a,'Tab from last wraps to first');
  a.focus();assert(key('Tab',true));assert.equal(doc.activeElement,c,'Shift+Tab from first wraps to last');
  b.focus();assert(!key('Tab'),'middle Tab is left to the browser');key('Escape');assert.equal(closed,1);
  cleanup();assert.equal(doc.activeElement,opener,'focus restored');assert.equal(handler,null);
  cleanup=null;ctx.u({current:el},()=>closed++,false);assert.equal(cleanup,undefined,'inactive modal does nothing');
  for(const id of ['governance-title','verify-title'])assert(html.includes(`role="dialog" aria-modal="true" aria-labelledby="${id}"`),id);
  assert(html.includes('aria-label="Close governance panel"')&&html.includes('useModal(modalRef, onReject, !!pending)')&&html.includes('z-[130] bg-black/70'));});

test('AR10 chart time/IV pills use compact spacing below the sm breakpoint (fit a 375px phone)',()=>{
  assert.equal((html.match(/flex items-center gap-2 sm:gap-4 max-w-full bg-gray-900 px-3 py-1\.5 rounded-full/g)||[]).length,2);
  assert.equal((html.match(/className="w-16 sm:w-20 md:w-32 h-1/g)||[]).length,2);assert.equal((html.match(/min-w-\[64px\] sm:min-w-\[80px\]/g)||[]).length,2);});

test('AR11 payoff chart range follows the strategy (strikes, 2-sigma move), clamped to 10%-50%',()=>{
  const ctx=baseContext();vm.runInContext(slice('      // AR11: chart range','      const buildColorChartData')+';globalThis.cr=chartRangePercent;',ctx);const r=ctx.cr;
  const L=(strike,extra={})=>({type:'Call',action:'Buy',strike,expiry:45,iv:20,price:1,contracts:1,...extra});
  assert.equal(r([L(405,{type:'Put'}),L(420.86,{type:'Put'}),L(479,{}),L(495,{})],450),0.2,'iron condor at 450');
  assert.equal(r([L(450,{expiry:1,iv:5})],450),0.1,'floor');assert.equal(r([L(900)],450),0.5,'cap');assert.equal(r([L(450,{iv:80,expiry:365})],450),0.5);
  assert.equal(r([{type:'Stock',strike:0,expiry:0,iv:0,price:450,contracts:1}],450),0.25,'stock only');assert.equal(r([],450),0.25);assert.equal(r([L(450)],0),0.25);
  assert(html.includes('generatePayoffData(legs,spot,days,ivShift,zoomRange(zoom,legs,spot))'));assert(html.includes("zoom === 'auto' ? chartRangePercent(legs, spot)"));});

test('AR12 payoff header wraps as a row instead of squeezing the title and toggle into columns',()=>{
  assert(html.includes('<div className="flex flex-wrap justify-between items-center gap-2">\n                <h3 className="text-gray-400 text-sm font-mono uppercase tracking-wider flex items-center gap-2 whitespace-nowrap">'));
  assert(html.includes('<label className="text-xs text-cyan-200 flex items-center gap-2 whitespace-nowrap"><input type="checkbox" checked={showLegs}'));});

test('AR15 payoff lines are not animated, so they never lag behind the unanimated P/L fills',()=>{
  const chart=slice('                <ComposedChart data={plotData}','                </ComposedChart>');
  const series=chart.match(/<(Line|Area) [^\n]*\/>/g)||[];assert(series.length>=4,'series found');
  for(const s of series)assert(/isAnimationActive=\{false\}/.test(s),'animated series: '+s.slice(0,80));});

test('AR16 chart tooltip shows the price as currency (no raw float such as $591.0880000000001)',()=>{
  assert(html.includes('labelFormatter={(label) => `Price: ${formatCurrency(Number(label))}`}'));assert(!html.includes('`Price: $${label}`'));});

test('AR17 gray-500 text is lifted to gray-400 for WCAG AA contrast on the dark panels',()=>{
  assert(html.includes('body .text-gray-500 { color: #9ca3af; }'));
  const lum=h=>{const [r,g,b]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
  const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05);};
  for(const bg of ['#0f172a','#111827','#1e293b'])assert(ratio('#9ca3af',bg)>=4.5,`#9ca3af on ${bg}: ${ratio('#9ca3af',bg).toFixed(2)}`);
  // AR18: the theme loss red also clears 4.5:1 for small text on the panels.
  assert(html.includes("danger: '#ff5c5c'"));for(const bg of ['#0f172a','#111827','#1e293b'])assert(ratio('#ff5c5c',bg)>=4.5,`#ff5c5c on ${bg}`);});

test('AR19 price/source/error changes are announced once; the scenario table is not a live region',()=>{
  assert(html.includes('<section className="lab-panel" aria-label="Scenario analysis">'),'scenario section must not be aria-live');
  assert(!/aria-live="polite">\s*<p className="lab-kicker">Explore/.test(html));
  const i=html.indexOf('<p className="sr-only" role="status">{marketError');assert(i>0);assert(html.slice(i,i+400).includes('Price unchanged at ${formatCurrency(currentPrice)}'));});

test('AR21 Ctrl/Cmd+Z undoes a leg edit outside fields and dialogs',()=>{
  const src=slice('        // AR21: Ctrl+Z','        const [strategyType, setStrategyType]');let handler=null,undone=0;
  const ctx=vm.createContext({undo:()=>undone++,useRef:v=>({current:v}),useEffect:f=>f(),String,window:{addEventListener:(t,f)=>{handler=f},removeEventListener(){}}});
  vm.runInContext(src,ctx);const press=(o,inField=false)=>{let prevented=false;handler({key:'z',ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,...o,target:{closest:()=>inField?{}:null},preventDefault(){prevented=true}});return prevented;};
  assert(press({ctrlKey:true}));assert(press({metaKey:true,key:'Z'}));assert.equal(undone,2);
  assert(!press({ctrlKey:true},true),'inside a field the browser undo applies');assert(!press({ctrlKey:true,shiftKey:true}));assert(!press({key:'z'}));assert(!press({ctrlKey:true,key:'y'}));assert.equal(undone,2);
  assert(html.includes('aria-keyshortcuts="Control+Z Meta+Z"'));});

test('AR22 Greek unit labels are true: theta = $/day, vega = $/IV point, delta = $/$1 for the position',()=>{
  const ctx=baseContext();const api=vm.runInContext('({getStrategyGreeks,calculateLegProfit})',ctx);
  const leg={id:'a',type:'Call',action:'Buy',strike:105,expiry:30,iv:25,price:2,contracts:2,model:{rate:.05,dividend:0}};
  const g=api.getStrategyGreeks([leg],100);const pl=(S,days=0,ivs=0)=>api.calculateLegProfit(leg,S,days,ivs);
  const theta=pl(100,1)-pl(100,0),vega=pl(100,0,1)-pl(100,0,0),delta=(pl(100.01)-pl(99.99))/.02;
  assert(Math.abs(g.theta-theta)<Math.abs(theta)*.03+.05,`theta ${g.theta} vs ${theta}`);assert(Math.abs(g.vega-vega)<Math.abs(vega)*.03+.05,`vega ${g.vega} vs ${vega}`);assert(Math.abs(g.delta-delta)<.5,`delta ${g.delta} vs ${delta}`);
  for(const u of ['unit="share-equivalent ($ per $1 move)"','unit="delta change per $1 move"','unit="$ per day"','unit="$ per 1 IV point"'])assert(html.includes(u),u);});

test('AR23 Strategy Legs heading stays on one line; its toolbar wraps instead',()=>{
  assert(html.includes('<div className="flex flex-wrap justify-between items-center mb-6 gap-4">\n              <h2 className="text-xl font-bold text-tasty-text flex items-center gap-2 whitespace-nowrap">'));});

test('AR24 x-axis ticks use the same compact money format as the y-axis ($6,000, not $6000)',()=>{
  assert(html.includes("type=\"number\" tickFormatter={axisCurrency} />"));assert(!html.includes('tickFormatter={(v) => `$${v}`}'));
  assert.equal(chartApi().axisCurrency(6000),'$6,000');assert.equal(chartApi().axisCurrency(540),'$540');
  const f=chartApi().axisCurrency;assert.deepEqual([-25000,-5000,0,5000,10000].map(v=>f(v,25000)),['-$25k','-$5k','$0','$5k','$10k'],'one unit per axis');
  assert.equal(f(2500000,2500000),'$2.5M');assert.equal(f(500000,2500000),'$0.5M');
  assert(html.includes('axisCurrency(v, Math.max(...yTicks.map(Math.abs)))'),'payoff y-axis keeps one unit per axis in dollar mode');});

// ---- autoresearch dec4: new functionality ----
const featureCtx=()=>{const ctx=baseContext();Object.assign(ctx,{TextEncoder,TextDecoder,btoa,atob});return ctx;};
test('AR25 share link round-trips a strategy through the URL fragment and rejects tampering',()=>{
  const ctx=featureCtx();const rec={name:'Iron Condor on SPY',symbol:'SPY',timestamp:Date.now()-1000,underlyingPrice:738.86,underlyingIv:20,
    model:{rate:.05,dividend:.01,commission:.65,stockCommission:0,slippage:.01},
    legs:[{type:'Put',action:'Buy',strike:664.97,expiry:45,expiryAt:Date.now()+45*864e5,iv:20,price:1.17,contracts:1},{type:'Call',action:'Sell',strike:775.8,expiry:45,expiryAt:null,iv:22.5,price:8.84,contracts:2}]};
  ctx.rec=rec;const hash=vm.runInContext('encodeShareHash(rec)',ctx);assert(/^#s=[A-Za-z0-9_-]+$/.test(hash),'url-safe '+hash.slice(0,20));
  ctx.h=hash;const back=vm.runInContext('decodeShareHash(h)',ctx);assert.equal(back.name,rec.name);assert.equal(back.symbol,'SPY');assert.equal(back.underlyingPrice,738.86);
  assert.equal(back.model.commission,.65);assert.equal(back.legs.length,2);assert.equal(back.legs[1].contracts,2);assert.equal(back.legs[1].iv,22.5);assert.equal(back.legs[0].strike,664.97);
  assert.equal(vm.runInContext('decodeShareHash("")',ctx),null);assert.equal(vm.runInContext('decodeShareHash("#section")',ctx),null);
  assert.throws(()=>vm.runInContext('decodeShareHash("#s=@@@")',ctx),/damaged/);
  ctx.bad='#s='+Buffer.from(JSON.stringify({...rec,symbol:'<script>'})).toString('base64url');assert.throws(()=>vm.runInContext('decodeShareHash(bad)',ctx),/Invalid symbol/);
  ctx.big='#s='+'A'.repeat(20001);assert.throws(()=>vm.runInContext('decodeShareHash(big)',ctx),/too long/);
  assert(html.includes('onClick={shareStrategy}'),'share button');assert(html.includes('decodeShareHash(window.location.hash)'),'opens shared links');});

test('AR26 expected-move band: 1-sigma range to first expiry, P/L at its edges, hidden without options',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR26: one-standard-deviation','      const buildColorChartData')+';globalThis.em=expectedMoveRange;',ctx);
  const call={type:'Call',action:'Buy',strike:100,expiry:365,iv:20,price:5,contracts:1};
  const r=ctx.em([call],100);assert(Math.abs(r.move-20)<1e-9,'move '+r.move);assert.equal(r.lo,80);assert.equal(r.hi,120);
  ctx.call=call;assert(Math.abs(r.plHi-vm.runInContext("calculateLegProfit(call,120,365,0)",ctx))<1e-9);assert(Math.abs(r.plLo-(-500))<1e-6,'max loss at low edge '+r.plLo);
  const half=ctx.em([call],100,365-91.25);assert(Math.abs(half.move-10)<1e-9,'time slider shrinks the band');
  assert(Math.abs(ctx.em([call],100,0,-10).move-10)<1e-9,'IV shift applies');
  assert.equal(ctx.em([{...call,type:'Stock',expiry:0}],100),null);assert.equal(ctx.em([call],100,365),null);assert.equal(ctx.em([],100),null);
  const far={...call,expiry:400,iv:90};assert(Math.abs(ctx.em([call,far],100).sigma-.2)<1e-12,'uses nearest-expiry legs');
  assert(html.includes('<ReferenceArea x1={expMove.lo} x2={expMove.hi}'));assert(html.includes('data-testid="expected-move"'));});

test('AR27 mobile dock: max profit / loss and jumps to every section it names, hidden on large screens',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      const DOCK_SECTIONS','      const MobileDock')+';globalThis.dock={DOCK_SECTIONS,dockFigures};',ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.dock.dockFigures({maxProfit:1091,maxLoss:-2604}))),{profit:'$1,091.00',loss:'-$2,604.00'});
  assert.equal(ctx.dock.dockFigures({maxProfit:'Unlimited',maxLoss:-500}).profit,'Unlimited');
  for(const [id] of ctx.dock.DOCK_SECTIONS)assert.equal((html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,'one target '+id);
  assert(html.includes('<nav aria-label="Strategy quick view" className="lg:hidden fixed bottom-0'));assert(html.includes('<MobileDock legs={legs} spot={currentPrice} />'));
  assert(html.includes('min-h-screen pb-20 lg:pb-0'),'content is not hidden behind the dock');});

test('AR28 what-if: P/L at a target price/day/IV, per-leg split, return on max risk',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR28: P/L at one target','      const ScenarioLab')+';globalThis.wi={whatIf,legLabel};',ctx);
  const legs=[{type:'Call',action:'Buy',strike:100,expiry:30,iv:20,price:3,contracts:1},{type:'Call',action:'Sell',strike:110,expiry:30,iv:20,price:1,contracts:1}];
  const r=ctx.wi.whatIf(legs,120,30);assert(Math.abs(r.pl-800)<1e-6,'debit spread max gain '+r.pl);assert(Math.abs(r.perLeg[0]-1700)<1e-6&&Math.abs(r.perLeg[1]+900)<1e-6);
  assert(Math.abs(r.returnOnRisk-4)<1e-6,'800 on 200 risk '+r.returnOnRisk);assert.equal(r.pastExpiry,false);assert.equal(ctx.wi.whatIf(legs,120,31).pastExpiry,true);
  const early=ctx.wi.whatIf(legs,105,10,5),later=ctx.wi.whatIf(legs,105,10,0);assert(early.pl!==later.pl,'IV shift changes P/L before expiry');
  assert.equal(ctx.wi.whatIf(legs,0,5),null);assert.equal(ctx.wi.whatIf(legs,100,-1),null);assert.equal(ctx.wi.whatIf([],100,0),null);assert.equal(ctx.wi.whatIf(legs,100,NaN),null);
  assert.equal(ctx.wi.whatIf([{...legs[1]}],100,0).returnOnRisk,null,'naked short call: unlimited loss, no ratio');
  assert.equal(ctx.wi.legLabel(legs[0]),'Buy 1 Call 100 · 30d');
  assert(html.includes('{legs.length > 0 && <WhatIfPanel legs={legs} stockPrice={stockPrice} />}'));assert(html.includes('aria-label="What-if days from now" inputMode="numeric"'),'mobile numeric keypad');});

test('AR29 whole-position tools: size x2 / half keep premiums; strike shift moves every option and reprices',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR29: whole-position edits','      const StrategyBuilder')+';globalThis.pos={strikeStep,canHalve,scaleLegs,canShift,shiftStrikes};',ctx);const P=ctx.pos;
  const legs=[{id:'a',type:'Put',action:'Buy',strike:405,expiry:45,iv:20,price:.71,contracts:2,premiumSource:'CBOE'},{id:'b',type:'Call',action:'Sell',strike:472.5,expiry:45,iv:20,price:5.38,contracts:4},{id:'s',type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:450,contracts:1}];
  const d=P.scaleLegs(legs,2);assert.deepEqual(d.map(l=>l.contracts),[4,8,2]);assert.deepEqual(d.map(l=>l.price),legs.map(l=>l.price),'premiums kept');
  assert.equal(P.canHalve(legs),false,'stock lot of 1 cannot halve');assert.equal(P.canHalve(legs.slice(0,2)),true);assert.deepEqual(P.scaleLegs(legs.slice(0,2),.5).map(l=>l.contracts),[1,2]);
  assert.equal(P.strikeStep(738),5);assert.equal(P.strikeStep(150),1);assert.equal(P.strikeStep(12),.5);
  const m={rate:.05,dividend:0};const up=P.shiftStrikes(legs,5,450,m);assert.deepEqual(up.map(l=>l.strike),[410,477.5,0]);assert.strictEqual(up[2],legs[2],'stock untouched');
  ctx.m=m;assert.equal(up[0].price,parseFloat(vm.runInContext('calculateOptionPrice(450,410,45/365,.05,.2,"Put",0)',ctx).toFixed(2)));assert.equal(up[0].premiumSource,'Theoretical model');
  assert(up[0].price>legs[0].price,'higher put strike costs more');
  assert.equal(P.canShift([{type:'Put',strike:3}],-5),false);assert.equal(P.canShift([legs[2]],5),false);
  assert(html.includes('aria-label="Adjust whole position"'));});

test('AR30 time-decay curve: P/L at spot from today to first expiry, endpoints match the model',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR30: modeled P/L if','      const TimeDecayChart')+';globalThis.td=timeDecayCurve;',ctx);
  const condor=[['Put','Buy',405,.71],['Put','Sell',427.5,3.57],['Call','Sell',472.5,5.38],['Call','Buy',495,.68]].map(([type,action,strike,price])=>({type,action,strike,price,expiry:45,iv:20,contracts:1}));
  const c=ctx.td(condor,450);assert.equal(c.horizon,45);assert.equal(c.points.length,46);assert.equal(c.points[0].day,0);assert.equal(c.points[45].day,45);
  ctx.legs=condor;const exp=vm.runInContext('legs.reduce((s,l)=>s+calculateLegProfit(l,450,45,0),0)',ctx);assert(Math.abs(c.atExpiry-exp)<1e-9);
  assert(Math.abs(c.atExpiry-756)<1e-6,'condor keeps full credit at center '+c.atExpiry);assert(c.firstDay>0,'short premium earns theta');
  for(let i=1;i<c.points.length;i++)assert(c.points[i].pl>=c.points[i-1].pl-1e-9,'monotone decay toward max profit');
  const longCall=ctx.td([{type:'Call',action:'Buy',strike:450,price:10,expiry:120,iv:20,contracts:1}],450);assert.equal(longCall.points.length,61,'capped at 60 steps');assert(longCall.firstDay<0,'long option loses to theta');
  assert.equal(ctx.td([{type:'Stock',action:'Buy',strike:0,price:450,expiry:0,iv:0,contracts:1}],450),null);
  assert(html.includes('<TimeDecayChart legs={legs} stockPrice={currentPrice} />'));});

test('AR31 installable + offline: manifest, icons, and a service worker that never touches quote or relay traffic',async()=>{
  const man=JSON.parse(fs.readFileSync('outputs/manifest.webmanifest','utf8'));assert.equal(man.display,'standalone');assert.equal(man.start_url,'./optionstrat_color_lab.html');
  for(const i of man.icons){assert(fs.existsSync('outputs/'+i.src),i.src);if(i.type==='image/png'){const b=fs.readFileSync('outputs/'+i.src);const [w,h]=i.sizes.split('x').map(Number);assert.equal(b.readUInt32BE(16),w);assert.equal(b.readUInt32BE(20),h);}}
  for(const tag of ['<link rel="manifest" href="manifest.webmanifest" />','<link rel="apple-touch-icon" href="icon-192.png" />',"navigator.serviceWorker.register('sw.js')"])assert(html.includes(tag),tag);
  const listeners={};const responded=[];const sw=vm.createContext({URL,Promise,self:{location:{origin:'https://u.github.io'},addEventListener:(n,f)=>{listeners[n]=f;},skipWaiting(){},clients:{claim(){}}},
    caches:{open:async()=>({put(){}}),match:async()=>null,keys:async()=>[]},fetch:async()=>({ok:true,clone(){return this;}})});
  vm.runInContext(fs.readFileSync('outputs/sw.js','utf8'),sw);
  const hit=(url,method='GET')=>{let r=false;listeners.fetch({request:{url,method},respondWith:()=>{r=true;}});return r;};
  assert(hit('https://u.github.io/Options-Strategies/outputs/optionstrat_color_lab.html'),'own page cached');assert(hit('https://esm.sh/recharts@3.5.1'),'libraries cached');
  for(const u of ['https://r.jina.ai/https://query1.finance.yahoo.com/v8/finance/chart/SPY','https://api.allorigins.win/raw?url=x','https://api.codetabs.com/v1/proxy?quest=x','https://cdn.cboe.com/api/global/delayed_quotes/options/SPY.json','https://query1.finance.yahoo.com/v8/finance/chart/SPY'])assert(!hit(u),'never cached: '+u);
  assert(!hit('https://u.github.io/x','POST'),'non-GET ignored');
  assert(html.includes('never quotes, tickers or strategies'),'charter discloses offline storage');});

test('AR32 chart PNG export: wrapped SVG has background, escaped caption and offset chart',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR32: chart image export','      const exportChartPng')+';globalThis.ex={xmlEscape,prepareChartSvg};',ctx);
  const out=ctx.ex.prepareChartSvg('<svg class="recharts-surface" width="600" height="400"><path d="M0 0"/></svg>',600,400,'SPY <payoff> & "T+0"');
  assert(out.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="448"'));assert(out.includes('<rect width="100%" height="100%" fill="#0b1220"/>'));
  assert(out.includes('SPY &lt;payoff&gt; &amp; &quot;T+0&quot;'),'caption escaped');assert(out.includes('<svg x="0" y="36" width="600" height="400" class="recharts-surface">'),'chart offset below caption, size attributes not duplicated');
  const tag=out.slice(out.indexOf('<svg x='),out.indexOf('>',out.indexOf('<svg x=')));for(const at of ['width','height'])assert.equal((tag.match(new RegExp(' '+at+'=','g'))||[]).length,1,'one '+at);
  assert.equal((out.match(/<svg/g)||[]).length,2);assert(out.endsWith('</svg></svg>'));
  assert(html.includes('aria-label="Save chart as PNG"'));assert(html.includes("matchMedia('(pointer: coarse)')"),'share sheet only on touch devices');});

test('AR33 keyboard shortcuts: / ? L C S map to actions; ignored while typing, in dialogs or with modifiers',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR33: single-key shortcuts','      const MobileDock')+';globalThis.sc={SHORTCUTS,shortcutFor};',ctx);const f=ctx.sc.shortcutFor;
  const body={closest:()=>null},field={closest:sel=>sel.includes('input')?{}:null};
  const ev=(key,o={})=>JSON.parse(JSON.stringify(f({key,target:body,...o})));
  assert.deepEqual(ev('/'),{type:'focus',target:'ticker'});assert.deepEqual(ev('?',{shiftKey:true}),{type:'help'});
  assert.deepEqual(ev('c'),{type:'jump',target:'chart-section'});assert.deepEqual(ev('L'),{type:'jump',target:'legs-section'});assert.deepEqual(ev('s'),{type:'jump',target:'scenario-section'});
  assert.equal(f({key:'c',target:field}),null,'typing a c into a field');assert.equal(f({key:'s',ctrlKey:true,target:body}),null,'Ctrl+S left to the browser');
  assert.equal(f({key:'S',shiftKey:true,target:body}),null);assert.equal(f({key:'x',target:body}),null);
  for(const [,id] of [[0,'legs-section'],[0,'chart-section'],[0,'scenario-section']])assert(html.includes(`id="${id}"`),id);
  assert.equal(ctx.sc.SHORTCUTS.length,11);assert(html.includes('const a=shortcutFor(e);if(!a)return;'));});

test('AR34 provenance and pricing panels collapse on small screens with a one-line gist; warnings stay visible',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR34: on phones','      const MobileDock')+';globalThis.pn={startPanelsOpen,pricingGist};',ctx);
  assert.equal(ctx.pn.pricingGist({rate:.05,dividend:.0125,commission:.65,slippage:0}),'5% rate · 1.25% yield · $0.65/contract · $0.00 slippage');
  assert.equal(ctx.pn.startPanelsOpen(),true,'no window: open (server render / tests)');
  ctx.window={matchMedia:q=>({matches:q==='(min-width: 1024px)'&&ctx.wide})};ctx.wide=false;assert.equal(ctx.pn.startPanelsOpen(),false,'phone starts collapsed');ctx.wide=true;assert.equal(ctx.pn.startPanelsOpen(),true,'laptop starts open');
  assert.equal((html.match(/<details open=\{panelsOpen\}/g)||[]).length,2);
  const prov=html.slice(html.indexOf('aria-label="Data provenance"'),html.indexOf('aria-label="Shared pricing and costs"'));
  assert(prov.indexOf('</details>')<prov.indexOf('{loadNotice &&'),'load notice is outside the collapsible part');assert(prov.indexOf('</details>')<prov.indexOf('{draftSymbol!==symbol'),'ticker warning stays visible');});

test('AR35 50% profit target day: interpolated on the time-decay curve; none for unlimited or unreached',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR30: modeled P/L if','      const TimeDecayChart')+';globalThis.pt={timeDecayCurve,profitTargetDay};',ctx);
  const curve={points:[{day:0,pl:0},{day:10,pl:100},{day:20,pl:300}]};
  assert.equal(ctx.pt.profitTargetDay(curve,400).day,15,'200 is halfway between day 10 and 20');assert.equal(ctx.pt.profitTargetDay(curve,400).goal,200);
  assert.equal(ctx.pt.profitTargetDay(curve,1000),null,'never reached');assert.equal(ctx.pt.profitTargetDay(curve,'Unlimited'),null);assert.equal(ctx.pt.profitTargetDay(null,400),null);
  assert.equal(ctx.pt.profitTargetDay({points:[{day:0,pl:300}]},400).day,0);
  const condor=[['Put','Buy',405,.71],['Put','Sell',427.5,3.57],['Call','Sell',472.5,5.38],['Call','Buy',495,.68]].map(([type,action,strike,price])=>({type,action,strike,price,expiry:45,iv:20,contracts:1}));
  const c=ctx.pt.timeDecayCurve(condor,450);const r=ctx.pt.profitTargetDay(c,756);assert(r.day>15&&r.day<40,'condor reaches 50% mid-life: '+r.day);
  ctx.legs=condor;ctx.d=r.day;const at=vm.runInContext('legs.reduce((s,l)=>s+calculateLegProfit(l,450,d,0),0)',ctx);assert(Math.abs(at-378)<8,'P/L at that day is about 378: '+at);
  assert(html.includes('data-testid="profit-target"'));});

test('AR36 Greeks by leg: rows sum to the position totals; stock delta is 100 per lot; short legs flip sign',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR36: each leg','      const StrategyGreeks')+';globalThis.lg=legGreeks;',ctx);
  const legs=[{type:'Put',action:'Buy',strike:405,expiry:45,iv:20,price:.71,contracts:1},{type:'Call',action:'Sell',strike:472.5,expiry:45,iv:22,price:5.38,contracts:2},{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:450,contracts:1}];
  ctx.legs=legs;const rows=ctx.lg(legs,450),tot=vm.runInContext('getStrategyGreeks(legs,450)',ctx);
  for(const k of ['delta','gamma','theta','vega'])assert(Math.abs(rows.reduce((s,r)=>s+r[k],0)-tot[k])<1e-9,k);
  assert(Math.abs(rows[2].delta-100)<1e-9,'stock lot delta 100: '+rows[2].delta);assert(rows[1].delta<0&&rows[1].theta>0,'short call: negative delta, positive theta');
  assert(html.includes('aria-label="Greeks by leg"'));assert(html.includes('{legs.length > 1 && <details'));});

test('AR37 what-if presets: expected-move edges and spot at expiry, IV crush tomorrow',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR26: one-standard-deviation','      const buildColorChartData')+slice('      // AR28: P/L at one target','      const ScenarioLab')+';globalThis.wp=whatIfPresets;',ctx);
  const call={type:'Call',action:'Buy',strike:100,expiry:365,iv:20,price:5,contracts:1};
  const p=JSON.parse(JSON.stringify(ctx.wp([call],100)));
  assert.deepEqual(p,[{label:'−1σ at expiry',price:80,days:365,iv:0},{label:'Spot at expiry',price:100,days:365,iv:0},{label:'+1σ at expiry',price:120,days:365,iv:0},{label:'IV −10 tomorrow',price:100,days:1,iv:-10}]);
  assert.equal(ctx.wp([{...call,expiry:.5}],100).some(x=>x.label==='IV −10 tomorrow'),false,'no crush preset when expiry is within a day');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.wp([{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:100,contracts:1}],100))),[]);
  assert(html.includes('aria-label="What-if presets"'));});

test('AR38 recent tickers: newest first, de-duplicated, capped, valid symbols only, memory only',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR38: tickers that loaded','      // AR33: single-key shortcuts')+';globalThis.pr=pushRecent;',ctx);const P=(l,s)=>JSON.parse(JSON.stringify(ctx.pr(l,s)));
  assert.deepEqual(P([],'SPY'),['SPY']);assert.deepEqual(P(['SPY','QQQ'],'QQQ'),['QQQ','SPY']);
  assert.deepEqual(P(['A','B','C','D','E','F'],'G'),['G','A','B','C','D','E']);assert.deepEqual(P(['SPY'],'<x>'),['SPY']);assert.deepEqual(P(['SPY'],''),['SPY']);assert.deepEqual(P(['SPY'],'^SPX'),['^SPX','SPY']);
  const app=html.slice(html.indexOf('      const App = () => {'));assert(!/localStorage[^;\n]*recent/i.test(app),'not persisted');
  assert(html.includes('<nav aria-label="Recent tickers"'));assert(html.includes('onClick={() => handleYahooFetch(t)}'));});

test('AR39 chart drag: mouse moves time and IV; touch swipe moves time only and keeps vertical scrolling',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR39: chart drag','      // AR32: chart image export')+';globalThis.dg=dragToScenario;',ctx);const D=(...a)=>JSON.parse(JSON.stringify(ctx.dg(...a)));
  const st={startDays:5,startIv:0};
  assert.deepEqual(D(st,150,100,{maxExpiry:45}),{days:15,iv:10},'mouse: 15px/day, 10px/IV point');
  assert.deepEqual(D(st,80,300,{maxExpiry:45,touch:true}),{days:15,iv:0},'touch: 8px/day, IV unchanged');
  assert.deepEqual(D(st,-1000,-1000,{maxExpiry:45}),{days:0,iv:-50});assert.deepEqual(D(st,5000,5000,{maxExpiry:45}),{days:45,iv:50});
  assert.deepEqual(D(st,250,150,{maxExpiry:45,fullScreen:true}),{days:15,iv:10});
  assert(html.includes("onTouchStart={handleTouchStart} onTouchMove={handleTouchMove}"));assert(html.includes("style={{ touchAction: 'pan-y' }}"),'vertical page scroll preserved');});

test('AR40 breakeven distance from spot as a signed percentage',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR40: how far each breakeven','      const StrategySummary')+';globalThis.bd=breakevenDistance;',ctx);
  assert.equal(ctx.bd(420.86,450),'−6.5%');assert.equal(ctx.bd(479.14,450),'+6.5%');assert.equal(ctx.bd(450,450),'+0.0%');
  assert.equal(ctx.bd(100,0),null);assert.equal(ctx.bd(NaN,450),null);
  assert(html.includes('<StrategySummary legs={legs} spot={currentPrice} />'));assert(html.includes('data-testid="breakeven-distance"'));});

test('AR41 comparison overlay: A and B curves match the table model; range centred on spot',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const comparisonRows','      // AR41: A and B')+slice('      // AR41: A and B','      // L5: the common IV')+';globalThis.cc={comparisonCurve,comparisonRows,COMPARE_COLORS};',ctx);
  const A=[{type:'Call',action:'Buy',strike:100,expiry:30,iv:20,price:3,contracts:1}],B=[{type:'Put',action:'Sell',strike:100,expiry:30,iv:25,price:2.5,contracts:1}];
  const m={rate:.05,dividend:0,commission:0,stockCommission:0,slippage:0};
  const pts=ctx.cc.comparisonCurve(A,B,100,10,2,m,null,.1,20);assert.equal(pts.length,21);assert(Math.abs(pts[0].price-90)<1e-9&&Math.abs(pts[20].price-110)<1e-9&&Math.abs(pts[10].price-100)<1e-9);
  const rows=ctx.cc.comparisonRows(A,B,100,10,2,m,null);for(const [i,r] of [[0,rows[0]],[10,rows[1]],[20,rows[2]]]){assert(Math.abs(pts[i].a-r.a)<1e-9&&Math.abs(pts[i].b-r.b)<1e-9,'matches table at '+r.price);assert(Math.abs(pts[i].diff-(r.b-r.a))<1e-9);}
  const common=ctx.cc.comparisonCurve(A,B,100,10,0,m,30,.1,4);const own=ctx.cc.comparisonCurve(A,B,100,10,0,m,null,.1,4);assert(common[2].b!==own[2].b,'common IV option applies');
  assert.equal(ctx.cc.comparisonCurve(A,B,0,0,0,m).length,0);assert.deepEqual(JSON.parse(JSON.stringify(ctx.cc.COMPARE_COLORS)),{a:'#a855f7',b:'#10b981'});
  assert(html.includes('strokeDasharray="6 4"'),'A dashed: identity not by color alone');assert(html.includes('<ComparisonChart points={comparisonCurve('));});

test('AR42 print / PDF: print styles hide controls and dock, keep panels whole; heading carries source and disclaimer',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR42: the line printed','      // AR38: tickers that loaded')+';globalThis.ph=printHeading;',ctx);
  const h=ctx.ph('SPY',739.18,'Yahoo regular market quote',new Date(Date.UTC(2026,11,4)));assert(h.startsWith('SPY at $739.18 (Yahoo regular market quote) · printed '));assert(h.includes('not investment advice'));
  const css=html.slice(html.indexOf('@media print {'),html.indexOf('.print-only { display: none; }'));
  for(const sel of ['nav[aria-label="Strategy quick view"]','nav[aria-label="Recent tickers"]','break-inside: avoid','print-color-adjust: exact',' button,'])assert(css.includes(sel),sel);
  const ds=[{open:false},{open:false}];
  const restore=vm.runInContext('openDetailsForPrint',ctx)({querySelectorAll:()=>ds});assert(ds.every(d=>d.open),'opened for print');restore();assert(ds.every(d=>!d.open),'closed again after');
  assert(html.includes("window.addEventListener('beforeprint', before)"));
  assert(html.includes('onClick={() => window.print()}'));assert(html.includes('className="print-only'));});

test('AR43 compact legs: one line per leg, tap to edit one at a time, starts compact on small screens',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR43: compact legs','      const StrategyBuilder')+';globalThis.cl=compactLegText;',ctx);
  assert.equal(ctx.cl({action:'Sell',contracts:2,type:'Call',strike:472.5,expiry:45,price:5.38}),'SELL 2 Call 472.5 · 45d @ 5.38');
  assert.equal(ctx.cl({action:'Buy',contracts:1,type:'Stock',strike:0,expiry:0,price:450}),'BUY 1 Stock @ 450');
  assert(html.includes('const [compact, setCompact] = useState(() => !startPanelsOpen());'));assert(html.includes('if (compact && editing !== leg.id) return ('));
  assert(html.includes('aria-pressed={compact}'));assert(html.includes('{compact && <button type="button" onClick={() => setEditing(null)}'));});

test('AR44 roll expiries: every option leg moves by whole days, repriced; stock untouched; limits enforced',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR44: roll every option','      // AR43: compact legs')+';globalThis.re={canShiftExpiry,shiftExpiries};',ctx);
  const at=Date.UTC(2027,0,15);const legs=[{type:'Put',action:'Sell',strike:440,expiry:30,expiryAt:at,iv:20,price:5,contracts:1,premiumSource:'CBOE'},{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:450,contracts:1}];
  const m={rate:.05,dividend:0};const r=ctx.re.shiftExpiries(legs,7,450,m);assert.equal(r[0].expiry,37);assert.equal(r[0].expiryAt,at+7*864e5);assert.strictEqual(r[1],legs[1]);
  ctx.m=m;assert.equal(r[0].price,parseFloat(vm.runInContext('calculateOptionPrice(450,440,37/365,.05,.2,"Put",0)',ctx).toFixed(2)));assert.equal(r[0].premiumSource,'Theoretical model');
  assert(r[0].price>ctx.re.shiftExpiries(legs,-7,450,m)[0].price,'longer expiry costs more');
  assert.equal(ctx.re.canShiftExpiry(legs,-7),true);assert.equal(ctx.re.canShiftExpiry([{...legs[0],expiry:5}],-7),false,'cannot roll into the past');assert.equal(ctx.re.canShiftExpiry([legs[1]],7),false,'stock only');
  assert(html.includes('onClick={() => setLegs(shiftExpiries(legs, 7, stockPrice, model))}'));});

test('AR45 return on risk: max profit over max loss, hidden when unlimited or riskless',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR45: max profit as a percentage','      const StrategySummary')+';globalThis.rr=returnOnRisk;',ctx);
  const r=ctx.rr({maxProfit:664,maxLoss:-1586});assert(Math.abs(r.pct-41.866)<1e-2);assert.equal(r.atRisk,1586);
  assert.equal(ctx.rr({maxProfit:'Unlimited',maxLoss:-500}),null);assert.equal(ctx.rr({maxProfit:500,maxLoss:'Unlimited'}),null);assert.equal(ctx.rr({maxProfit:500,maxLoss:0}),null);
  assert(html.includes('data-testid="return-on-risk"'));});

test('AR46 compare a saved strategy as A: aged to today, its saved spot kept for the drift note',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR46: a saved strategy becomes','      const SavedStrategies')+';globalThis.sf=snapshotFromSaved;',ctx);
  const now=Date.UTC(2026,11,4),saved={name:'Condor',symbol:'SPY',underlyingPrice:700,timestamp:now-10*864e5,legs:[{type:'Put',action:'Sell',strike:650,expiry:40,expiryAt:now+30*864e5,iv:20,price:4,contracts:1}]};
  const snap=ctx.sf(saved,now);assert.equal(snap.symbol,'SPY');assert.equal(snap.spot,700);assert.equal(snap.name,'Condor');
  assert(Math.abs(snap.legs[0].expiry-30)<1e-6,'aged from 40 to 30 days: '+snap.legs[0].expiry);assert.notStrictEqual(snap.legs[0],saved.legs[0],'copied');assert.equal(saved.legs[0].expiry,40,'saved record untouched');
  assert(html.includes('onCompare={saved => { setCompareSnapshot(snapshotFromSaved(saved));'));assert(html.includes('<div id="compare-section"'));});

test('AR47 install button: shown only when the browser offers install; prompt used once; outcome reported',async()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR47: keep the browser','      // AR38: tickers that loaded')+';globalThis.ip=runInstallPrompt;',ctx);
  let prompted=0;const offer=o=>({prompt:async()=>{prompted++;},userChoice:Promise.resolve({outcome:o})});
  assert.equal(await ctx.ip(offer('accepted')),'installed');assert.equal(await ctx.ip(offer('dismissed')),'dismissed');assert.equal(prompted,2);
  assert.equal(await ctx.ip(null),'unavailable');assert.equal(await ctx.ip({}),'unavailable');
  assert(html.includes("window.addEventListener('beforeinstallprompt', offer)"));assert(html.includes('{installOffer && <button'));assert(html.includes('setInstallOffer(null);'),'one use');});

test('AR48 copy summary: legs, figures, Greeks, source and a not-advice line as plain text',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR48: plain-text summary','      // AR47: keep the browser')+';globalThis.st=strategySummaryText;',ctx);
  const txt=ctx.st({name:'Iron Condor',symbol:'SPY',spot:739.18,source:'Yahoo regular market quote',at:new Date(Date.UTC(2026,11,4)),
    legs:[{action:'Sell',contracts:1,type:'Call',strike:775,expiry:45,iv:20,price:8.84},{action:'Buy',contracts:1,type:'Stock',strike:0,expiry:0,iv:0,price:739.18}],
    metrics:{maxProfit:1091,maxLoss:'Unlimited',breakevens:[691.01,786.71],approximate:false},greeks:{delta:-3.07,gamma:-.0062,theta:18.78,vega:-83.78}});
  const lines=txt.split('\n');assert(lines[0].startsWith('Iron Condor on SPY at $739.18 (Yahoo regular market quote), '));
  assert.equal(lines[1],'- Sell 1 Call 775 exp 45d (IV 20%) @ $8.84');assert.equal(lines[2],'- Buy 1 x 100 shares @ $739.18');
  assert.equal(lines[3],'Max profit $1,091.00 · Max loss Unlimited · Breakevens $691.01, $786.71');assert.equal(lines[4],'Delta -3.07 · Gamma -0.0062 · Theta 18.78/day · Vega -83.78/IV pt');
  assert(lines[5].includes('not investment advice'));assert(html.includes('>Copy summary</button>'));});

test('AR49 scenario ranges: narrow / standard / wide grids; standard unchanged; CSV follows the shown grid',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR49: Scenario Lab move ranges','      const signedCurrency')+';globalThis.sr={SCENARIO_RANGES,buildScenarioMatrix};',ctx);
  const legs=[{type:'Call',action:'Buy',strike:100,expiry:30,iv:20,price:3,contracts:1}];
  const def=ctx.sr.buildScenarioMatrix(legs,100),std=ctx.sr.buildScenarioMatrix(legs,100,ctx.sr.SCENARIO_RANGES.standard);
  assert.deepEqual(def.rows.map(r=>r.move),[-.2,-.1,-.05,0,.05,.1,.2],'default grid unchanged');assert.deepEqual(JSON.parse(JSON.stringify(def)),JSON.parse(JSON.stringify(std)));
  const w=ctx.sr.buildScenarioMatrix(legs,100,ctx.sr.SCENARIO_RANGES.wide);assert(Math.abs(w.rows[6].spot-140)<1e-9);const n=ctx.sr.buildScenarioMatrix(legs,100,ctx.sr.SCENARIO_RANGES.narrow);assert(Math.abs(n.rows[0].spot-95)<1e-9);
  for(const k of ['narrow','standard','wide'])assert.equal(ctx.sr.SCENARIO_RANGES[k].length,7);
  assert(html.includes('buildScenarioMatrix(legs, stockPrice, SCENARIO_RANGES[range])'));assert(html.includes('aria-label="Spot move range"'));});

test('AR50 chart zoom presets: auto keeps the strategy-sized range; fixed presets set the price axis',()=>{
  assert(html.includes("const CHART_ZOOMS = [['auto', 'Auto'], [0.1, '±10%'], [0.25, '±25%'], [0.5, '±50%']];"));
  const ctx=featureCtx();vm.runInContext(slice('      const chartRangePercent','      // AR26: one-standard-deviation')+slice('      const zoomRange','      const buildColorChartData')+';globalThis.zr=zoomRange;globalThis.crp=chartRangePercent;',ctx);
  const legs=[{type:'Call',strike:105,expiry:30,iv:20}];
  assert.equal(ctx.zr('auto',legs,100),ctx.crp(legs,100));assert.equal(ctx.zr(0.1,legs,100),0.1);assert.equal(ctx.zr(0.5,legs,100),0.5);
  assert.equal(ctx.zr('junk',legs,100),0.25,'bad value falls back');assert.equal(ctx.zr(5,legs,100),0.9,'clamped');
  assert(html.includes('buildColorChartData(legs,stockPrice,simulatedDays,ivAdjustment,zoom)'));assert(html.includes('aria-label="Chart price range"'));});

test('AR51 thesis notes: kept through storage/import, cleaned and capped; never put in share links',()=>{
  const ctx=featureCtx();vm.runInContext('globalThis.n={validateStrategyImport,encodeShareHash,decodeShareHash};',ctx);
  const base={symbol:'SPY',timestamp:Date.UTC(2026,11,4),underlyingPrice:700,underlyingIv:20,name:'Condor',legs:[{type:'Call',action:'Sell',strike:720,expiry:30,iv:20,price:5,contracts:1}]};
  assert.equal(ctx.n.validateStrategyImport({...base,note:'  Range-bound\u0007into CPI\n'}).note,'Range-bound into CPI');
  assert.equal(ctx.n.validateStrategyImport({...base,note:'x'.repeat(400)}).note.length,280);
  assert(!('note' in ctx.n.validateStrategyImport({...base,note:'   '})));assert(!('note' in ctx.n.validateStrategyImport({...base,note:42})));
  const back=ctx.n.decodeShareHash(ctx.n.encodeShareHash({...base,note:'private thesis'}));assert(!('note' in back),'share link excludes notes');
  assert(html.includes('onNote={saved => setDialog('));assert(html.includes('data-testid="saved-note"'));});

test('AR52 size to risk budget: keeps the leg ratio, largest whole size within budget, clear refusals',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR52: size the whole position','      const canShift = ')+';globalThis.sz=sizeToRisk;',ctx);
  const metrics=legs=>({maxLoss:-legs.reduce((s,l)=>s+l.contracts*l.risk,0)});
  const legs=[{id:'a',contracts:2,risk:150,type:'Put'},{id:'b',contracts:4,risk:50,type:'Call'}]; // loss 500, ratio 1:2, unit loss 250
  const r=ctx.sz(legs,1000,metrics);assert.equal(r.units,4);assert.deepEqual(r.legs.map(l=>l.contracts),[4,8]);assert.equal(r.risk,1000);
  assert.equal(ctx.sz(legs,999,metrics).units,3);assert(ctx.sz(legs,100,metrics).error.includes('$250.00'));
  assert(ctx.sz(legs,1000,()=>({maxLoss:'Unlimited'})).error.includes('unlimited'));assert(ctx.sz([{contracts:1.5}],1000,metrics).error.includes('whole'));
  assert(ctx.sz(legs,0,metrics).error);assert(ctx.sz([],1000,metrics).error);
  // costs that are not linear: the re-check steps down until the modeled loss fits
  const lumpy=l=>({maxLoss:-(l[0].contracts*100+(l[0].contracts>2?500:0))});assert.equal(ctx.sz([{contracts:1}],700,lumpy).units,2);
  assert(html.includes('aria-label="Risk budget in dollars"'));});

test('AR53 saved strategy filter: every word must match name, symbol or note; empty keeps all',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR53: filter saved strategies','      const SavedStrategies')+';globalThis.fs=filterSaved;',ctx);
  const list=[{name:'Iron Condor on SPY',symbol:'SPY',note:'Range-bound into CPI'},{name:'Bull Call Spread',symbol:'QQQ'},{name:'Iron Condor on QQQ',symbol:'QQQ',note:'earnings'}];
  assert.equal(ctx.fs(list,'').length,3);assert.equal(ctx.fs(list,'   ').length,3);
  assert.deepEqual(ctx.fs(list,'condor qqq').map(s=>s.name),['Iron Condor on QQQ']);assert.equal(ctx.fs(list,'cpi').length,1);
  assert.equal(ctx.fs(list,'QQQ').length,2);assert.equal(ctx.fs(list,'tesla').length,0);
  assert(html.includes('aria-label="Filter saved strategies"'));assert(html.includes('{shown.map((strategy) => ('));});

test('AR54 Greeks in plain words: share-equivalent, decay, vega and a delta-gamma one-day move',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      const signedCurrency','      // D1: a filename part')+slice('      // AR54: the position Greeks','      const StrategyGreeks')+';globalThis.gw=greeksInWords;',ctx);
  const w=ctx.gw({delta:-3.07,gamma:-.0062,theta:18.78,vega:-83.78},'SPY',10);
  assert.equal(w[0],'Moves like shorting about 3 shares of SPY.');assert.equal(w[1],'Earns about $18.78 a day from time decay if nothing else changes.');
  assert.equal(w[2],'A 1-point rise in implied volatility would cost about $83.78.');
  assert.equal(w[3],'A typical one-day move of ±$10.00 changes P/L by about -$31.01 if up and +$30.39 if down.');
  const n=ctx.gw({delta:.2,gamma:0,theta:0,vega:0},'QQQ',0);assert.equal(n.length,1);assert(n[0].startsWith('Close to direction-neutral'));
  assert(ctx.gw({delta:50,gamma:0,theta:-2,vega:1},'X',0)[1].startsWith('Costs about $2.00'));
  assert(html.includes('aria-label="Greeks in plain words"'));assert(html.includes('<StrategyGreeks legs={legs} stockPrice={currentPrice} symbol={symbol} />'));});

test('AR55 flip side: buys and sells swap, prices kept, payoff mirrors around zero, flip twice restores',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR55: the other side','      const canShift = ')+';globalThis.fl=flipSides;',ctx);
  const legs=[{id:'a',type:'Put',action:'Buy',strike:95,expiry:30,iv:20,price:1,contracts:1},{id:'b',type:'Put',action:'Sell',strike:100,expiry:30,iv:20,price:3,contracts:1}];
  const f=ctx.fl(legs);assert.deepEqual(f.map(l=>l.action),['Sell','Buy']);assert.deepEqual(f.map(l=>l.price),[1,3]);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.fl(f))),legs);assert.equal(legs[0].action,'Buy','input not mutated');
  const pl=(ls,x)=>ls.reduce((s,l)=>s+(l.action==='Buy'?1:-1)*(Math.max(l.strike-x,0)-l.price)*100*l.contracts,0);
  for(const x of [80,95,97.5,100,120])assert.equal(pl(f,x),-pl(legs,x));
  assert(html.includes('onClick={() => setLegs(flipSides(legs))}'));});

test('AR56 early assignment watch: short ITM options with little time value or <=5 days are flagged',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR56: early-assignment watch','      // AR55: the other side')+';globalThis.ar=assignmentRisk;',ctx);
  const model={rate:.04,dividend:0};
  const L=(o)=>({id:o.id||'x',type:'Put',action:'Sell',strike:100,expiry:30,iv:20,price:1,contracts:1,...o});
  assert.equal(ctx.ar([L({strike:95})],100,model).length,0,'OTM short put not flagged');
  assert.equal(ctx.ar([L({strike:101,expiry:30})],100,model).length,0,'slightly ITM with time value not flagged');
  const deep=ctx.ar([L({id:'d',strike:130,expiry:30,iv:15})],100,model);assert.equal(deep.length,1);assert(deep[0].text.startsWith('Short Put 130 is $30.00 in the money'));
  const near=ctx.ar([L({id:'n',type:'Call',strike:98,expiry:3})],100,model);assert.equal(near.length,1);assert(near[0].text.includes('and 3 days to expiry'));
  assert.equal(ctx.ar([L({action:'Buy',strike:130})],100,model).length,0,'long options never flagged');
  assert(html.includes('aria-label="Early assignment watch"'));});

test('AR57 exit plan: nearest crossings of the simulated curve with 50% target and 50% stop',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR57: exit-plan prices','      // AR50: chart zoom presets.')+';globalThis.ep={levelCrossings,exitPlanText};',ctx);
  const pts=[80,90,100,110,120].map(price=>({price,currentPL:400-Math.abs(price-100)*40})); // tent: 400 at 100, -400 at 80/120
  const c=ctx.ep.levelCrossings(pts,100,200);assert.equal(c.below,95);assert.equal(c.above,105);
  const s=ctx.ep.levelCrossings(pts,100,-200);assert.equal(s.below,85);assert.equal(s.above,115);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.ep.levelCrossings(pts,100,1000))),{below:null,above:null});
  assert.equal(ctx.ep.exitPlanText(pts,100,{maxProfit:400,maxLoss:-400},3),'Exit plan on the T+3 curve: +$200.00 (50% of max profit) at $95.00 or $105.00; -$200.00 (50% of max loss) at $85.00 or $115.00.');
  assert(ctx.ep.exitPlanText(pts,100,{maxProfit:'Unlimited',maxLoss:-400},0).startsWith('Exit plan on the T+0 curve: -$200.00'));
  assert.equal(ctx.ep.exitPlanText(pts,100,{maxProfit:'Unlimited',maxLoss:'Unlimited'},0),null);
  assert(ctx.ep.exitPlanText(pts,100,{maxProfit:4000,maxLoss:-400},0).includes('not reached at any charted price on this curve'));
  assert(html.includes('data-testid="exit-plan"'));});

test('AR58 redo: undo/redo round trip, stacks capped at 30, redo dropped after any other change',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR58: undo / redo as pure steps','      // AR47: keep the browser')+';globalThis.ur={undoStep,redoStep};',ctx);
  let st={past:['a','b'],present:'c',future:[]};
  st=ctx.ur.undoStep(st);assert.deepEqual(JSON.parse(JSON.stringify(st)),{past:['a'],present:'b',future:['c']});
  st=ctx.ur.undoStep(st);assert.equal(st.present,'a');assert.deepEqual([...st.future],['c','b']);assert.equal(ctx.ur.undoStep(st),null);
  st=ctx.ur.redoStep(st);assert.equal(st.present,'b');st=ctx.ur.redoStep(st);assert.equal(st.present,'c');assert.equal(ctx.ur.redoStep(st),null);
  const big={past:Array.from({length:30},(_,i)=>i),present:99,future:[]};assert.equal(ctx.ur.redoStep({...big,future:[1]}).past.length,30);
  assert(html.includes('const canRedo=future.length>0&&rawLegs===futureBase.current;'),'stale redo dropped');
  assert(html.includes('onClick={redo} disabled={!canRedo}'));assert(html.includes("((k==='z'&&e.shiftKey)||(k==='y'&&!e.shiftKey))"));});

test('AR59 expiry date label: recorded date wins, else today + DTE; weekends flagged; stock has none',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR59: the calendar date behind','      // AR43: compact legs')+';globalThis.ed=expiryDateLabel;',ctx);
  const now=Date.UTC(2026,11,4,15),o={locale:'en-US',timeZone:'UTC'};
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.ed({type:'Call',expiry:42},now,o))),{text:'Fri, Jan 15, 2027',weekend:false,back:0});
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.ed({type:'Put',expiry:1},now,o))),{text:'Sat, Dec 5, 2026',weekend:true,back:1});
  assert.equal(ctx.ed({type:'Put',expiry:99,expiryAt:Date.UTC(2026,11,18,21)},now,o).text,'Fri, Dec 18, 2026','recorded date wins');
  assert.equal(ctx.ed({type:'Stock',expiry:0},now,o),null);
  assert(html.includes('data-testid="expiry-date"'));});

test('AR60 weekend expiry: Saturday steps back 1 day and Sunday 2 to the Friday before',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR59: the calendar date behind','      // AR43: compact legs')+';globalThis.ed=expiryDateLabel;',ctx);
  const now=Date.UTC(2026,11,4,15),o={locale:'en-US',timeZone:'UTC'};
  assert.equal(ctx.ed({type:'Put',expiry:1},now,o).back,1);assert.equal(ctx.ed({type:'Put',expiry:2},now,o).back,2);assert.equal(ctx.ed({type:'Put',expiry:7},now,o).back,0);
  const sat=ctx.ed({type:'Put',expiry:8},now,o);assert.equal(sat.text,'Sat, Dec 12, 2026');assert.equal(ctx.ed({type:'Put',expiry:8-sat.back},now,o).text,'Fri, Dec 11, 2026');
  assert(html.includes("updateLeg(leg.id, 'expiry', String(leg.expiry - e.back))"));assert(html.includes('leg.expiry - e.back >= 1'),'never below 1 day');assert(html.includes("if (field === 'expiry' && ul.expiryAt != null) ul.expiryAt = null;"));});

test('AR61 reorder legs: swap with neighbour, ends are no-ops, input untouched',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR61: move one leg','      // AR59: the calendar date behind')+';globalThis.ml=moveLeg;',ctx);
  const legs=['a','b','c'];
  assert.deepEqual([...ctx.ml(legs,0,1)],['b','a','c']);assert.deepEqual([...ctx.ml(legs,2,-1)],['a','c','b']);
  assert.equal(ctx.ml(legs,0,-1),legs,'top cannot move up');assert.equal(ctx.ml(legs,2,1),legs,'bottom cannot move down');assert.equal(ctx.ml(legs,5,1),legs);
  assert.deepEqual(legs,['a','b','c']);
  assert(html.includes('onClick={() => setLegs(moveLeg(legs, legIndex, -1))}'));assert(html.includes('aria-label={`Move leg ${legIndex + 1} down`}'));});

test('AR62 stock with the same delta: straight line through spot, slope = position delta',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR62: the stock position','      // AR50: chart zoom presets.')+';globalThis.ws=withStockLine;',ctx);
  const pts=[{price:90,currentPL:1},{price:100,currentPL:2},{price:110,currentPL:3}];
  const out=ctx.ws(pts,100,-3.07);assert.deepEqual(out.map(p=>p.stockPL),[30.7,0,-30.7]);assert.equal(out[1].currentPL,2,'other keys kept');assert(!('stockPL' in pts[0]),'input untouched');
  assert(html.includes('<ComposedChart data={plotData}'));assert(html.includes("{showStock && <Line type=\"linear\" dataKey=\"stockPL\""));});

test('AR63 reduced motion: every scripted scroll reads prefers-reduced-motion; CSS turns smooth scroll off',()=>{
  const E="(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth')";
  assert(!/behavior: ?'smooth'/.test(html),'no unconditional smooth scroll');assert.equal(html.split('behavior: '+E).length-1,4);
  const run=mm=>vm.runInContext(E,vm.createContext(mm?{matchMedia:q=>({matches:mm(q)})}:{}));
  assert.equal(run(q=>q.includes('reduce')),'auto');assert.equal(run(()=>false),'smooth');assert.equal(run(null),'smooth');
  assert(html.includes('scroll-behavior: auto !important;'));});

test('AR64 dock highlights the section being read (last top past 40% of the viewport)',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR64: the dock marks','      const dockFigures')+';globalThis.ad=activeDockSection;',ctx);
  const T=(a,b,c)=>[['legs-section',a],['chart-section',b],['scenario-section',c]];
  assert.equal(ctx.ad(T(500,1500,3000),800),null,'above the first section');assert.equal(ctx.ad(T(200,1500,3000),800),'legs-section');
  assert.equal(ctx.ad(T(-900,300,1800),800),'chart-section');assert.equal(ctx.ad(T(-3000,-1500,0),800),'scenario-section');
  assert.equal(ctx.ad(T(-900,NaN,1800),800),'legs-section','missing section skipped');
  assert(html.includes("aria-current={active === id ? 'location' : undefined}"));assert(html.includes("window.addEventListener('scroll', onScroll, { passive: true })"));});

test('AR65 breakevens over time: today, halfway and first expiry, found by sign change + bisection',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR65: breakevens of the modeled','      // AR62: the stock position')+';globalThis.bt=breakevensOverTime;',ctx);
  const legs=[{type:'Call',expiry:30}];
  // a tent that narrows with time: P/L = 100 - |x-100| * (1 + d/10) * 10
  const pl=(x,d)=>100-Math.abs(x-100)*(1+d/10)*10;
  const rows=ctx.bt(legs,100,.2,pl);assert.deepEqual(rows.map(r=>r.day),[0,15,30]);
  assert.deepEqual([...rows[0].breakevens],[90,110]);assert.deepEqual([...rows[1].breakevens],[96,104]);assert.deepEqual([...rows[2].breakevens],[97.5,102.5]);
  assert.deepEqual([...ctx.bt(legs,100,.2,()=>5)[0].breakevens],[],'no crossing');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.bt([{type:'Stock',expiry:0}],100,.2,pl))),[]);
  assert(html.includes('aria-label="Breakevens over time"'));});

test('AR66 chart legend lists optional series: same-delta stock and 50% target / stop',()=>{
  const leg=slice('            <div aria-label="Chart legend"','          </>');
  assert(leg.includes('{showStock && <div className="flex items-center gap-2" data-testid="legend-stock">'));assert(leg.includes('strokeDasharray="8 3 2 3"'),'same dash as the line');
  assert(leg.includes('data-testid="legend-exit"'));assert(leg.includes('strokeDasharray="1 4"'));assert(leg.includes('flex-wrap'),'wraps on phones');});

test('AR67 chart keys: [ ] step days, - = step IV; ignored in fields, dialogs and with modifiers',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR33: single-key shortcuts','      const MobileDock')+';globalThis.ck=chartKeyFor;',ctx);
  const ev=(key,o={})=>({key,target:{closest:()=>o.inField?{}:null},...o});
  assert.deepEqual({...ctx.ck(ev('['))},{days:-1});assert.deepEqual({...ctx.ck(ev(']'))},{days:1});
  assert.deepEqual({...ctx.ck(ev('-'))},{iv:-1});assert.deepEqual({...ctx.ck(ev('='))},{iv:1});assert.deepEqual({...ctx.ck(ev('+'))},{iv:1});
  assert.equal(ctx.ck(ev('[',{inField:true})),null);assert.equal(ctx.ck(ev(']',{ctrlKey:true})),null);assert.equal(ctx.ck(ev('x')),null);
  assert(html.includes('const a = chartKeyFor(e); if (!a) return;'));});

test('AR68 copy summary adds breakevens over time when supplied; unchanged otherwise',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR48: plain-text summary','      // AR47: keep the browser')+';globalThis.st=strategySummaryText;',ctx);
  const base={name:'X',symbol:'SPY',spot:100,source:'demo',at:new Date(0),legs:[],metrics:{maxProfit:1,maxLoss:-1,breakevens:[]},greeks:{delta:0,gamma:0,theta:0,vega:0}};
  assert.equal(ctx.st(base).split('\n').length,4);
  const lines=ctx.st({...base,beOverTime:[{day:0,breakevens:[95.5,104]},{day:30,breakevens:[]}]}).split('\n');
  assert.equal(lines[3],'Breakevens over time: T+0 $95.50 / $104.00; T+30 none');assert(lines[4].includes('not investment advice'));
  assert(html.includes('beOverTime: breakevensOverTime(legs, currentPrice, chartRangePercent(legs, currentPrice)), net: netEntry(legs), pace: thetaPace(sg.theta, sm.maxProfit)'));});

test('AR69 scenario grid: sticky spot-move column on narrow screens; today-at-spot cell outlined',()=>{
  assert(html.includes('.lab-grid tbody th, .lab-grid thead th:first-child { position:sticky; left:0;'));assert(/\.lab-grid tbody th[^}]*background:#/.test(html),'opaque so values do not show through');
  assert(html.includes("className={r.move===0&&i===0?'lab-now':undefined}"));assert(html.includes('.lab-grid td.lab-now { outline:2px solid'));});

test('AR70 templates: Long Put builds a put; Collar, Cash-Secured Put and Call Butterfly legs',()=>{
  const sw=slice('          switch (type) {','          // BS-model legs render');
  const ctx=featureCtx();vm.runInContext(`globalThis.build=(type,stockPrice)=>{const newLegs=[];const dte=45;const s=v=>parseFloat(v.toFixed(2));const getPrice=()=>1;const spotProvenance=()=>({});const L=p=>({contracts:1,...p});${sw};return newLegs;};`,ctx);
  const T=vm.runInContext('StrategyTemplate',ctx),sig=ls=>ls.map(l=>`${l.action} ${l.contracts} ${l.type} ${l.strike}`).join(' | ');
  assert.equal(sig(ctx.build(T.LongPut,100)),'Buy 1 Put 100');
  assert.equal(sig(ctx.build(T.Collar,100)),'Buy 1 Stock 0 | Buy 1 Put 95 | Sell 1 Call 105');
  assert.equal(sig(ctx.build(T.CashSecuredPut,100)),'Sell 1 Put 95');
  assert.equal(sig(ctx.build(T.ButterflyCall,100)),'Buy 1 Call 95 | Sell 2 Call 100 | Buy 1 Call 105');
  for(const v of Object.values(T))if(v!==T.Custom&&v!==T.LongCall)assert.notEqual(sig(ctx.build(v,100)),'Buy 1 Call 100',`${v} falls through to the default`);});

test('AR71 template descriptions: every template except Custom has one short line',()=>{
  const ctx=featureCtx();vm.runInContext('globalThis.ti=TEMPLATE_INFO;',ctx);
  const T=vm.runInContext('StrategyTemplate',ctx);
  for(const v of Object.values(T)){if(v===T.Custom){assert(!(v in ctx.ti));continue;}assert(typeof ctx.ti[v]==='string'&&ctx.ti[v].length>20&&ctx.ti[v].length<=110,`${v}: ${ctx.ti[v]}`);}
  assert.equal(Object.keys(ctx.ti).length,Object.values(T).length-1,'no stale entries');
  assert(html.includes('data-testid="template-info"'));});

test('AR72 legs toolbar is compact on phones; full names kept as accessible labels',()=>{
  const bar=slice('<div id="legs-section"','<StrategyBuilder');
  assert(bar.includes('text-sm sm:text-base'));assert(bar.includes('aria-label="Undo leg edit"'));assert(bar.includes('Undo<span className="hidden sm:inline"> leg edit</span>'));
  assert(bar.includes('aria-label="Copy share link"'));assert(bar.includes('<span className="sm:hidden">Share link</span>'));assert(bar.includes('aria-label="Import strategy JSON"'),'file input keeps its label');});

test('AR73 whole-position tools fold on phones; the early assignment watch stays visible',()=>{
  const blk=slice('              // AR73: on phones the tools start folded','            {/* Leg editor layout');
  assert(blk.includes('<details open={toolsOpen} onToggle={e => setToolsOpen(e.currentTarget.open)}>'));assert(html.includes('const [toolsOpen, setToolsOpen] = useState(startPanelsOpen);'));
  const close=blk.indexOf('</details>'),watch=blk.indexOf('aria-label="Early assignment watch"');assert(close>0&&watch>close,'assignment watch outside the fold');
  assert(blk.indexOf('aria-label="Risk budget in dollars"')<close,'tools inside the fold');});

test('AR74 Greeks by leg: leg names stay in view when the table scrolls sideways',()=>{
  const tbl=slice('<table className="w-full font-mono" aria-label="Greeks by leg">','</table>');
  assert.equal(tbl.split('sticky left-0 z-10 bg-tasty-panel').length-1,3,'header, rows and total');});

test('AR75 sort saved strategies: newest (unknown last), name (natural), symbol then newest; input untouched',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR75: sort saved strategies','      const SavedStrategies')+';globalThis.ss=sortSaved;',ctx);
  const L=[{name:'condor 10',symbol:'SPY',timestamp:3},{name:'Condor 9',symbol:'QQQ',timestamp:null},{name:'apple call',symbol:'AAPL',timestamp:5},{name:'b',symbol:'SPY',timestamp:7}];
  const names=k=>ctx.ss(L,k).map(s=>s.name).join(',');
  assert.equal(names('newest'),'b,apple call,condor 10,Condor 9');assert.equal(names('name'),'apple call,b,Condor 9,condor 10');
  assert.equal(names('symbol'),'apple call,Condor 9,b,condor 10');assert.equal(ctx.ss(L,'other'),L);assert.equal(L[0].name,'condor 10','input order kept');
  assert(html.includes('aria-label="Sort saved strategies"'));});

test('AR76 back up / restore all saved strategies: validated, duplicates skipped, idempotent',()=>{
  const ctx=featureCtx();if(vm.runInContext('typeof mergeBackup',ctx)!=='function')vm.runInContext(slice('      // AR76: restore a backup file','      const comparisonRows'),ctx);
  const rec=(id,name)=>({id,name,symbol:'SPY',timestamp:Date.UTC(2026,11,1),underlyingPrice:700,underlyingIv:20,legs:[{type:'Put',action:'Sell',strike:680,expiry:30,iv:20,price:5,contracts:1}]});
  const existing=[rec('a1','Kept')];const raw=JSON.stringify([rec('a1','Kept'),rec('b2','New'),{symbol:'??'}]);
  const r=vm.runInContext('mergeBackup',ctx)(existing,raw);assert.equal(r.added,1);assert.equal(r.duplicates,1);assert.equal(r.rejected,1);assert.deepEqual(r.list.map(s=>s.name),['Kept','New']);
  const again=vm.runInContext('mergeBackup',ctx)(r.list,raw);assert.equal(again.added,0);assert.equal(again.list.length,2,'restoring twice adds nothing');
  assert(html.includes('if(Array.isArray(JSON.parse(text))){const r=mergeBackup(savedStrategies,text);'));assert(html.includes('>Back up all</button>'));});

test('AR77 price check: far-from-model and below-intrinsic entries flagged; fair prices pass',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR77: entry prices far from the model','      // AR55: the other side')+';globalThis.pc=priceCheck;',ctx);
  const model={rate:.04,dividend:0},cp=vm.runInContext('calculateOptionPrice',ctx);
  const fair=Number(cp(100,105,30/365,.04,.2,'Call',0).toFixed(2));
  const L=o=>({id:'x',type:'Call',action:'Buy',strike:105,expiry:30,iv:20,price:fair,contracts:1,...o});
  assert.equal(ctx.pc([L({})],100,model).length,0,'model price passes');
  const typo=ctx.pc([L({price:fair*10})],100,model);assert.equal(typo.length,1);assert(typo[0].text.includes('vs model'));
  assert.equal(ctx.pc([L({price:fair+0.15})],100,model).length,0,'small absolute gaps pass');
  const below=ctx.pc([L({type:'Put',strike:120,price:10})],100,model);assert(below[0].text.includes('below intrinsic value $20.00'));
  assert.equal(ctx.pc([{id:'s',type:'Stock',strike:0,expiry:0,iv:0,price:1}],100,model).length,0);
  assert(html.includes('aria-label="Price check"'));});

test('AR78 chart Reset view: one button or the 0 key restores today, IV unchanged, auto range, overlays off',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR33: single-key shortcuts','      const MobileDock')+';globalThis.ck=chartKeyFor;',ctx);
  assert.deepEqual({...ctx.ck({key:'0',target:{closest:()=>null}})},{reset:true});assert.equal(ctx.ck({key:'0',target:{closest:()=>({})}}),null,'typing 0 in a field is not a shortcut');
  assert(html.includes("const resetView = () => { setSimulatedDays(0); setIvAdjustment(0); setZoom('auto'); setShowStock(false); setShowLegs(false); };"));
  assert(html.includes('onClick={resetView} disabled={simulatedDays === 0 && ivAdjustment === 0'));});

test('AR79 quote age: minutes, hours, days; stale after 20 min; null without a timestamp',()=>{
  const ctx=featureCtx();if(vm.runInContext('typeof quoteAge',ctx)!=='function')vm.runInContext(slice('      // AR79: how old the quote is','      const formatStamp'),ctx);
  const qa=vm.runInContext('quoteAge',ctx),now=Date.UTC(2026,11,4,15,0,0),ago=m=>now-m*60000;
  assert.equal(qa(ago(0.5),now).text,'just now');assert.equal(qa(ago(4),now).text,'4 min old');assert.equal(qa(ago(4),now).stale,false);
  assert.equal(qa(ago(20),now).stale,true);assert.equal(qa(ago(125),now).text,'2 h old');assert.equal(qa(ago(3*1440+5),now).text,'3 days old');
  assert.equal(qa(now+60000,now).text,'just now','clock skew');assert.equal(qa(null,now),null);
  assert(html.includes('data-testid="quote-age"'));assert(html.includes('setInterval(() => setClock(Date.now()), 30000)'));});

test('AR80 saved strategy P/L now: same ticker only; aged legs priced at current spot',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR80: a saved strategy','      // AR75: sort saved strategies')+';globalThis.pn=savedPLNow;',ctx);
  const day=864e5,now=Date.UTC(2026,11,4),saved={symbol:'SPY',timestamp:now-10*day,model:{rate:.04,dividend:0},legs:[{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:100,contracts:1}]};
  assert.equal(ctx.pn(saved,'QQQ',110,now),null,'other ticker');assert.equal(ctx.pn(saved,'SPY',0,now),null);
  assert(Math.abs(ctx.pn(saved,'SPY',110,now)-1000)<1e-6,'100 shares up $10');
  const opt={...saved,legs:[{type:'Call',action:'Buy',strike:100,expiry:20,iv:20,price:2,contracts:1}]};
  const cp=vm.runInContext('calculateOptionPrice',ctx),v=cp(105,100,10/365,.04,.2,'Call',0);
  assert(Math.abs(ctx.pn(opt,'SPY',105,now)-(v-2)*100)<0.5,'option aged 20d -> 10d left');
  assert(html.includes('symbol={symbol} spot={currentPrice}'));assert(html.includes('data-testid="saved-pl-now"'));});

test('AR81 P/L as % of risk: base is the modeled max loss; unavailable when unlimited',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR81: P/L as a percent of capital at risk','      // AR62: the stock position')+';globalThis.pr={riskBase,pctOfRisk};',ctx);
  assert.equal(ctx.pr.riskBase({maxLoss:-1586}),1586);assert.equal(ctx.pr.riskBase({maxLoss:'Unlimited'}),null);assert.equal(ctx.pr.riskBase({maxLoss:0}),null);
  assert.equal(ctx.pr.pctOfRisk(664,1586),'+42%');assert.equal(ctx.pr.pctOfRisk(-1586,1586),'-100%');assert.equal(ctx.pr.pctOfRisk(0.5,1586),'+0.0%');assert.equal(ctx.pr.pctOfRisk(100,1586),'+6.3%');
  assert(html.includes('tickFormatter={v => (showPct ? pctOfRisk(v, base) :'));assert(html.includes('disabled={base == null} onClick={() => setPctMode(m => !m)}'));});

test('AR82 days slider shows the calendar date it points at',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR82: the calendar date','      // AR81: P/L as a percent')+';globalThis.sd=simDateLabel;',ctx);
  const now=Date.UTC(2026,11,4,15),o={locale:'en-US',timeZone:'UTC'};
  assert.equal(ctx.sd(0,now,o),'Dec 4');assert.equal(ctx.sd(10,now,o),'Dec 14');assert.equal(ctx.sd(45,now,o),'Jan 18');
  assert(html.includes('data-testid="sim-date"'));});

test('AR83 what-if days field shows its calendar date',()=>{
  const lab=slice('            <label>Days from now<NumberField aria-label="What-if days from now"','</label>');assert(html.includes('<span data-testid="whatif-date" className="block text-[10px] text-gray-400 mt-0.5">{simDateLabel(days)}</span></label>'));assert(lab.length>0);});

test('AR84 payoff chart has a text alternative with its key figures',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR84: a text alternative','      // AR82: the calendar date')+';globalThis.ca=chartAltText;',ctx);
  assert.equal(ctx.ca({maxProfit:664,maxLoss:-1586,breakevens:[420.86,479.14]},450,0,0),'Payoff chart. At first expiry: max profit $664.00, max loss -$1,586.00, breakevens $420.86 and $479.14. Spot $450.00. Dashed curve: modeled P/L 0 days from now, IV +0 points.');
  assert(ctx.ca({maxProfit:'Unlimited',maxLoss:-300,breakevens:[]},100,1,-5).includes('max profit unlimited, max loss -$300.00, no breakeven. Spot $100.00. Dashed curve: modeled P/L 1 day from now, IV -5 points.'));
  assert(html.includes('role="img" aria-label={legs.length ? chartAltText(exitMetrics, stockPrice, simulatedDays, ivAdjustment)'));});

test('AR85 scenario grid cells in $ or % of risk; CSV stays in dollars',()=>{
  assert(html.includes("{showCellPct ? pctOfRisk(v, gridBase) : signedCurrency(v)}</td>"));assert(html.includes('disabled={gridBase == null} onClick={() => setCellPct(p => !p)}'));
  assert(html.includes("...matrix.rows.map(r=>[`${(r.move*100).toFixed(0)}%`,r.spot.toFixed(2),...r.values.map(v=>v.toFixed(2))])"),'CSV unchanged');});

test('AR86 net debit / credit at entry',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR86: cash at entry','      // AR45: max profit')+';globalThis.ne={netEntry,netEntryText};',ctx);
  const L=(action,price,contracts=1)=>({type:'Call',action,price,contracts});
  assert.equal(ctx.ne.netEntry([L('Buy',5),L('Sell',2)]),-300);assert.equal(ctx.ne.netEntryText(-300),'Net debit $300.00 paid at entry');
  assert.equal(ctx.ne.netEntryText(ctx.ne.netEntry([L('Sell',1.5,2)])),'Net credit $300.00 received at entry');assert.equal(ctx.ne.netEntryText(0),'Even money at entry');
  assert(html.includes('data-testid="net-entry"'));});

test('AR87 copy summary adds the net debit / credit line after the legs when supplied',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR86: cash at entry','      // AR45: max profit')+slice('      // AR48: plain-text summary','      // AR47: keep the browser')+';globalThis.st=strategySummaryText;',ctx);
  const base={name:'X',symbol:'SPY',spot:100,source:'demo',at:new Date(0),legs:[{action:'Sell',contracts:1,type:'Put',strike:95,expiry:30,iv:20,price:2}],metrics:{maxProfit:200,maxLoss:-9300,breakevens:[93]},greeks:{delta:0,gamma:0,theta:0,vega:0}};
  assert.equal(ctx.st(base).split('\n').length,5,'unchanged without net');
  const lines=ctx.st({...base,net:200}).split('\n');assert.equal(lines[2],'Net credit $200.00 received at entry (before costs)');assert(lines[3].startsWith('Max profit'));});

test('AR88 round-trip costs match what the P/L curve deducts',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR88: modeled round-trip costs','      // AR45: max profit')+';globalThis.rt=roundTripCosts;',ctx);
  const model={rate:.05,dividend:0,commission:0.65,stockCommission:0.005,slippage:0.02};
  const legs=[{type:'Call',action:'Buy',strike:100,expiry:30,iv:20,price:3,contracts:2,model},{type:'Stock',action:'Buy',strike:0,expiry:0,iv:0,price:100,contracts:1,model}];
  const lp=vm.runInContext('calculateLegProfit',ctx);
  const zeroCost=legs.map(l=>({...l,model:{...model,commission:0,stockCommission:0,slippage:0}}));
  const deducted=legs.reduce((s,l,i)=>s+lp(zeroCost[i],105,0,0)-lp(l,105,0,0),0);
  assert(Math.abs(ctx.rt(legs)-deducted)<1e-9);assert(Math.abs(ctx.rt(legs)-(2*2*(0.65+2)+2*1*(0.5+2)))<1e-9);
  assert.equal(ctx.rt([{...legs[0],model:{}}]),0);assert(html.includes('data-testid="round-trip-costs"'));});

test('AR89 theta pace toward max profit: positive theta and finite max profit only',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR89: how fast time decay','      const StrategyGreeks')+';globalThis.tp=thetaPace;',ctx);
  assert.equal(ctx.tp(18.78,664),"Time decay earns about 2.8% of the max profit per day; at today's pace, 50% of it in about 18 days if price and IV hold.");
  assert(ctx.tp(3,1000).includes('0.30%'));assert(ctx.tp(400,664).includes('about 1 day '));
  assert.equal(ctx.tp(-5,664),null);assert.equal(ctx.tp(5,'Unlimited'),null);assert.equal(ctx.tp(5,0),null);
  assert(html.includes('{pace && <li data-testid="theta-pace">{pace}</li>}'));});

test('AR90 sort saved by P/L now: best first, other tickers last (newest first)',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR90: sort by modeled P/L now','      const SavedStrategies')+';globalThis.sp=sortByPLNow;',ctx);
  const list=[{name:'a',timestamp:1,pl:-50},{name:'b',timestamp:5,pl:null},{name:'c',timestamp:2,pl:300},{name:'d',timestamp:9,pl:null},{name:'e',timestamp:3,pl:0}];
  assert.deepEqual(ctx.sp(list,s=>s.pl).map(s=>s.name),['c','e','a','d','b']);assert.equal(list[0].name,'a','input untouched');
  assert(html.includes('<option value="plNow">P/L now</option>'));assert(html.includes("sortKey === 'plNow' ? sortByPLNow("));});

test('AR91 saved cards show the entry debit / credit',()=>{
  assert(html.includes("<span data-testid=\"saved-net-entry\"> • {(n => (Math.abs(n) < 0.005 ? 'Even' : n < 0 ? `Debit ${formatCurrency(-n)}` : `Credit ${formatCurrency(n)}`))(netEntry(strategy.legs))}</span>"));});

test('AR92 % key toggles the chart between $ and % of risk (no-op when risk is unlimited)',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR33: single-key shortcuts','      const MobileDock')+';globalThis.ck=chartKeyFor;globalThis.sc=SHORTCUTS;',ctx);
  const ev=(key,o={})=>({key,target:{closest:()=>o.inField?{}:null},...o});
  assert.deepEqual({...ctx.ck(ev('%'))},{pct:true});assert.equal(ctx.ck(ev('%',{inField:true})),null);
  assert(ctx.sc.some(r=>r[0]==='%'));assert(html.includes('togglePct: () => { if (base != null) setPctMode(m => !m); }'));assert(html.includes('else if (a.pct) chartKeysRef.current.togglePct();'));});

test('AR93 copy summary adds the theta pace line after the Greeks when supplied',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR48: plain-text summary','      // AR47: keep the browser')+';globalThis.st=strategySummaryText;',ctx);
  const base={name:'X',symbol:'SPY',spot:100,source:'demo',at:new Date(0),legs:[],metrics:{maxProfit:1,maxLoss:-1,breakevens:[]},greeks:{delta:0,gamma:0,theta:0,vega:0}};
  const lines=ctx.st({...base,pace:'Time decay earns about 1.7%.'}).split('\n');assert(lines[2].startsWith('Delta'));assert.equal(lines[3],'Time decay earns about 1.7%.');
  assert.equal(ctx.st(base).split('\n').length,4,'unchanged without pace');});

test('AR94 landscape phone full screen: side-by-side layout rules; classes wired; wider breakeven label gap',()=>{
  const css=slice('      /* AR94: full-screen chart','      body { background');
  assert(css.includes('@media (orientation: landscape) and (max-height: 520px)'));assert(css.includes('.fs-panel { display: grid !important;'));assert(css.includes('.fs-panel > * { grid-column: 1; }'));
  assert(css.includes('.fs-panel > .fs-plot { grid-column: 2;')&&css.includes('position: sticky')&&css.includes('height: calc(100dvh - 36px) !important'));assert(css.includes('overflow-y: auto'),'left column scrolls');
  assert(html.includes('<div className="fs-controls flex flex-col gap-4 mb-4">'));assert(html.includes("'fs-plot h-[calc(100dvh-140px)] min-h-[320px]'"));
  assert(html.includes('fs-overlay fixed inset-0')&&html.includes('fs-panel bg-tasty-panel'));
  const {breakevenLabelRows:r}=chartApi();assert.deepEqual([...r([0,70],0,600,600)],[0,1],'70px apart now alternates');assert.deepEqual([...r([0,80],0,600,600)],[0,0]);});

test('AR95 portrait full screen scrolls: overlay overflow-y-auto, panel not stretched, chart has a minimum height',()=>{
  assert(html.includes('fs-overlay fixed inset-0 z-[100] bg-black/95 backdrop-blur-xl flex flex-col p-3 sm:p-6 overflow-y-auto overscroll-contain'));
  assert(html.includes('max-w-7xl mx-auto w-full flex-none sm:flex-1 flex flex-col'));assert(html.includes('fs-panel bg-tasty-panel p-4 sm:p-6 rounded-2xl border border-gray-700 shadow-2xl flex-none sm:flex-1 flex flex-col'));});

test('AR96 50% target/stop labels move to the side where the curve ends farther away',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const exitLabelPosition','      // AR49: Scenario Lab move ranges')+';globalThis.p=exitLabelPosition;',ctx);const p=ctx.p;
  const pts=(a,b)=>[{expiryPL:a},{expiryPL:b}];
  assert.equal(p(pts(-500,300),-250,'Bottom'),'insideBottomRight','|-500+250|=250 > |300+250|? no: 250<550 so left end is nearer -> right');
  assert.equal(p(pts(300,-500),-250,'Bottom'),'insideBottomLeft','loss on the right end -> label goes left');
  assert.equal(p(pts(-500,300),150,'Top'),'insideTopLeft','left end -650 is farther from 150 than right end 300 -> left');
  assert.equal(p([],10,'Top'),'insideTopRight','no data falls back to right');
  assert(html.includes("position: exitLabelPosition(plotData, exitMetrics.maxLoss / 2, 'Bottom')")&&html.includes("exitLabelPosition(plotData, exitMetrics.maxProfit / 2, 'Top')"),'labels use the helper');});
test('AR97 gamma watch flags options within 2% of spot with 7 days or less left',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const gammaWatch','      // AR77: entry prices far')+';globalThis.g=gammaWatch;',ctx);const g=ctx.g;
  const O=vm.runInContext('OptionType',ctx),A=vm.runInContext('ActionType',ctx);
  const leg=(o)=>({id:'x',type:O.Call,action:A.Sell,strike:450,expiry:3,...o});
  assert.equal(g([leg({})],450).length,1);assert(/Short Call 450 is within 0\.0% of spot with 3 days left/.test(g([leg({})],450)[0].text));
  assert.equal(g([leg({expiry:8})],450).length,0,'8 days is outside');assert.equal(g([leg({strike:470})],450).length,0,'4.4% away');
  assert.equal(g([leg({expiry:0})],450).length,0,'expired');assert.equal(g([leg({type:O.Stock})],450).length,0);assert(/1 day left/.test(g([leg({expiry:1,action:A.Buy})],450)[0].text)&&/^Long/.test(g([leg({action:A.Buy})],450)[0].text));
  assert(html.includes('data-testid="gamma-watch"'),'rendered');});
test('AR98 phone keyboards: ticker box caps and no autocorrect, search box shows a search key',()=>{
  const ti=html.indexOf('<input type="text" aria-label="Ticker to fetch"');assert(ti>0);const tick=html.slice(ti,ti+260);
  assert(/autoCapitalize="characters"/.test(tick)&&/autoCorrect="off"/.test(tick)&&/spellCheck=\{false\}/.test(tick)&&/enterKeyHint="go"/.test(tick),tick);
  const qi=html.indexOf('<input type="search" aria-label="Filter saved strategies"');assert(qi>0);const q=html.slice(qi,qi+200);
  assert(/enterKeyHint="search"/.test(q)&&/autoCorrect="off"/.test(q),q);});
test('AR99 copied summary lists assignment and gamma warnings as Watch lines',()=>{
  assert(/watch\.map\(w => `Watch: \$\{w\}`\)/.test(html)&&html.includes('watch: [...assignmentRisk(legs, currentPrice, model), ...gammaWatch(legs, currentPrice)]'),'wired');
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR48: plain-text summary','      // AR47: keep the browser')+';globalThis.st=strategySummaryText;',ctx);
  const base={name:'X',symbol:'SPY',spot:100,source:'demo',at:new Date(0),legs:[],metrics:{maxProfit:1,maxLoss:-1,breakevens:[]},greeks:{delta:0,gamma:0,theta:0,vega:0}};
  const out=ctx.st({...base,watch:['Short Call 450 is within 0.0% of spot','Second']}).split('\n');
  assert(out.includes('Watch: Short Call 450 is within 0.0% of spot')&&out.includes('Watch: Second'),out.join('|'));
  assert(!ctx.st(base).includes('Watch:'));});
test('AR100 breakeven cushion is measured in expected moves',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const breakevenCushion','      // AR86: cash at entry')+';globalThis.b=breakevenCushion;',ctx);const b=ctx.b;
  assert.equal(b([440,470],450,10),'Nearest breakeven is 1.0× the expected move from spot (outside the expected range)');
  assert.equal(b([455],450,10),'Nearest breakeven is 0.5× the expected move from spot (inside the expected range)');
  assert.equal(b([],450,10),null);assert.equal(b([455],450,0),null);assert.equal(b([455],0,10),null);assert.equal(b([NaN],450,10),null);
  assert(html.includes('data-testid="be-vs-move"')&&html.includes('breakevenCushion(metrics.breakevens, spot, expectedMoveRange(legs, spot)?.move)'),'wired');});
test('AR101 copied summary carries the breakeven cushion line',()=>{
  assert(html.includes('cushion: breakevenCushion(sm.breakevens, currentPrice, expectedMoveRange(legs, currentPrice)?.move)'),'wired');
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR48: plain-text summary','      // AR47: keep the browser')+';globalThis.st=strategySummaryText;',ctx);
  const base={name:'X',symbol:'SPY',spot:100,source:'demo',at:new Date(0),legs:[],metrics:{maxProfit:1,maxLoss:-1,breakevens:[]},greeks:{delta:0,gamma:0,theta:0,vega:0}};
  assert(ctx.st({...base,cushion:'Nearest breakeven is 0.9× the expected move from spot (inside the expected range)'}).includes('Nearest breakeven is 0.9×'));
  assert(!ctx.st(base).includes('Nearest breakeven'));});
test('AR102 marker value is interpolated on the chart series',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const valueAtPrice','      // AR57: exit-plan prices')+';globalThis.v=valueAtPrice;',ctx);const v=ctx.v;
  const pts=[{price:100,currentPL:-10,expiryPL:0},{price:110,currentPL:10,expiryPL:50},{price:120,currentPL:30,expiryPL:100}];
  assert.equal(v(pts,105),0);assert.equal(v(pts,110),10);assert.equal(v(pts,115,'expiryPL'),75);assert.equal(v(pts,99),null);assert.equal(v(pts,121),null);
  assert.equal(v([],100),null);assert.equal(v(pts,NaN),null);assert.equal(v([{price:1,currentPL:NaN},{price:2,currentPL:1}],1.5),null);
  assert(html.includes('ReferenceDot x={stockPrice} y={markerPL}')&&html.includes('ReferenceArea, ReferenceDot,'),'wired');});
test('AR103 mobile dock shows P/L now',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      const dockFigures','      // AR42')+';globalThis.df=dockFigures;',ctx);
  const d=JSON.parse(JSON.stringify(ctx.df({maxProfit:5,maxLoss:-5},12.5)));assert.equal(d.now,'$12.50');assert.equal(d.nowTone,'gain');
  assert.equal(ctx.df({maxProfit:5,maxLoss:-5},-3).nowTone,'loss');assert.equal(ctx.df({maxProfit:5,maxLoss:-5},0).nowTone,'flat');
  assert.equal(ctx.df({maxProfit:5,maxLoss:-5},NaN).now,undefined);assert.equal(ctx.df({maxProfit:5,maxLoss:-5}).now,undefined);
  assert(html.includes('<MobileDock legs={legs} spot={currentPrice} />')&&html.includes('data-testid="dock-pl-now"'),'wired');});
test('AR104 offline banner',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const isOffline','      const useOffline')+';globalThis.o=isOffline;',ctx);
  assert.equal(ctx.o({onLine:false}),true);assert.equal(ctx.o({onLine:true}),false);assert.equal(ctx.o(undefined),false);assert.equal(ctx.o({}),false);
  assert(html.includes('data-testid="offline-banner"')&&html.includes("window.addEventListener('offline', sync)"),'wired');});
test('AR105 fetch short-circuits when offline',()=>{
  const i=html.indexOf('const handleYahooFetch');const j=html.indexOf('getTradeData(',i);const seg=html.slice(i,j);
  assert(seg.includes('onLine === false')&&seg.indexOf('onLine')<seg.indexOf('setMarketLoading(true)'),'offline check precedes loading state');
  assert(seg.includes('Use Manual entry to set a price'));});
test('AR106 manifest has a stable id, free orientation (portrait and landscape) and categories',()=>{
  const m=JSON.parse(fs.readFileSync('outputs/manifest.webmanifest','utf8'));
  assert.equal(m.id,'./optionstrat_color_lab.html');assert.equal(m.orientation,'any');assert.equal(m.lang,'en');assert(m.categories.includes('finance'));
  assert(m.id.startsWith('./')&&m.scope==='./','id stays inside scope');});
test('AR107 tab title carries symbol and P/L now',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      const pageTitle','      // AR104')+';globalThis.pt=pageTitle;',ctx);const p=ctx.pt;
  assert.equal(p('SPY',12.5),'SPY +$12.50 · Color Lab');assert.equal(p('SPY',-3),'SPY -$3.00 · Color Lab');assert.equal(p('SPY',0),'SPY $0.00 · Color Lab');
  assert.equal(p('SPY',NaN),'SPY · Color Lab');assert.equal(p('',NaN),'OptionStrat Pro — Color Lab');
  assert(html.includes('document.title = pageTitle(symbol, pl)'),'wired');});
test('AR108 forced-colors styles keep controls and focus visible',()=>{
  const i=html.indexOf('@media (forced-colors: active)');assert(i>0);const css=html.slice(i,html.indexOf('</style>',i)>0?i+700:i+700);
  for(const k of ['button, input, select, textarea','ButtonText','Highlight',':focus-visible','Strategy quick view'])assert(css.includes(k),k);
  assert.equal((html.match(/@media \(forced-colors: active\)/g)||[]).length,1);});
test('AR109 randomized pricing properties: put-call parity, bounds, vol monotonicity, IV round-trip',()=>{
  const {iv,price}=ivApi();let seed=12345;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;
  let rt=0;
  for(let i=0;i<400;i++){
    const S=20+rnd()*980,K=S*(.6+rnd()*.8),T=(1+rnd()*720)/365,r=rnd()*.08,q=rnd()*.04,sg=.08+rnd()*.9;
    const C=price(S,K,T,r,sg,'Call',q),P=price(S,K,T,r,sg,'Put',q),tag=JSON.stringify({S,K,T,r,q,sg});
    assert(Number.isFinite(C)&&Number.isFinite(P)&&C>=0&&P>=0,'finite non-negative '+tag);
    const parity=S*Math.exp(-q*T)-K*Math.exp(-r*T);assert(Math.abs((C-P)-parity)<1e-6*Math.max(1,S),'parity '+tag+' '+(C-P)+' vs '+parity);
    assert(C<=S*Math.exp(-q*T)+1e-9&&P<=K*Math.exp(-r*T)+1e-9,'upper bound '+tag);
    assert(price(S,K,T,r,sg+.05,'Call',q)>=C-1e-9&&price(S,K,T,r,sg+.05,'Put',q)>=P-1e-9,'vega>=0 '+tag);
    if(C>1e-4&&C>S*Math.exp(-q*T)-K*Math.exp(-r*T)+1e-4){const back=iv(S,K,T,r,C,true,q);if(back!=null){rt++;assert(Math.abs(back/100-sg)<.01||Math.abs(price(S,K,T,r,back/100,'Call',q)-C)<1e-3,'iv round trip '+tag+' '+back);}}
  }
  assert(rt>200,'enough IV round trips ran: '+rt);
});
test('AR110 randomized strategy properties: breakevens are zero P/L, max profit/loss bound every sampled price',()=>{
  const {m,legPL}=vm.runInContext('({m:calculateStrategyMetrics,legPL:calculateLegProfit})',baseContext());
  let seed=777;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];
  let withBe=0,bounded=0;
  for(let i=0;i<150;i++){
    const n=1+Math.floor(rnd()*4),exp=pick([7,30,45,90]),base=50+rnd()*400;
    const legs=Array.from({length:n},(_,j)=>({id:'l'+j,type:pick(['Call','Put','Call','Put','Stock']),action:pick(['Buy','Sell']),strike:+(base*(.8+rnd()*.4)).toFixed(2),
      expiry:exp,iv:15+rnd()*40,price:+(.2+rnd()*20).toFixed(2),contracts:1+Math.floor(rnd()*3)}));
    const r=m(legs),tag=JSON.stringify(legs),pl=x=>legs.reduce((v,l)=>v+legPL(l,x,exp,0),0);
    for(const be of r.breakevens){assert(Number.isFinite(be)&&be>=0,'finite breakeven '+tag);assert(Math.abs(pl(be))<=Math.max(1e-3,1e-6*Math.abs(be)*100*3),'breakeven P/L ~0 at '+be+' got '+pl(be)+' '+tag);withBe++;}
    for(let k=0;k<40;k++){const x=rnd()*base*3;const v=pl(x);
      if(typeof r.maxProfit==='number')assert(v<=r.maxProfit+1e-6,'max profit bounds '+v+' > '+r.maxProfit+' '+tag);
      if(typeof r.maxLoss==='number')assert(v>=r.maxLoss-1e-6,'max loss bounds '+v+' < '+r.maxLoss+' '+tag);}
    if(typeof r.maxProfit==='number'&&typeof r.maxLoss==='number')bounded++;
  }
  assert(withBe>50&&bounded>20,'enough cases exercised: '+withBe+' breakevens, '+bounded+' bounded');
});
test('AR111 randomized Greeks match finite differences of the price (delta, gamma, vega per vol point, theta per day)',()=>{
  const {price,greeks}=vm.runInContext('({price:calculateOptionPrice,greeks:calculateGreeks})',baseContext());
  let seed=4242;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;let n=0;
  for(let i=0;i<300;i++){
    const S=30+rnd()*600,K=S*(.8+rnd()*.4),T=(10+rnd()*700)/365,r=rnd()*.07,q=rnd()<.5?0:rnd()*.04,sg=.12+rnd()*.7,type=rnd()<.5?'Call':'Put';
    const g=greeks(S,K,T,r,sg,type,q),P=(s,t,v)=>price(s,K,t,r,v,type,q),tag=JSON.stringify({S,K,T,r,q,sg,type});
    const h=S*1e-3,dS=(P(S+h,T,sg)-P(S-h,T,sg))/(2*h),gm=(P(S+h,T,sg)-2*P(S,T,sg)+P(S-h,T,sg))/(h*h);
    const vg=(P(S,T,sg+.005)-P(S,T,sg-.005))/(.01)/100,ht=1e-4,th=-(P(S,T+ht,sg)-P(S,T-ht,sg))/(2*ht)/365;
    const near=(x,y,tol,what)=>assert(Math.abs(x-y)<=tol*Math.max(1,Math.abs(y)),what+' '+x+' vs fd '+y+' '+tag);
    near(g.delta,dS,2e-4,'delta');near(g.gamma,gm,2e-3,'gamma');near(g.vega,vg,2e-3,'vega');near(g.theta,th,5e-3,'theta');n++;
  }
  assert.equal(n,300);
});
test('AR112 randomized share links: round trip preserves legs, and corrupted links fail safely',()=>{
  const ctx=featureCtx();let seed=99;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];
  let ok=0,rejected=0,accepted=0;
  for(let i=0;i<120;i++){
    const n=1+Math.floor(rnd()*5);
    const rec={name:pick(['Iron Condor','Straddle é ü 日本','a'.repeat(120),'x']),symbol:pick(['SPY','QQQ','BRK.B','^SPX']),timestamp:Date.now()-1000,underlyingPrice:+(20+rnd()*800).toFixed(2),underlyingIv:20,
      model:{rate:+(rnd()*.08).toFixed(3),dividend:+(rnd()*.03).toFixed(3),commission:+(rnd()*2).toFixed(2),stockCommission:0,slippage:+(rnd()*.05).toFixed(2)},
      legs:Array.from({length:n},()=>({type:pick(['Call','Put','Stock']),action:pick(['Buy','Sell']),strike:+(10+rnd()*900).toFixed(2),expiry:Math.floor(rnd()*400),expiryAt:null,iv:+(5+rnd()*80).toFixed(1),price:+(rnd()*30).toFixed(2),contracts:1+Math.floor(rnd()*5)}))};
    ctx.rec=rec;const hash=vm.runInContext('encodeShareHash(rec)',ctx);ctx.h=hash;
    const back=vm.runInContext('decodeShareHash(h)',ctx);
    assert.equal(back.legs.length,n);assert.equal(back.symbol,rec.symbol);assert.equal(back.name,rec.name.slice(0,100));
    back.legs.forEach((l,j)=>{assert.equal(l.strike,rec.legs[j].strike);assert.equal(l.contracts,rec.legs[j].contracts);assert.equal(l.type,rec.legs[j].type);});ok++;
    for(let k=0;k<5;k++){
      const body=hash.slice(3),pos=Math.floor(rnd()*body.length),ch=pick(['A','_','-','0','Z']);
      const bad='#s='+body.slice(0,pos)+ch+body.slice(pos+1);ctx.b=bad;
      try{const r=vm.runInContext('decodeShareHash(b)',ctx);assert(r&&Array.isArray(r.legs)&&r.legs.length>=1&&r.legs.length<=40,'a link that decodes must be a valid strategy');accepted++;}
      catch(e){assert(e instanceof ctx.Error||e instanceof Error||/Share link|Invalid|Import|symbol/i.test(String(e&&e.message)),'safe error '+e);rejected++;}
    }
  }
  assert(ok===120&&rejected>0,'exercised '+ok+' round trips, '+rejected+' rejected, '+accepted+' still valid');
});
test('AR113 randomized strategy import: hostile values are rejected or come out finite and in bounds',()=>{
  const ctx=featureCtx();let seed=31337;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];
  const bad=()=>pick([null,undefined,NaN,Infinity,-Infinity,-1,0,1e308,-1e308,'12','abc','',true,[],{},[1],{a:1},1e-9,9999999,.5,100,450.25]);
  const junk=()=>bad();const g=(v,w=.85)=>rnd()<w?v:bad();
  let acc=0,rej=0;
  for(let i=0;i<400;i++){
    const val={symbol:g('SPY',.7),timestamp:g(Date.now()),underlyingPrice:g(450.5),underlyingIv:g(20),
      model:pick([undefined,{},{rate:g(.05),dividend:g(.01),commission:g(.65)}]),
      legs:g(Array.from({length:1+Math.floor(rnd()*3)},()=>({type:g(pick(['Call','Put','Stock'])),action:g(pick(['Buy','Sell'])),strike:g(100),expiry:g(30),iv:g(20),price:g(2.5),contracts:g(1)})),.8)};
    ctx.v=val;
    try{
      const r=vm.runInContext('validateStrategyImport(v)',ctx);acc++;
      assert(/^[A-Z0-9.^/-]{1,20}$/.test(r.symbol),'symbol '+r.symbol);assert(r.legs.length>=1&&r.legs.length<=40,'leg count');
      for(const l of r.legs){for(const k of ['strike','expiry','iv','price','contracts'])assert(Number.isFinite(l[k]),k+' finite '+JSON.stringify(l));
        assert(['Call','Put','Stock'].includes(l.type)&&['Buy','Sell'].includes(l.action),'enums '+JSON.stringify(l));assert(l.contracts>0&&l.strike>=0&&l.price>=0,'bounds '+JSON.stringify(l));}
      for(const k of Object.keys(r.model))assert(Number.isFinite(r.model[k]),'model '+k);
    }catch(e){assert(e&&typeof e.message==='string'&&!/is not defined|Cannot read|is not a function|undefined/.test(e.message),'clean rejection, got: '+(e&&e.message));rej++;}
  }
  assert(acc>5&&rej>100,'exercised both outcomes: '+acc+' accepted, '+rej+' rejected');
});
test('AR114 randomized strategies: the copied summary never contains NaN, undefined, Infinity or null',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      const formatCurrency','      const getProxyUrl')+slice('      // AR48: plain-text summary','      // AR47: keep the browser')+';globalThis.st=strategySummaryText;globalThis.cm=calculateStrategyMetrics;globalThis.gg=getStrategyGreeks;',ctx);
  let seed=2468;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];let longest=0;
  for(let i=0;i<150;i++){
    const spot=+(20+rnd()*700).toFixed(2),n=1+Math.floor(rnd()*4);
    const legs=Array.from({length:n},(_,j)=>({id:'l'+j,type:pick(['Call','Put','Stock','Call','Put']),action:pick(['Buy','Sell']),strike:+(spot*(.7+rnd()*.6)).toFixed(2),expiry:pick([0,1,7,30,45,90,400]),iv:+(5+rnd()*90).toFixed(1),price:+(rnd()*25).toFixed(2),contracts:1+Math.floor(rnd()*4)}));
    ctx.a={name:pick(['Custom','Iron Condor']),symbol:'SPY',spot,source:'Test',legs,metrics:vm.runInContext('cm',ctx)(legs),greeks:vm.runInContext('gg',ctx)(legs,spot)};
    const text=vm.runInContext('st(a)',ctx);longest=Math.max(longest,text.length);
    const m=/NaN|undefined|Infinity|\bnull\b/.exec(text);assert(!m,'bad token '+(m&&m[0])+' in summary for '+JSON.stringify(legs)+'\n'+text);
  }
  assert(longest>200,'summaries were non-trivial: '+longest);
});
test('AR115 randomized text inputs: manual price parsing is strict, CSV cells are injection-safe and parse back',()=>{
  const ctx=baseContext();vm.runInContext(slice('      // Manual underlying price','      // Local calendar date')+slice('      // D2: one CSV text cell','      // The table stays first')+';globalThis.pm=parseManualPrice;globalThis.cc=csvText;',ctx);
  let seed=8086;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];
  const alpha=['0','1','5','9','.',',','$','-','+','=','@','e','E',' ','x','"','\n','\r','\t','a','Z','٣','１'];
  let okNum=0,nullNum=0;
  for(let i=0;i<4000;i++){
    const str=Array.from({length:Math.floor(rnd()*9)},()=>pick(alpha)).join('');
    const n=ctx.pm(str);
    if(n===null)nullNum++;else{okNum++;assert(Number.isFinite(n)&&n>0&&n<=100000,'in range '+JSON.stringify(str)+' -> '+n);assert(/^\s*\$?[\d,]*\.?\d+\s*$/.test(str),'only plain decimals accepted: '+JSON.stringify(str));}
    const cell=ctx.cc(str);let value=cell;
    if(/^".*"$/s.test(cell)){value=cell.slice(1,-1).replace(/""/g,'"');}else assert(!/[",\r\n]/.test(cell),'unquoted cell has no separators '+JSON.stringify(cell));
    assert(!/^[=+\-@]/.test(value),'formula start neutralised '+JSON.stringify(str)+' -> '+JSON.stringify(cell));
    const stripped=value.startsWith("'")&&/^[=+\-@]/.test(str)?value.slice(1):value;assert.equal(stripped,str,'content preserved '+JSON.stringify(str));
  }
  assert(okNum>50&&nullNum>1000,'both parse outcomes occurred: '+okNum+'/'+nullNum);
});
test('AR116 randomized payoff chart data: finite, sorted, includes spot and every in-range strike, no duplicate prices',()=>{
  const {gp}=vm.runInContext('({gp:generatePayoffData})',baseContext());
  let seed=1999;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];let dup=0;
  for(let i=0;i<200;i++){
    const spot=+(10+rnd()*900).toFixed(pick([0,1,2,3])),n=1+Math.floor(rnd()*4);
    const legs=Array.from({length:n},(_,j)=>({id:'l'+j,type:pick(['Call','Put','Stock']),action:pick(['Buy','Sell']),strike:+(spot*(.6+rnd()*.8)).toFixed(pick([0,1,2,3])),expiry:pick([0,3,30,90]),iv:5+rnd()*80,price:+(rnd()*20).toFixed(2),contracts:1+Math.floor(rnd()*3)}));
    const days=pick([0,0,2,10]),range=pick([.2,.5,.8]),data=gp(legs,spot,days,pick([0,.1,-.1]),range,pick([40,100]));const tag=JSON.stringify({spot,legs,days,range});
    assert(data.length>=41,'enough points '+tag);
    data.forEach((d,k)=>{assert(Number.isFinite(d.price)&&Number.isFinite(d.expiryPL)&&Number.isFinite(d.currentPL),'finite '+tag);if(k)assert(d.price>=data[k-1].price,'sorted '+tag);if(k&&d.price===data[k-1].price)dup++;});
    assert(data.some(d=>Math.abs(d.price-spot)<=.005),'spot present '+tag);
    for(const l of legs)if(l.type!=='Stock'&&l.strike>=spot*(1-range)&&l.strike<=spot*(1+range))assert(data.some(d=>Math.abs(d.price-l.strike)<=.005),'strike '+l.strike+' present '+tag);
  }
  assert.equal(dup,0,'duplicate chart prices after rounding: '+dup);
});
test('AR117 randomized color chart data, what-if and scenario matrix agree with each other',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const chartRangePercent','      // AR37: one-tap what-if presets')+slice('      // AR49: Scenario Lab move ranges','      const signedCurrency')+';globalThis.b=buildColorChartData;globalThis.wi=whatIf;globalThis.sm=buildScenarioMatrix;globalThis.lp=calculateLegProfit;',ctx);const {b,wi,sm,lp}=ctx;
  let seed=4242;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];let crossings=0;
  for(let i=0;i<150;i++){
    const spot=+(20+rnd()*600).toFixed(2),n=1+Math.floor(rnd()*4);
    const legs=Array.from({length:n},(_,j)=>({id:'l'+j,type:pick(['Call','Put','Stock']),action:pick(['Buy','Sell']),strike:+(spot*(.7+rnd()*.6)).toFixed(2),expiry:pick([1,7,30,90]),iv:8+rnd()*70,price:+(rnd()*15).toFixed(2),contracts:1+Math.floor(rnd()*3)}));
    const days=pick([0,0,3,20]),iv=pick([0,.1,-.1]),tag=JSON.stringify({spot,legs,days,iv});
    const rows=b(legs,spot,days,iv,'auto');
    rows.forEach((r,k)=>{
      assert(Number.isFinite(r.price)&&Number.isFinite(r.expiryPL)&&Number.isFinite(r.currentPL),'finite '+tag);
      if(k)assert(r.price>=rows[k-1].price,'sorted '+tag);
      assert.equal(r.profitFill,Math.max(0,r.expiryPL),'profit fill '+tag);assert.equal(r.lossFill,Math.min(0,r.expiryPL),'loss fill '+tag);
      const sum=legs.reduce((t,_,j)=>t+r['leg'+j],0);assert(Math.abs(sum-r.currentPL)<=.006*100*legs.reduce((t,l)=>t+l.contracts,0)+.05,'per-leg sum equals currentPL '+sum+' vs '+r.currentPL+' '+tag);
      if(r.expiryPL===0&&k&&k<rows.length-1&&rows[k-1].expiryPL*rows[k+1].expiryPL<0)crossings++;
    });
    const price=+(spot*(.8+rnd()*.4)).toFixed(2),w=wi(legs,price,days,iv);
    if(w){assert(Math.abs(w.perLeg.reduce((a,x)=>a+x,0)-w.pl)<1e-6,'what-if parts add up '+tag);assert.equal(w.pastExpiry,days>Math.min(...legs.filter(l=>l.type!=='Stock').map(l=>l.expiry),Infinity));}
    const m=sm(legs,spot);
    m.rows.forEach(r=>{assert.equal(r.values.length,m.days.length,'matrix width '+tag);r.values.forEach((v,c)=>{assert(Number.isFinite(v),'matrix finite '+tag);const e=legs.reduce((t,l)=>t+lp(l,r.spot,m.days[c],0),0);assert(Math.abs(v-e)<1e-6,'matrix cell equals leg sum '+tag);});});
    assert(m.days.every((d,k)=>!k||d>=m.days[k-1]),'matrix days ascend '+tag);
  }
  assert(crossings>5,'breakeven crossings were exercised: '+crossings);
});
test('AR118 randomized chart range, expected move and what-if presets stay sane',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const chartRangePercent','      // AR37: one-tap what-if presets')+slice('      // AR37: one-tap what-if presets','      const legLabel')+';globalThis.cr=chartRangePercent;globalThis.em=expectedMoveRange;globalThis.zr=zoomRange;globalThis.wp=whatIfPresets;',ctx);
  const {cr,em,zr,wp}=ctx;let seed=777;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];let capped=0;
  for(let i=0;i<300;i++){
    const spot=+(5+rnd()*900).toFixed(2),n=1+Math.floor(rnd()*4);
    const legs=Array.from({length:n},(_,j)=>({id:'l'+j,type:pick(['Call','Put','Stock']),action:pick(['Buy','Sell']),strike:+(spot*(.3+rnd()*1.4)).toFixed(2),expiry:pick([0,1,7,30,365]),iv:pick([0,5,20,60,150,400]),price:1,contracts:1}));
    const tag=JSON.stringify({spot,legs}),opts=legs.filter(l=>l.type!=='Stock');
    const r=cr(legs,spot);assert(r>=.1&&r<=.5,'auto range in 10-50% '+r+' '+tag);if(r===.5)capped++;
    if(opts.length&&opts.every(l=>Math.abs(l.strike/spot-1)<=.3))assert(opts.every(l=>Math.abs(l.strike/spot-1)<=r),'strikes within 30% of spot are all on the chart '+tag);
    for(const z of ['auto',.05,.3,.9,5,-1,NaN,'x'])assert(Number.isFinite(zr(z,legs,spot))&&zr(z,legs,spot)>0&&zr(z,legs,spot)<=.9+1e-9,'zoom range bounded '+z+' '+tag);
    const e=em(legs,spot,pick([0,3]),pick([0,-10,10]));
    if(e){assert(Number.isFinite(e.lo)&&Number.isFinite(e.hi),'expected move finite '+tag);assert(e.lo<=spot&&e.hi>=spot,'spot inside expected move '+tag);assert(e.lo>0,'expected-move low edge stays positive '+e.lo+' '+tag);}
    const ps=wp(legs,spot);if(opts.length){assert(ps.some(q=>q.label==='Spot at expiry'),'spot preset present '+tag);ps.forEach(q=>{assert(Number.isFinite(q.price)&&q.price>0,'preset price positive '+q.label+' '+q.price+' '+tag);assert(Number.isInteger(q.days)&&q.days>=0,'preset days integer '+tag);});}else assert.deepEqual(ps,[]);
  }
  assert(capped>10,'cap exercised '+capped);
});
test('AR119 randomized file names and money text: safe, bounded, no negative zero',()=>{
  const ctx=baseContext();vm.runInContext(slice('      const formatCurrency','      /* =====')+slice('      const signedCurrency','      // Manual underlying price')+';globalThis.sf=safeFileName;globalThis.sc=signedCurrency;globalThis.fc=formatCurrency;',ctx);
  const {sf,sc,fc}=ctx;let seed=31337;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];
  const parts=['a','Z','7','.','_','-',' ','/','\\',':','*','?','"','<','>','|','\n','\u0000','\u202e','é','日','😀','CON','nul','..','  '];
  for(let i=0;i<3000;i++){
    const str=Array.from({length:Math.floor(rnd()*14)},()=>pick(parts)).join('');const f=sf(str);
    assert(/^[A-Za-z0-9._-]+$/.test(f)&&f.length>=1&&f.length<=80,'safe and bounded '+JSON.stringify(str)+' -> '+f);
    assert(!/^[._]|[._]$/.test(f)||f==='strategy','no leading/trailing dot or underscore '+JSON.stringify(f));
    assert.equal(sf(f),f,'idempotent '+JSON.stringify(str));
  }
  assert.equal(sf(null),'strategy');assert.equal(sf(undefined,'x'),'x');assert.equal(sf('日本語'),'strategy');
  for(let i=0;i<3000;i++){
    const v=pick([0,-0,1,-1,.004,-.004,.005,-.005,.0049,-.0049,rnd()*1e6,-rnd()*1e6,rnd()*.02-.01,1e9,-1e9]);const t=sc(v);
    assert(/^[+-]?\$[\d,]+\.\d{2}$|^-\$[\d,]+\.\d{2}$|^\+\$[\d,]+\.\d{2}$/.test(t)||/^\$0\.00$/.test(t),'money text shape '+v+' -> '+t);
    assert(!/^[+-]\$0\.00$/.test(t),'no signed zero '+v+' -> '+t);
    const back=Number(t.replace(/[+$,]/g,'').replace('-','-'));assert(Math.abs(back-v)<=.0051,'value preserved '+v+' -> '+t);
  }
});
test('AR120 time and IV sliders get a touch-sized grab area without a thicker track',()=>{
  assert(/@media \(max-width: 639px\), \(pointer: coarse\) \{ \.sim-range \{[^}]*padding: 12px 0;[^}]*background-clip: content-box;/.test(html),'padding and clip rule');
  for(const lab of ['aria-label="Days passed" type="range"','aria-label="IV shift in percentage points" type="range"']){const i=html.indexOf(lab);assert(i>0,lab);const line=html.slice(i,html.indexOf('/>',i));assert(/ h-1 sim-range /.test(line),'slider keeps h-1 track and has sim-range: '+lab);}
});
test('AR121 touch rule gives summaries, checkbox labels and the risk box a tap-sized height',()=>{
  const m=html.match(/@media \(max-width: 639px\), \(pointer: coarse\) \{\s*details > summary \{[^}]*padding-block: 8px;[^}]*\}\s*label:has\(> input\[type="checkbox"\]\) \{[^}]*min-height: 28px;[^}]*\}\s*input\[aria-label="Risk budget in dollars"\] \{[^}]*min-height: 32px;/);
  assert(m,'touch rule present');assert(html.includes('aria-label="Risk budget in dollars"'),'risk input still labelled');
});
test('AR122 short landscape phones get a one-row dock',()=>{
  assert(/@media \(orientation: landscape\) and \(max-height: 520px\) \{\s*nav\[aria-label="Strategy quick view"\] \{[^}]*padding-top: 4px !important;[^}]*\}\s*nav\[aria-label="Strategy quick view"\] \.dock-stats \{ display: flex;/.test(html),'landscape dock rule');
  assert(html.includes('font-mono leading-tight dock-stats"'),'dock stats class on the stats block');
});
test('AR123 landscape dock stats wrap instead of truncating on very small phones',()=>{
  assert(/\.dock-stats \{ display: flex; flex-wrap: wrap;[^}]*row-gap: 0;[^}]*\}\s*nav\[aria-label="Strategy quick view"\] \.dock-stats > div \{ flex: none; overflow: visible; text-overflow: clip; \}/.test(html),'wrap rule');
  assert(!/\.dock-stats \{[^}]*overflow: hidden/.test(html),'stats block is not clipped');
});
test('AR124 header controls wrap at tablet widths instead of overflowing',()=>{
  assert(html.includes('flex flex-col md:flex-row md:flex-wrap justify-between items-center gap-4'),'header row wraps');
  assert(html.includes('flex items-center gap-3 w-full md:w-auto md:flex-wrap md:justify-end'),'header controls wrap');
});
test('AR125 the prompt/confirm dialog is height-capped and scrolls like the other two dialogs',()=>{
  const dialogs=[...html.matchAll(/role="dialog"[^>]*?className="([^"]*)"|className="([^"]*)"[^>]*?role="dialog"/g)];
  const form=html.match(/<form ref=\{formRef\} role="dialog"[\s\S]*?className="([^"]*)">/);
  assert(form,'app dialog found');assert(/max-h-\[90vh\]/.test(form[1])&&/overflow-y-auto/.test(form[1]),'app dialog caps height and scrolls');
  const others=[...html.matchAll(/ref=\{(?:panelRef|modalRef)\} role="dialog"[^>]*?className="([^"]*)"/g)];
  assert(others.length===2&&others.every(m=>/max-h-\[90vh\]/.test(m[1])&&/overflow-y-auto/.test(m[1])),'other dialogs unchanged');
});
test('AR126 on phones under 360px wide the dock stats get their own row instead of being ellipsised',()=>{
  const m=html.match(/@media \(max-width: 359px\) \{([\s\S]*?)\n      \}/);
  assert(m,'359px dock media block exists');
  const b=m[1];
  assert(/nav\[aria-label="Strategy quick view"\] \{ flex-wrap: wrap;/.test(b),'dock wraps');
  assert(/\.dock-stats \{ flex: 1 1 100%;/.test(b),'stats take the full row');
  assert(/\.dock-stats > div \{ flex: none; overflow: visible; text-overflow: clip; \}/.test(b),'stats are not clipped');
  assert(/> button \{ flex: 1 1 0; \}/.test(b),'buttons share the second row');
});
test('AR127 the empty saved-strategies card embeds the strategy video, with a phone-sized file and no service-worker caching',()=>{
  const card=html.match(/data-testid="strategy-video-card"[\s\S]*?<\/video>/);
  assert(card,'video card exists in the empty state');
  assert(/controls preload="none" playsInline poster="media\/strategies-poster\.jpg"/.test(card[0]),'lazy, controls, poster');
  assert(/max-width: 640px[\s\S]*strategies-720\.mp4[\s\S]*strategies-1080\.mp4/.test(card[0]),'phone gets the 720p file');
  for(const f of ['strategies-1080.mp4','strategies-720.mp4','strategies-poster.jpg'])assert(fs.existsSync('outputs/media/'+f),f+' ships');
  assert(fs.statSync('outputs/media/strategies-1080.mp4').size<90e6,'under the 100 MB GitHub limit');
  assert(/\.mp4\$\/i\.test\(url\.pathname\)/.test(fs.readFileSync('outputs/sw.js','utf8')),'service worker skips video');
});
test('AR128 saved strategies keep a collapsed way to reach the strategy video',()=>{
  assert(html.includes('data-testid="strategy-video-details"'));assert(html.includes('<details data-testid="strategy-video-details"'),'collapsed by default');
  assert(!/<details data-testid="strategy-video-details"[^>]*\sopen/.test(html),'not open by default');
  const i=html.indexOf('strategy-video-details');assert(html.indexOf('preload="none"',i)>i&&html.indexOf('preload="none"',i)-i<900,'video does not preload');});

test('AR129 both strategy videos have an accessible name',()=>{
  const tags=html.match(/<video [^>]*data-testid="strategy-video[^"]*"[^>]*>/g)||[];assert.equal(tags.length,2);
  for(const t of tags)assert(t.includes('aria-label="Narrated video tour of the 17 strategy templates"'),t);});

test('AR130 randomized time-decay curve and profit-target day: finite, on-grid, and the target day really sits at the goal',()=>{
  const ctx=featureCtx();vm.runInContext(slice('      // AR30: modeled P/L if','      const TimeDecayChart')+';globalThis.pt={timeDecayCurve,profitTargetDay};',ctx);
  let seed=3030;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];let hit=0;
  for(let i=0;i<200;i++){
    const spot=20+rnd()*480,n=1+Math.floor(rnd()*4);
    const legs=Array.from({length:n},()=>({type:pick(['Call','Put','Stock']),action:pick(['Buy','Sell']),strike:Math.round(spot*(0.7+rnd()*0.6)*100)/100,price:Math.round(rnd()*2000)/100,expiry:pick([1,5,14,30,45,90,365]),iv:5+rnd()*150,contracts:1+Math.floor(rnd()*5)}));
    const c=ctx.pt.timeDecayCurve(legs,spot);if(!c)continue;
    assert(c.points.length>=2,'points '+i);assert.equal(c.points[0].day,0);
    c.points.forEach((p,k)=>{assert(Number.isFinite(p.pl),'finite pl '+i+':'+k);if(k)assert(p.day>c.points[k-1].day,'days increase');});
    assert.equal(c.points[c.points.length-1].day,c.horizon);
    const max=1000+rnd()*5000,r=ctx.pt.profitTargetDay(c,max);
    if(r){hit++;assert(r.day>=0&&r.day<=c.horizon,'day in range '+r.day);assert(Math.abs(r.goal-max/2)<1e-9);
      const lo=Math.floor(r.day),hi=Math.ceil(r.day),a=c.points.find(p=>p.day===lo),b=c.points.find(p=>p.day===hi);
      assert(c.points.every(p=>p.day>=r.day||p.pl<r.goal-1e-9),'no earlier point already reached the goal '+i);
      if(r.day===0)assert(c.points[0].pl>=r.goal-1e-9,'day 0 only when already at the goal');else if(a&&b){const lim=Math.min(a.pl,b.pl)-1e-6,top=Math.max(a.pl,b.pl)+1e-6;assert(r.goal>=lim&&r.goal<=top,'goal lies between neighbouring points '+i);}}
  }
  assert(hit>5,'some random strategies reach their target: '+hit);});

test('AR131 randomized export then import: valid saved strategies come back with the same legs and model',()=>{
  const ctx=featureCtx();let seed=4242;const rnd=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;const pick=a=>a[Math.floor(rnd()*a.length)];
  const r2=(x)=>Math.round(x*100)/100;
  for(let i=0;i<300;i++){
    const spot=r2(5+rnd()*900);
    const val={name:'S'+i,symbol:pick(['SPY','QQQ','BRK.B','^GSPC','AAPL']),timestamp:1700000000000+i,underlyingPrice:spot,underlyingIv:r2(5+rnd()*120),
      model:{rate:r2(rnd()*10)/100,dividend:r2(rnd()*5)/100,commission:r2(rnd()*2)},
      legs:Array.from({length:1+Math.floor(rnd()*6)},()=>({type:pick(['Call','Put','Stock']),action:pick(['Buy','Sell']),strike:r2(1+rnd()*900),expiry:pick([1,7,30,45,90,365]),iv:r2(5+rnd()*150),price:r2(rnd()*50),contracts:1+Math.floor(rnd()*10)}))};
    ctx.v=JSON.parse(JSON.stringify(val));const r=vm.runInContext('validateStrategyImport(v)',ctx);
    assert.equal(r.symbol,val.symbol,'symbol '+i);assert.equal(r.legs.length,val.legs.length,'leg count '+i);
    r.legs.forEach((l,k)=>{for(const key of ['type','action','strike','expiry','iv','price','contracts'])assert.equal(l[key],val.legs[k][key],key+' leg '+k+' case '+i);});
    for(const key of Object.keys(val.model))assert(Math.abs(r.model[key]-val.model[key])<1e-12,'model '+key+' case '+i);
  }});

Promise.all(pending).then(()=>{fs.writeFileSync('outputs/claude-fix-tests.json',JSON.stringify(results,null,2));
  for(const r of results)console.log(r.pass?'PASS':'FAIL',r.name,r.error||'');console.log(`${results.filter(r=>r.pass).length}/${results.length} review-fix checks passed (F1–F8, S1–S13, D1–D3)`);
  if(results.some(r=>!r.pass))process.exitCode=1;});
