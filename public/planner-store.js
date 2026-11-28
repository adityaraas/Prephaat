const PlannerStore = (() => {
  const empty = () => ({exam:'',hours:null,settingsExists:false,blocks:[],checks:{}});
  let database, account='', record, opening, flight, retryTimer, failure='', blocked='', busy=false, initialized=false;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('crack-ias-planner-sync') : null;
  function db() {
    if (!database) database = new Promise((resolve,reject) => {
      const request=indexedDB.open('crack-ias-planner-sync',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('accounts',{keyPath:'id'});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(Error('Offline storage is unavailable. Changes cannot be safely queued.'));
      request.onblocked=()=>reject(Error('Close older planner tabs, then reload to enable offline storage.'));
    });
    return database;
  }
  async function update(change, owner=account) {
    const connection=await db();
    const result=await new Promise((resolve,reject) => {
      const tx=connection.transaction('accounts','readwrite'), store=tx.objectStore('accounts');let value;
      const request=store.get(owner);
      request.onsuccess=()=>{
        try {
          value=request.result||{id:owner,clientId:crypto.randomUUID(),snapshot:empty(),queue:[],migrationDone:false,legacyKeys:[],warning:''};
          change(value);store.put(value);
        } catch(error) { tx.abort();reject(error); }
      };
      tx.oncomplete=()=>resolve(value);
      tx.onerror=()=>reject(Error('Could not keep the change in the offline queue. Please retry.'));
      tx.onabort=()=>reject(Error('Could not keep the change in the offline queue. Please retry.'));
    });
    if(owner===account) { record=result;emit(); }
    channel?.postMessage({account:owner});return result;
  }
  async function read(owner=account) {
    const connection=await db();
    return new Promise((resolve,reject)=>{
      const tx=connection.transaction('accounts'),request=tx.objectStore('accounts').get(owner);
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
  }
  function check(state,date,task,done) {
    const selected=new Set(state.checks[date]||[]);done?selected.add(task):selected.delete(task);
    state.checks[date]=[...selected].sort();
    for(const block of state.blocks) if(block.date===date&&block.task===task) block.done=done;
  }
  function apply(state,operation) {
    const d=operation.data, id=operation.path.split('/')[4];
    if(operation.path.endsWith('/migrate')) {
      if(!state.settingsExists&&d.hasSettings) { state.exam=d.plan.exam;state.hours=d.plan.hours;state.settingsExists=true; }
      for(const [date,items] of Object.entries(d.checks)) if(!Object.hasOwn(state.checks,date)) state.checks[date]=items;
      for(const block of d.plan.blocks) if(!state.blocks.some(b=>b.id===block.id)) state.blocks.push({...block});
      for(const block of state.blocks) if(block.task!==null) block.done=(state.checks[block.date]||[]).includes(block.task);
    } else if(operation.path.endsWith('/settings')) { Object.assign(state,d);state.settingsExists=true; }
    else if(operation.path.endsWith('/checklist')) check(state,d.date,d.task,d.done);
    else if(operation.method==='POST') {
      if(!state.blocks.some(b=>b.id===d.id)) state.blocks.push({...d,done:d.task===null?d.done:(state.checks[d.date]||[]).includes(d.task)});
    } else if(operation.method==='DELETE') state.blocks=state.blocks.filter(b=>b.id!==id);
    else {
      const block=state.blocks.find(b=>b.id===id);if(!block)return;
      if(operation.path.endsWith('/complete')) {
        if(block.task===null) block.done=d.done;else check(state,block.date,block.task,d.done);
      } else { Object.assign(block,d);if(block.task!==null) block.done=(state.checks[block.date]||[]).includes(block.task); }
    }
  }
  function snapshot() {
    const state=structuredClone(record?.snapshot||empty());
    for(const operation of record?.queue||[]) apply(state,operation);
    return state;
  }
  function status() {
    const queued=record?.queue.length||0;
    const message=failure ? `${failure} ${queued?queued+' change(s) remain queued on this device.':'Changes will be queued until the connection is restored.'}` : busy ? 'Syncing your plan…' : queued ? `${queued} change(s) queued; retrying automatically.` : 'Saved to your account. Available across devices.';
    return {message:message+(record?.warning?' '+record.warning:''),error:!!failure,queued,blocked:!!blocked,busy};
  }
  function emit() { window.dispatchEvent(new CustomEvent('planner-store-change',{detail:{account,data:snapshot(),status:status()}})); }
  function validDate(value) {
    return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>='1900-01-01'&&value<='2200-12-31'&&!Number.isNaN(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
  }
  function legacy(owner) {
    const plan={exam:'',hours:null,blocks:[]},checks={},keys=[];let hasSettings=false,warning='';
    try {
      const key=`crack-ias-planner-${owner}-v1`,raw=localStorage.getItem(key);
      if(raw) {
        try {
          const value=JSON.parse(raw);let invalid=false;
          if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
          if(value.exam&&!validDate(value.exam)||value.hours!=null&&(typeof value.hours!=='number'||value.hours<0.25||value.hours>16))invalid=true;
          plan.exam=validDate(value.exam)?value.exam:'';plan.hours=typeof value.hours==='number'&&value.hours>=0.25&&value.hours<=16?value.hours:null;hasSettings=true;
          for(const b of Array.isArray(value.blocks)?value.blocks:[]) {
            if(!b||typeof b.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(b.id)||!validDate(b.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)||!Number.isInteger(b.minutes)||b.minutes<5||b.minutes>480||Number(b.time.slice(0,2))*60+Number(b.time.slice(3))+b.minutes>1440||!['study','revision'].includes(b.type)||typeof b.title!=='string'||!b.title.trim()||b.title.length>200||!(b.task===null||Number.isInteger(b.task)&&b.task>=0&&b.task<4)) {invalid=true;continue;}
            if(plan.blocks.some(item=>item.id===b.id)){invalid=true;continue;}
            plan.blocks.push({id:b.id,date:b.date,time:b.time,minutes:b.minutes,type:b.type,title:b.title,subject:typeof b.subject==='string'&&/^[a-z][a-z0-9-]{0,39}$/.test(b.subject)?b.subject:null,materialId:typeof b.materialId==='string'&&b.materialId.length<=500?b.materialId:null,task:b.task,done:!!b.done});
          }
          if(invalid) warning='Some old entries were invalid; their original browser copy has been kept.';else keys.push(key);
        } catch { warning='The old browser plan could not be read; its original copy has been kept.'; }
      }
      for(let index=0;index<localStorage.length;index++) {
        const key=localStorage.key(index),prefix=`crack-ias-today-${owner}-`;
        if(!key?.startsWith(prefix)||!validDate(key.slice(prefix.length)))continue;
        try { const items=JSON.parse(localStorage.getItem(key));if(!Array.isArray(items)||items.some(n=>!Number.isInteger(n)||n<0||n>3))throw Error();checks[key.slice(prefix.length)]=[...new Set(items)];keys.push(key); }
        catch { warning='Some old checklist data could not be read; its browser copy has been kept.'; }
      }
    } catch { warning='Could not read the old browser data. Its original copy has been kept.'; }
    return {plan,checks,keys,hasSettings,warning};
  }
  async function open(user) {
    const owner=String(user?.id??user??'');if(!/^\d+$/.test(owner))throw Error('Sign in to use your planner.');
    if(account===owner&&opening)return opening;
    account=owner;failure='';blocked='';record=undefined;initialized=false;
    opening=(async()=>{
      await update(()=>{},owner);
      if(!record.migrationDone&&!record.queue.some(op=>op.path.endsWith('/migrate'))) {
        const imported=legacy(owner);
        await update(r=>{
          if(r.migrationDone||r.queue.some(op=>op.path.endsWith('/migrate')))return;
          r.warning=imported.warning;r.legacyKeys=imported.keys;
          r.queue.unshift({id:crypto.randomUUID(),method:'POST',path:'/api/planner/migrate',data:{clientId:r.clientId,plan:imported.plan,checks:imported.checks,hasSettings:imported.hasSettings}});
        },owner);
      }
      initialized=true;emit();void sync();return snapshot();
    })();
    try{return await opening;}catch(error){opening=null;failure=error.message;emit();throw error;}
  }
  async function enqueue(method,path,data) {
    if(!record)throw Error('Wait for your planner to load.');
    try {
      await update(r=>r.queue.push({id:crypto.randomUUID(),method,path,data:structuredClone(data)}));
      void sync();return snapshot();
    } catch(error) { failure=error.message;emit();throw error; }
  }
  async function request(owner,path,options={}) {
    const response=await fetch(path,{...options,headers:{'Content-Type':'application/json','X-Planner-Account':owner},cache:'no-store',signal:AbortSignal.timeout(15000)});
    const body=await response.json().catch(()=>({error:'The server returned an unreadable response.'}));
    if(!response.ok) { const error=Error(response.status===401?'Sign in again to sync your queued changes.':body.error||'Planner could not sync.');error.status=response.status;throw error; }
    return body;
  }
  async function runSync(owner) {
    if(owner!==account)return;
    busy=true;failure='';blocked='';emit();
    try {
      const fresh=await request(owner,'/api/planner');
      await update(r=>{r.snapshot=fresh;},owner);
      for(let index=0;index<200;index++) {
        const current=await read(owner),operation=current.queue[0];if(!operation)break;
        try { await request(owner,operation.path,{method:operation.method,body:JSON.stringify({operationId:operation.id,data:operation.data})}); }
        catch(error) { if(error.status>=400&&error.status<500)blocked=operation.id;throw error; }
        let cleanup=[];
        await update(r=>{
          if(r.queue.some(op=>op.id===operation.id)) {apply(r.snapshot,operation);r.queue=r.queue.filter(op=>op.id!==operation.id);}
          if(operation.path.endsWith('/migrate')) {r.migrationDone=true;cleanup=r.legacyKeys;r.legacyKeys=[];}
        },owner);
        for(const key of cleanup)try{localStorage.removeItem(key);}catch{}
      }
      const canonical=await request(owner,'/api/planner');await update(r=>{r.snapshot=canonical;},owner);
    } catch(error) {
      failure=error.status?error.message:'Cannot reach the server. Retrying automatically.';
    } finally {
      busy=false;emit();clearTimeout(retryTimer);
      if(failure||record?.queue.length)retryTimer=setTimeout(()=>void sync(),15000);
    }
  }
  function sync() {
    if(!record||!initialized)return Promise.resolve();if(flight)return flight;
    const owner=account;
    const run=()=>runSync(owner);
    flight=(navigator.locks?navigator.locks.request('crack-ias-planner:'+owner,run):run()).finally(()=>{flight=null;});
    return flight;
  }
  async function discardBlocked() {
    if(!blocked)return;const id=blocked;
    await update(r=>{r.queue=r.queue.filter(op=>op.id!==id);});blocked='';failure='';void sync();
  }
  channel?.addEventListener('message',async event=>{if(event.data?.account===account){const owner=account,value=await read(owner);if(owner===account&&value){record=value;emit();}}});
  window.addEventListener('online',()=>void sync());window.addEventListener('focus',()=>void sync());
  setInterval(()=>{if(!document.hidden)void sync();},30000);
  return {
    open,snapshot,status,sync,discardBlocked,isReady:()=>initialized,
    saveSettings:data=>enqueue('PATCH','/api/planner/settings',data),
    createBlock:data=>enqueue('POST','/api/planner/blocks',data),
    updateBlock:(id,data)=>enqueue('PATCH','/api/planner/blocks/'+encodeURIComponent(id),data),
    deleteBlock:id=>enqueue('DELETE','/api/planner/blocks/'+encodeURIComponent(id),{}),
    completeBlock:(id,done)=>enqueue('PUT','/api/planner/blocks/'+encodeURIComponent(id)+'/complete',{done}),
    setCheck:(date,task,done)=>enqueue('PUT','/api/planner/checklist',{date,task,done})
  };
})();
