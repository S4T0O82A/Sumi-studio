(() => {
  'use strict';
  let W = 1600, H = 1000, projectName = '作品';
  const $ = id => document.getElementById(id);
  // Local diagnostic sessions. Drawing continues normally while recording.
  const diag=(()=>{
    let run=null, sessions=[], raf=0, lastFrame=null, observer=null;
    let strokeMap=new WeakMap(), rawContacts=new Map();
    const now=()=>performance.now();
    const begin=()=>run ? {session:run,time:now()} : null;
    function duration(name,t) {
      if(!run || !t || t.session!==run) return;
      const ms=now()-t.time, a=run.timings[name] || (run.timings[name]={count:0,totalMs:0,maxMs:0});
      a.count++;a.totalMs+=ms;a.maxMs=Math.max(a.maxMs,ms);
    }
    function startStroke(s) {
      if(!run) return;
      const item={number:run.strokes.length+1,pointerId:s.id,type:s.type,tool,
        startMs:now()-run.startedMs,accepted:0,rejected:0,inkSegments:0,dabs:0,outcome:'active'};
      run.strokes.push(item);strokeMap.set(s,item);
    }
    function note(name,details={}) {
      if(run && run.appNotes.length<20000) run.appNotes.push({name,ms:now()-run.startedMs,...details});
    }
    function count(s,key) {const item=strokeMap.get(s);if(item) item[key]=(item[key] || 0)+1;}
    function finish(s,outcome) {
      const item=strokeMap.get(s);
      if(item){item.outcome=outcome;item.endMs=now()-run.startedMs;strokeMap.delete(s);}
    }
    function frame(t) {
      if(!run) return;
      if(lastFrame!==null) {
        const dt=t-lastFrame;
        if(run.frameIntervalsMs.length<20000) run.frameIntervalsMs.push(dt);
        else run.droppedFrames++;
      }
      lastFrame=t;raf=requestAnimationFrame(frame);
    }
    function raw(e) {
      if(!run) return;
      const onCanvas=t=>t===viewport || (t && viewport.contains(t));
      const touches=e.changedTouches ? Array.from(e.changedTouches).filter(t=>onCanvas(t.target)) : null;
      const id=e.pointerId;
      if(touches ? !touches.length : !onCanvas(e.target) && !rawContacts.has(id)) return;
      const counts=run.eventCounts;counts[e.type]=(counts[e.type] || 0)+1;
      if(e.type==='pointerdown') rawContacts.set(id,new Set());
      let samples=[];
      if(!touches && e.type==='pointermove') {
        try {samples=Array.from(e.getCoalescedEvents?.() || []);} catch {}
      }
      const pack=p=>({time:p.timeStamp ?? e.timeStamp,x:p.clientX,y:p.clientY,
        pressure:p.pressure ?? p.force ?? null,id:p.pointerId ?? p.identifier ?? id,
        pointerType:p.pointerType || e.pointerType || null,touchType:p.touchType || null});
      const parent=touches ? null : pack(e);
      const list=touches || samples;
      if(!touches && e.type==='pointermove') {
        const seen=rawContacts.get(id);
        if(seen) for(const p of (samples.length ? samples : [e])) {
          const key=[p.timeStamp,p.clientX,p.clientY,p.pressure].join('|');
          run.sampleCounts.total++;
          if(seen.has(key)) run.sampleCounts.duplicates++;
          else seen.add(key);
          if(seen.size>50000) seen.clear();
        }
      }
      if(run.events.length<16000) {
        if(list.length>64) run.droppedSamples+=list.length-64;
        run.events.push({type:e.type,receivedMs:now()-run.startedMs,parent,
          samples:list.slice(0,64).map(pack),buttons:e.buttons ?? null,
          primary:e.isPrimary ?? null,button:e.button ?? null});
      } else run.droppedEvents++;
      if(e.type==='pointerup' || e.type==='pointercancel') rawContacts.delete(id);
    }
    function start(label) {
      if(run) return;
      strokeMap=new WeakMap();rawContacts=new Map();lastFrame=null;
      run={label,startedMs:now(),events:[],strokes:[],appNotes:[],eventCounts:{},
        sampleCounts:{total:0,duplicates:0},timings:{},frameIntervalsMs:[],
        longTasksMs:[],droppedEvents:0,droppedSamples:0,droppedFrames:0};
      if(typeof PerformanceObserver!=='undefined') {
        try {
          observer=new PerformanceObserver(list=>{
            if(run) for(const entry of list.getEntries()) {
              if(entry.startTime>=run.startedMs && run.longTasksMs.length<2000)
                run.longTasksMs.push({startMs:entry.startTime-run.startedMs,durationMs:entry.duration});
            }
          });
          observer.observe({type:'longtask',buffered:false});
        } catch {observer=null;}
      }
      raf=requestAnimationFrame(frame);
    }
    function stop() {
      if(!run) return;
      run.durationMs=now()-run.startedMs;delete run.startedMs;
      sessions.push(run);run=null;cancelAnimationFrame(raf);
      if(observer){observer.disconnect();observer=null;}
      strokeMap=new WeakMap();rawContacts.clear();lastFrame=null;
    }
    function bind() {
      ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture',
       'touchstart','touchmove','touchend','touchcancel']
        .forEach(t=>window.addEventListener(t,raw,{capture:true,passive:true}));
      const dialog=$('diagnosticDialog'), button=$('inputLogBtn');
      function show(mode) {
        $('diagStartFields').hidden=mode!=='start';
        $('diagReviewFields').hidden=mode!=='review';
        $('diagStartBtn').hidden=mode==='review';
        $('diagReviewBtn').hidden=mode!=='review';
        $('diagExportBtn').hidden=!sessions.length;
        $('diagTitle').textContent=mode==='review' ? '手動計測を記録' : '入力診断';
        $('diagSummary').textContent=mode==='review'
          ? '記録したストローク開始 '+sessions.at(-1).strokes.length+' 本'
          : '計測中は描画できます。終了後に実際の本数を入力してください。';
        dialog.showModal();
      }
      button.onclick=()=>{
        if(run){stop();button.textContent='入力診断';show('review');}
        else show('start');
      };
      $('diagStartBtn').onclick=()=>{
        const label=$('diagLabel').value || '自由計測';
        dialog.close();start(label);button.textContent='計測終了';toast('計測中です');
      };
      $('diagReviewBtn').onclick=()=>{
        const last=sessions.at(-1);
        if(last) last.manual={intended:$('diagIntended').value==='' ? null : Number($('diagIntended').value),
          visible:$('diagVisible').value==='' ? null : Number($('diagVisible').value),
          notes:$('diagNotes').value};
        $('diagIntended').value='';$('diagVisible').value='';$('diagNotes').value='';
        dialog.close();toast('手動計測を記録しました');
      };
      $('diagCloseBtn').onclick=()=>dialog.close();
      $('diagExportBtn').onclick=()=>{
        const data={version:'0.12',secureContext:window.isSecureContext,
          userAgent:navigator.userAgent,notes:'Local diagnostic session',sessions};
        download(new Blob([JSON.stringify(data)],{type:'application/json'}),'sumi-diagnostics.json');
        toast('診断 JSON を保存しました');
      };
    }
    return {begin,duration,startStroke,count,finish,note,bind,active:()=>Boolean(run)};
  })();
  const stack = $('canvasStack'), list = $('layerList');
  const mask = document.createElement('canvas');
  mask.width = W; mask.height = H;
  const ink = mask.getContext('2d');
  const tail=document.createElement('canvas');
  tail.width=W; tail.height=H;
  const tailInk=tail.getContext('2d');
  let layers = [], activeId = null, tool = 'brush', stroke = null;
  let undoStack = [], redoStack = [], lastTap = null;
  let saveTimer, toastTimer, revision = 0, saving = false, saveAgain = false;
  let clipFrame=0, clipPreview=null, clipPreviewDirty=null;
  let frame = 0, autosaveBlocked = true, maskDirty=null, tailDirty=null;
  const encodedLayers = new Map();
  let projectGeneration = 0;
  const historyLimit = 40, historyBytes = 96 * 1024 * 1024;
  const makeId = () => 'layer-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const active = () => layers.find(l => l.id === activeId);
  const icons = {
    eye: '<svg viewBox="0 0 24 24"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    hidden: '<svg viewBox="0 0 24 24"><path d="m3 3 18 18M10.6 6.2A10.8 10.8 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15 15 0 0 1-3 3.5M6.2 6.3C3.8 8 2.5 12 2.5 12s3.4 6 9.5 6c1.1 0 2.1-.2 3-.5"/></svg>'
  };
  function toast(message) {
    const el = $('toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
  }
  function status(message) {
    $('saveStatus').textContent = message;
    $('retrySaveBtn').hidden = !autosaveBlocked && message !== '自動保存不可';
  }
  function makeLayer(name, options = {}, width = W, height = H) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    return { id: options.id || makeId(), pixelVersion:0, name, canvas, ctx: canvas.getContext('2d'),
      clip:options.clip === true, visible: options.visible !== false, opacity: Number.isFinite(options.opacity) ? Math.max(0, Math.min(1, options.opacity)) : 1 };
  }
  function clipBase(index) {
    for(let i=index-1;i>=0;i--) if(!layers[i].clip) return layers[i];
    return null;
  }
  function clippingKey(l,base) {
    return [l.pixelVersion,base?.id,base?.pixelVersion,base?.visible,base?.opacity].join('|');
  }
  function renderedLayer(l,index) {
    if(!l.clip) return l.canvas;
    if(!l.clipCanvas) {
      l.clipCanvas=document.createElement('canvas'); l.clipCanvas.width=W; l.clipCanvas.height=H;
    }
    const c=l.clipCanvas, ctx=c.getContext('2d'), base=clipBase(index);
    const key=clippingKey(l,base);
    if(l.clipKey===key) return c;
    ctx.clearRect(0,0,W,H);
    if(base && base.visible && base.opacity>0) {
      ctx.save(); ctx.drawImage(l.canvas,0,0);
      ctx.globalCompositeOperation='destination-in'; ctx.globalAlpha=base.opacity;
      ctx.drawImage(base.canvas,0,0); ctx.restore();
    }
    l.clipKey=key; return c;
  }
  function flushClipping() {
    clipFrame=0;
    for(let i=0;i<layers.length;i++) if(layers[i].clip) renderedLayer(layers[i],i);
  }
  function updateClips(changed,r={x:0,y:0,w:W,h:H}) {
    if(!r.w || !r.h) return;
    const {x,y,w,h}=r;
    for(let i=0;i<layers.length;i++) {
      const l=layers[i], base=clipBase(i);
      if(!l.clip || (l!==changed && base!==changed)) continue;
      if(!l.clipCanvas) {renderedLayer(l,i);continue;}
      const ctx=l.clipCanvas.getContext('2d');
      ctx.clearRect(x,y,w,h);
      if(base && base.visible && base.opacity>0) {
        ctx.save();ctx.drawImage(l.canvas,x,y,w,h,x,y,w,h);
        ctx.globalCompositeOperation='destination-in';ctx.globalAlpha=base.opacity;
        ctx.drawImage(base.canvas,x,y,w,h,x,y,w,h);ctx.restore();
      }
      l.clipKey=clippingKey(l,base);
    }
  }
  function renderCanvasLayers() {
    stack.replaceChildren();
    layers.forEach((l,i)=>{
      const c=renderedLayer(l,i);
      c.style.display=l.visible ? 'block' : 'none';
      c.style.opacity=String(l.opacity); c.style.zIndex=String(i*2);
      stack.appendChild(c);
    });
  }
  function refresh() {
    renderCanvasLayers();
    list.replaceChildren();
    [...layers].reverse().forEach(l => {
      const row = document.createElement('div');
      row.className = 'layer-row' + (l.id === activeId ? ' selected' : '');
      const eye = document.createElement('button');
      eye.className = 'visibility-btn'; eye.innerHTML = icons[l.visible ? 'eye' : 'hidden'];
      eye.title = l.visible ? '非表示にする' : '表示する'; eye.setAttribute('aria-label', eye.title);
      eye.onclick = e => { e.stopPropagation(); if (stroke) return; l.visible = !l.visible; refresh(); scheduleSave(); };
      const details=document.createElement('div'); details.className='layer-details';
      const name = document.createElement('div');
      name.className = 'layer-name'; name.textContent = l.name; name.title = 'ダブルクリックで名前変更';
      name.ondblclick = e => {
        e.stopPropagation(); if (stroke) return;
        const input = document.createElement('input'); input.className = 'layer-name-input'; input.value = l.name;
        name.replaceWith(input); input.focus(); input.select();
        input.onclick = ev => ev.stopPropagation();
        input.ondblclick = ev => ev.stopPropagation();
        input.onblur = () => { l.name = input.value.trim() || 'レイヤー'; refresh(); scheduleSave(); };
        input.onkeydown = ev => { if (ev.key === 'Enter') input.blur(); if (ev.key === 'Escape') { input.value = l.name; input.blur(); } };
      };
      row.onclick = () => {
        if (stroke || activeId === l.id) return;
        activeId = l.id; lastTap = null;
        [...list.children].forEach(r => r.classList.toggle('selected', r === row));
        updateControls(); scheduleSave();
      };
      details.appendChild(name);
      const index=layers.indexOf(l), base=clipBase(index);
      const dependents=layers.filter((item,i)=>item.clip && clipBase(i)===l).length;
      if(l.clip) {
        row.classList.add('is-clipped');
        const link=document.createElement('button'); link.className='clip-link';
        link.textContent=base ? '↳ '+base.name : '↳ 基準なし';
        link.title=base ? 'クリッピング元を選択 · '+base.name : '下に基準レイヤーが必要です';
        link.disabled=!base;
        link.onclick=e=>{
          e.stopPropagation();if(stroke || !base) return;
          activeId=base.id;refresh();scheduleSave();
        };
        details.appendChild(link);
      } else if(dependents) {
        const badge=document.createElement('span');badge.className='clip-base-label';
        badge.textContent='基準 · '+dependents;details.appendChild(badge);
        row.classList.add('is-clip-base');
      }
      row.append(eye,details); list.appendChild(row);
    });
    updateControls();
  }
  function updateControls() {
    const l = active(), i = layers.indexOf(l);
    $('layerCount').textContent = String(layers.length);
    $('layerOpacityInput').value = String(Math.round((l?.opacity ?? 1) * 100));
    $('layerOpacityValue').textContent = $('layerOpacityInput').value + '%';
    $('moveUpBtn').disabled = i < 0 || i >= layers.length - 1;
    $('moveDownBtn').disabled = i <= 0;
    $('deleteBtn').disabled = layers.length <= 1;
    $('clipBtn').disabled = !l || (!l.clip && !clipBase(i));
    $('clipBtn').setAttribute('aria-pressed',String(Boolean(l?.clip)));
    $('undoBtn').disabled = !undoStack.length; $('redoBtn').disabled = !redoStack.length;
  }
  function addLayer() {
    if (stroke) return;
    const l = makeLayer('レイヤー ' + (layers.length + 1));
    layers.splice(layers.indexOf(active()) + 1, 0, l); activeId = l.id; refresh(); scheduleSave();
  }
  function resetHistory() { undoStack = []; redoStack = []; lastTap = null; updateControls(); }
  function moveLayer(delta) {
    if (stroke) return;
    const i = layers.indexOf(active()), j = i + delta;
    if (i < 0 || j < 0 || j >= layers.length) return;
    [layers[i], layers[j]] = [layers[j], layers[i]]; refresh(); scheduleSave();
  }
  $('addLayerBtn').onclick = addLayer;
  $('moveUpBtn').onclick = () => moveLayer(1);
  $('moveDownBtn').onclick = () => moveLayer(-1);
  function actionMessage(message,info=false) {
    const dialog=$('actionDialog');
    $('actionMessage').textContent=message;
    $('actionCancel').hidden=info; $('actionOk').textContent=info?'閉じる':'実行';
    return new Promise(resolve=>{
      dialog.returnValue='';
      $('actionCancel').onclick=()=>dialog.close('cancel');
      $('actionForm').onsubmit=e=>{e.preventDefault();dialog.close('ok');};
      dialog.onclose=()=>resolve(dialog.returnValue==='ok');
      dialog.showModal();
    });
  }
  $('renameBtn').onclick=async()=>{
    if(stroke) return;
    const l=active(); if(!l) return;
    const dialog=$('renameDialog'), input=$('renameInput'); input.value=l.name;
    await new Promise(resolve=>{
      dialog.returnValue='';
      $('renameCancel').onclick=()=>dialog.close();
      $('renameForm').onsubmit=e=>{e.preventDefault();if(input.value.trim()) dialog.close('ok');};
      dialog.onclose=resolve;dialog.showModal();input.focus();input.select();
    });
    if(dialog.returnValue!=='ok') return;
    l.name=input.value.trim(); refresh(); scheduleSave();
  };
  $('clipBtn').onclick=()=>{
    if(stroke) return;
    const l=active(), i=layers.indexOf(l); if(!l || (!l.clip && !clipBase(i))) return;
    l.clip=!l.clip; refresh(); scheduleSave();
  };
  $('duplicateBtn').onclick = () => {
    if (stroke) return;
    const l = active(); if (!l) return;
    const copy = makeLayer(l.name + ' コピー', {visible:l.visible, opacity:l.opacity, clip:l.clip}); copy.ctx.drawImage(l.canvas, 0, 0);
    layers.splice(layers.indexOf(l) + 1, 0, copy); activeId = copy.id; refresh(); scheduleSave();
  };
  $('deleteBtn').onclick = async () => {
    if (stroke || layers.length <= 1) return;
    const l = active(); if (!l || !await actionMessage('「' + l.name + '」を削除しますか？')) return;
    const i = layers.indexOf(l); layers.splice(i, 1); activeId = layers[Math.min(i, layers.length - 1)].id;
    resetHistory(); refresh(); scheduleSave();
  };
  $('layerOpacityInput').oninput = e => {
    if (stroke) return;
    const l = active(); if (!l) return;
    l.opacity = Number(e.target.value) / 100;
    (l.clip ? l.clipCanvas : l.canvas).style.opacity=String(l.opacity);
    if(layers.some(x=>x.clip) && !clipFrame) clipFrame=requestAnimationFrame(flushClipping);
    $('layerOpacityValue').textContent = e.target.value + '%'; scheduleSave();
  };
  function snapshot(l) {
    const c=document.createElement('canvas'); c.width=W; c.height=H;
    c.getContext('2d').drawImage(l.canvas,0,0); return c;
  }
  function replacePixels(l,image) {
    l.ctx.clearRect(0,0,W,H); l.ctx.drawImage(image,0,0); l.pixelVersion++;
  }
  function capturePatch(l,rect={x:0,y:0,w:W,h:H},source=l.canvas) {
    const {x,y,w,h}=rect, image=document.createElement('canvas');
    image.width=w; image.height=h;
    image.getContext('2d').drawImage(source,x,y,w,h,0,0,w,h);
    return {id:l.id,image,rect};
  }
  function trimHistory(items) {
    let bytes=items.reduce((n,item)=>n+item.rect.w*item.rect.h*4,0);
    while(items.length>1 && (items.length>historyLimit || bytes>historyBytes)) {
      const old=items.shift(); bytes-=old.rect.w*old.rect.h*4;
    }
  }
  function pushHistory(patch) {
    undoStack.push(patch); trimHistory(undoStack); redoStack.length=0; updateControls();
  }
  function restore(from,to) {
    // An interrupted pointer must never leave Undo or saving locked.
    if(stroke) recoverStroke();
    if(stroke) return false;
    const item=from.pop(); if(!item) {updateControls();return false;}
    const l=layers.find(x=>x.id===item.id);
    if(!l) {updateControls();return false;}
    to.push(capturePatch(l,item.rect)); trimHistory(to);
    const {x,y,w,h}=item.rect;
    l.ctx.clearRect(x,y,w,h); l.ctx.drawImage(item.image,x,y);
    l.pixelVersion++; activeId=l.id; refresh(); scheduleSave(); return true;
  }
  $('undoBtn').onclick = () => restore(undoStack, redoStack);
  $('redoBtn').onclick = () => restore(redoStack, undoStack);
  $('clearLayerBtn').onclick = async () => {
    if (stroke) return;
    const l = active(); if (!l || !await actionMessage('選択中のレイヤーの内容を消去しますか？')) return;
    pushHistory(capturePatch(l)); l.ctx.clearRect(0, 0, W, H); l.pixelVersion++; lastTap = null; updateClips(l); scheduleSave(); toast('レイヤーを消去しました');
  };
  const viewport = $('canvasViewport');
  diag.bind();
  const view = {x:0, y:0, scale:1, angle:0, flip:1};
  const touches = new Map();
  let gesture = null, singlePan = null, mousePan = null, resumePen=null, legacyStylus=null;
  function updateView() {
    stack.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) rotate(' + view.angle + 'rad) scale(' + (view.scale*view.flip) + ',' + view.scale + ')';
    $('zoomInfo').textContent = Math.round(view.scale*100) + '%';
    $('flipBtn').setAttribute('aria-pressed', String(view.flip === -1));
  }
  function center() {
    const r = viewport.getBoundingClientRect();
    return {x:r.left+r.width/2, y:r.top+r.height/2};
  }
  function inverse(x,y,v) {
    const c=Math.cos(v.angle), s=Math.sin(v.angle);
    return {x:(c*x+s*y)/(v.scale*v.flip), y:(-s*x+c*y)/v.scale};
  }
  function forward(x,y,v) {
    const c=Math.cos(v.angle), s=Math.sin(v.angle), a=x*v.scale*v.flip, b=y*v.scale;
    return {x:c*a-s*b, y:s*a+c*b};
  }
  function geometry() {
    return {center:center(), width:stack.clientWidth, height:stack.clientHeight, view:{...view}};
  }
  function point(e,g,kind=e.pointerType) {
    const p=inverse(e.clientX-g.center.x-g.view.x,e.clientY-g.center.y-g.view.y,g.view);
    const pressure=Number.isFinite(e.pressure) ? Math.max(0,Math.min(1,e.pressure)) : 0;
    return {x:(p.x/g.width+.5)*W, y:(p.y/g.height+.5)*H,
      pressure:kind==='pen' ? pressure : 1};
  }
  function setScale(value) { view.scale=Math.max(.25,Math.min(8,value)); }
  $('zoomInBtn').onclick=()=>{ if(!stroke){setScale(view.scale*1.25);updateView();} };
  $('zoomOutBtn').onclick=()=>{ if(!stroke){setScale(view.scale/1.25);updateView();} };
  $('rotateLeftBtn').onclick=()=>{if(!stroke){view.angle-=Math.PI/12;updateView();}};
  $('rotateRightBtn').onclick=()=>{if(!stroke){view.angle+=Math.PI/12;updateView();}};
  $('flipBtn').onclick=()=>{ if(!stroke){view.flip*=-1;updateView();} };
  $('resetViewBtn').onclick=()=>{ if(!stroke){Object.assign(view,{x:0,y:0,scale:1,angle:0,flip:1});updateView();} };
  function dab(p,size,color) {
    if(p.pressure<=0) return;
    if(stroke) diag.count(stroke,'dabs');
    ink.fillStyle=color; ink.beginPath();
    ink.arc(p.x,p.y,Math.max(.125,size*p.pressure/2),0,Math.PI*2); ink.fill();
  }
  function extendBounds(s,p,pad=0) {
    const r=s.size/2+3+pad;
    s.bounds.x0=Math.min(s.bounds.x0,p.x-r); s.bounds.y0=Math.min(s.bounds.y0,p.y-r);
    s.bounds.x1=Math.max(s.bounds.x1,p.x+r); s.bounds.y1=Math.max(s.bounds.y1,p.y+r);
  }
  function strokeRect(s) {
    const b=s.bounds, x=Math.max(0,Math.floor(b.x0)), y=Math.max(0,Math.floor(b.y0));
    const right=Math.min(W,Math.ceil(b.x1)), bottom=Math.min(H,Math.ceil(b.y1));
    return {x,y,w:Math.max(0,right-x),h:Math.max(0,bottom-y)};
  }
  function curve(ctx,s,a,b,c,d) {
    const t=diag.begin();
    try {return curveImpl(ctx,s,a,b,c,d);}
    finally {diag.duration(ctx===ink ? 'inkCurve' : 'previewCurve',t);}
  }
  function curveImpl(ctx,s,a,b,c,d) {
    const len=Math.hypot(c.x-b.x,c.y-b.y);
    if(len<.01) return;
    if(ctx===ink) diag.count(s,'inkSegments');
    // Use the direction bisector at each sample. At a reversal the tangent
    // approaches zero, preventing the spline from looping back over itself.
    function control(prev,origin,next,sign) {
      const ax=origin.x-prev.x, ay=origin.y-prev.y;
      const bx=next.x-origin.x, by=next.y-origin.y;
      const al=Math.hypot(ax,ay), bl=Math.hypot(bx,by);
      if(al<.01 || bl<.01) return {...origin};
      const dx=ax/al+bx/bl, dy=ay/al+by/bl, n=Math.hypot(dx,dy);
      if(n<.01) return {...origin};
      const reach=Math.min(al,bl)*n/6;
      return {x:origin.x+sign*dx/n*reach,y:origin.y+sign*dy/n*reach};
    }
    const u=control(a,b,c,1), v=control(b,c,d,-1);
    ctx.strokeStyle=s.color; ctx.lineCap='round'; ctx.lineJoin='round';
    // Split a cubic only when pressure changes. Each piece is an exact subcurve.
    const steps=Math.max(1,Math.min(16,Math.ceil(Math.abs(c.pressure-b.pressure)*s.size/1.5)));
    const at=t=>{
      const m=1-t;
      return {x:m*m*m*b.x+3*m*m*t*u.x+3*m*t*t*v.x+t*t*t*c.x,
        y:m*m*m*b.y+3*m*m*t*u.y+3*m*t*t*v.y+t*t*t*c.y};
    };
    const derivative=t=>{
      const m=1-t;
      return {x:3*m*m*(u.x-b.x)+6*m*t*(v.x-u.x)+3*t*t*(c.x-v.x),
        y:3*m*m*(u.y-b.y)+6*m*t*(v.y-u.y)+3*t*t*(c.y-v.y)};
    };
    for(let i=0;i<steps;i++) {
      const t0=i/steps,t1=(i+1)/steps, a0=at(t0), a1=at(t1);
      const d0=derivative(t0), d1=derivative(t1), k=1/(3*steps);
      const pressure=b.pressure+(c.pressure-b.pressure)*(t0+t1)/2;
      if(pressure<=0) continue;
      ctx.lineWidth=Math.max(.25,s.size*pressure);
      ctx.beginPath();ctx.moveTo(a0.x,a0.y);
      ctx.bezierCurveTo(a0.x+d0.x*k,a0.y+d0.y*k,a1.x-d1.x*k,a1.y-d1.y*k,a1.x,a1.y);ctx.stroke();
    }
    if(ctx===ink) {extendBounds(s,u);extendBounds(s,v);extendBounds(s,c);}
  }
  function extrapolate(a,b) {
    return {x:2*b.x-a.x,y:2*b.y-a.y,pressure:b.pressure};
  }
  function sample(s,p,final=false) {
    const prev=s.raw, distance=Math.hypot(p.x-prev.x,p.y-prev.y);
    if(s.type==='pen') {
      if(p.pressure>0) {
        s.pressureSeen=true;s.maxPressure=Math.max(s.maxPressure || 0,p.pressure);
      }
      else if(!s.pressureSeen && distance>.01) {
        s.zeroSamples=(s.zeroSamples || 0)+1;
        if(s.zeroSamples>=3) p={...p,pressure:.5}; // Devices without pressure data.
      }
    }
    if(distance<.01) {
      diag.count(s,'rejected');
      if(p.pressure!==prev.pressure) {
        s.raw={...prev,pressure:p.pressure};
        s.points[s.points.length-1]=s.raw;
      }
      return;
    }
    // Keep the actual sample positions and pressure. The spline smooths the path.
    diag.count(s,'accepted');
    const q={x:p.x,y:p.y,pressure:p.pressure};
    s.points.push(q); s.raw=q; s.lastInput=performance.now(); s.hasMotion=true;
    if(s.points.length===4) {
      curve(ink,s,...s.points); s.points.shift();
    }
  }
  function clearTail() {
    if(tailDirty) {const r=tailDirty;tailInk.clearRect(r.x,r.y,r.w,r.h);tailDirty=null;}
  }
  function showTail(s) {
    if(s.eraser) return;
    clearTail();
    const [a,b,c]=s.points;
    if(c) {
      curve(tailInk,s,a,b,c,extrapolate(b,c));
      extendBounds(s,b);extendBounds(s,c);
      const pad=Math.hypot(c.x-b.x,c.y-b.y)*.5+s.size/2+4;
      tailDirty={x:Math.min(b.x,c.x)-pad,y:Math.min(b.y,c.y)-pad,
        w:Math.abs(c.x-b.x)+pad*2,h:Math.abs(c.y-b.y)+pad*2};
    }
  }
  function flushTail(s) {
    const [a,b,c]=s.points;
    if(c) curve(ink,s,a,b,c,extrapolate(b,c));
    clearTail();
  }
  function applyEraser(s) {
    if(stroke!==s) return;
    const r=strokeRect(s); if(!r.w || !r.h) return;
    const {x,y,w,h}=r, ctx=s.layer.ctx;
    ctx.clearRect(x,y,w,h); ctx.drawImage(s.before,x,y,w,h,x,y,w,h);
    ctx.save(); ctx.globalCompositeOperation='destination-out'; ctx.globalAlpha=s.alpha;
    ctx.drawImage(mask,x,y,w,h,x,y,w,h); ctx.restore();
    updateClips(s.layer,r);
  }
  function paintClipPreview(s) {
    if(!clipPreview || !s.layer.clip) return;
    const ctx=clipPreview.getContext('2d'), base=clipBase(layers.indexOf(s.layer));
    if(clipPreviewDirty) {
      const r=clipPreviewDirty;ctx.clearRect(r.x,r.y,r.w,r.h);
    }
    const r=strokeRect(s); clipPreviewDirty=r;
    if(!base || !base.visible || !base.opacity || !r.w || !r.h) return;
    const {x,y,w,h}=r;
    ctx.save();ctx.drawImage(mask,x,y,w,h,x,y,w,h);
    ctx.drawImage(tail,x,y,w,h,x,y,w,h);
    ctx.globalCompositeOperation='destination-in';ctx.globalAlpha=base.opacity;
    ctx.drawImage(base.canvas,x,y,w,h,x,y,w,h);ctx.restore();
  }
  function attachClippedPreview(s,z,opacity) {
    if(!clipPreview) clipPreview=document.createElement('canvas');
    if(clipPreview.width!==W || clipPreview.height!==H) {
      clipPreview.width=W;clipPreview.height=H;clipPreviewDirty=null;
    }
    clipPreview.style.zIndex=String(z);clipPreview.style.opacity=String(opacity);
    stack.appendChild(clipPreview);paintClipPreview(s);
  }
  function schedulePreview(s) {
    if (!frame) frame=requestAnimationFrame(()=>{
      const t=diag.begin();
      try {
      frame=0;
      if(stroke===s) {
        if(s.eraser) applyEraser(s);
        else {
          if(!s.lasso) showTail(s);
          if(s.layer.clip) paintClipPreview(s);
        }
      }
      } finally {diag.duration('previewFrame',t);}
    });
  }
  function commitMask(l,r,alpha) {
    if(!r.w || !r.h) return;
    const patch=capturePatch(l,r);
    l.ctx.save(); l.ctx.globalAlpha=alpha;
    l.ctx.drawImage(mask,r.x,r.y,r.w,r.h,r.x,r.y,r.w,r.h); l.ctx.restore();
    l.pixelVersion++; maskDirty=r; updateClips(l,r); pushHistory(patch);
  }
  let fillBusy=false, cancelFill=false;
  $('cancelFillBtn').onclick=()=>{cancelFill=true;};
  async function bucketFill(l,p,color,alpha) {
    const x=Math.floor(p.x), y=Math.floor(p.y);
    if(fillBusy || x<0 || y<0 || x>=W || y>=H) return;
    fillBusy=true;cancelFill=false;
    $('fillProgress').hidden=false;
    const workspace=document.querySelector('.workspace'), topbar=document.querySelector('.topbar');
    workspace.inert=true; topbar.inert=true; toast('塗りつぶし中…');
    try {
      const ref=composite().getContext('2d').getImageData(0,0,W,H).data;
      const out=ink.createImageData(W,H), pixels=out.data;
      const start=(y*W+x)*4, target=[ref[start],ref[start+1],ref[start+2],ref[start+3]];
      const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)), tolerance=28;
      function matches(px,py) {
        if(px<0 || py<0 || px>=W || py>=H) return false;
        const i=(py*W+px)*4;
        if(pixels[i+3]) return false;
        if(Math.abs(ref[i+3]-target[3])>tolerance) return false;
        if(ref[i+3]<8 && target[3]<8) return true;
        return Math.abs(ref[i]-target[0])<=tolerance &&
          Math.abs(ref[i+1]-target[1])<=tolerance && Math.abs(ref[i+2]-target[2])<=tolerance;
      }
      const pending=[[x,y]];
      let x0=W,y0=H,x1=0,y1=0, count=0;
      while(pending.length) {
        const [sx,sy]=pending.pop(); if(!matches(sx,sy)) continue;
        let left=sx; while(matches(left-1,sy)) left--;
        let up=false, down=false;
        for(let xx=left;matches(xx,sy);xx++) {
          const i=(sy*W+xx)*4;
          pixels[i]=rgb[0];pixels[i+1]=rgb[1];pixels[i+2]=rgb[2];pixels[i+3]=255;
          x0=Math.min(x0,xx);x1=Math.max(x1,xx);y0=Math.min(y0,sy);y1=Math.max(y1,sy);
          const above=matches(xx,sy-1), below=matches(xx,sy+1);
          if(above && !up) pending.push([xx,sy-1]);
          if(below && !down) pending.push([xx,sy+1]);
          up=above;down=below;count++;
        }
        if(count>=65536){
          if(cancelFill) break;
          count=0;await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
      if(cancelFill) {toast('塗りつぶしを取り消しました');return;}
      if(x0<W) {
        ink.putImageData(out,0,0);
        const r={x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};
        commitMask(l,r,alpha);
        if(layers.some(a=>a.clip)) renderCanvasLayers();
        scheduleSave(); toast('塗りつぶしました');
      }
    } catch {toast('塗りつぶしに失敗しました');}
    finally {fillBusy=false;$('fillProgress').hidden=true;workspace.inert=false;topbar.inert=false;}
  }
  function beginSpecial(e,l,g,p) {
    const alpha=Number($('opacityInput').value)/100, color=$('colorInput').value;
    stroke={id:e.pointerId,type:e.pointerType,startedAt:e.timeStamp,layer:l,g,raw:p,alpha,color,size:2,
      bucket:tool==='bucket',lasso:tool==='lasso',path:[p],lastInput:performance.now(),
      bounds:{x0:Infinity,y0:Infinity,x1:-Infinity,y1:-Infinity}};
    diag.startStroke(stroke);
    extendBounds(stroke,p);
    if(stroke.bucket) return;
    if(maskDirty){const r=maskDirty;ink.clearRect(r.x,r.y,r.w,r.h);maskDirty=null;}
    ink.fillStyle=color; ink.beginPath();ink.arc(p.x,p.y,1,0,Math.PI*2);ink.fill();
    mask.style.zIndex=String(layers.indexOf(l)*2+1); mask.style.opacity=String(alpha*l.opacity);
    if(l.clip) attachClippedPreview(stroke,layers.indexOf(l)*2+1,alpha*l.opacity);
    else stack.appendChild(mask);
  }
  function moveSpecial(s,p) {
    if(Math.hypot(p.x-s.raw.x,p.y-s.raw.y)<.5) return;
    if(s.bucket){
      if(Math.hypot((p.x-s.raw.x)*s.g.width/W,(p.y-s.raw.y)*s.g.height/H)*s.g.view.scale>14) s.moved=true;
      return;
    }
    ink.strokeStyle=s.color; ink.lineWidth=2; ink.lineCap='round';ink.lineJoin='round';
    ink.beginPath();ink.moveTo(s.raw.x,s.raw.y);ink.lineTo(p.x,p.y);ink.stroke();
    s.path.push(p);s.raw=p;extendBounds(s,p);s.lastInput=performance.now();
    if(s.layer.clip) schedulePreview(s);
  }
  function endSpecial(s,e) {
    if(e.type!=='pointerup'){cancelStroke();return;}
    if(s.bucket){
      diag.finish(s,s.moved ? 'moved' : 'bucket-requested');
      stroke=null;
      if(!s.moved) bucketFill(s.layer,s.raw,s.color,s.alpha);
      return;
    }
    moveSpecial(s,point(e,s.g));
    const r=strokeRect(s);
    ink.clearRect(r.x,r.y,r.w,r.h);
    if(s.path.length>=3 && r.w && r.h) {
      ink.fillStyle=s.color;ink.beginPath();ink.moveTo(s.path[0].x,s.path[0].y);
      for(const p of s.path.slice(1)) ink.lineTo(p.x,p.y);
      ink.closePath();ink.fill();commitMask(s.layer,r,s.alpha);
      scheduleSave();
    } else maskDirty=r;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    diag.finish(s,s.path.length>=3 ? 'lasso-finished' : 'empty');
    mask.remove();clipPreview?.remove();stroke=null;
  }
  function beginStroke(e) {
    if(clipFrame) {cancelAnimationFrame(clipFrame);flushClipping();}
    const l=active();
    if(!l || !l.visible || l.opacity===0){toast('表示中のレイヤーを選択してください');return;}
    if(l.clip) {
      const base=clipBase(layers.indexOf(l));
      if(!base || !base.visible || !base.opacity){toast('下のレイヤーを表示してください');return;}
    }
    const g=geometry(), p=point(e,g);
    if(!Number.isFinite(p.x)||!Number.isFinite(p.y)) return;
    if(tool==='bucket' || tool==='lasso'){beginSpecial(e,l,g,p);return;}
    if(maskDirty) {const r=maskDirty;ink.clearRect(r.x,r.y,r.w,r.h);maskDirty=null;}
    stroke={id:e.pointerId,type:e.pointerType,startedAt:e.timeStamp,sampleTime:e.timeStamp,layer:l,g,raw:p,points:[p,p],
      size:Number($('sizeInput').value),alpha:Number($('opacityInput').value)/100,
      color:$('colorInput').value,eraser:tool==='eraser',pressureSeen:p.pressure>0,maxPressure:p.pressure,
      bounds:{x0:Infinity,y0:Infinity,x1:-Infinity,y1:-Infinity},lastInput:performance.now()};
    diag.startStroke(stroke);
    if(stroke.eraser) stroke.before=snapshot(l);
    extendBounds(stroke,p);
    // Pen marks are drawn from samples; defer a stationary dab until contact ends.
    if(stroke.type!=='pen') dab(p,stroke.size,stroke.color);
    if(!stroke.eraser) {
      mask.style.zIndex=String(layers.indexOf(l)*2+1);
      mask.style.opacity=String(stroke.alpha*l.opacity);
      tail.style.zIndex=mask.style.zIndex; tail.style.opacity=mask.style.opacity;
      clearTail();
      if(l.clip) {
        attachClippedPreview(stroke,layers.indexOf(l)*2+1,stroke.alpha*l.opacity);
      } else {stack.appendChild(mask);stack.appendChild(tail);}
    } else applyEraser(stroke);
  }
  function cancelStroke() {
    if(!stroke) return;
    diag.finish(stroke,'cancelled');
    if(stroke.bucket){stroke=null;return;}
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(stroke.eraser) {replacePixels(stroke.layer,stroke.before);updateClips(stroke.layer,strokeRect(stroke));}
    maskDirty=strokeRect(stroke);
    mask.remove(); tail.remove(); clipPreview?.remove(); clearTail(); stroke=null;
  }
  function endStroke(e) {
    const t=diag.begin();
    try {return endStrokeImpl(e);}
    finally {diag.duration('finishStroke',t);}
  }
  function endStrokeImpl(e) {
    const s=stroke; if(!s || s.id!==e.pointerId) return;
    if(s.bucket || s.lasso){endSpecial(s,e);return;}
    if(e.type!=='pointerup' && (s.type==='touch' || (s.type==='pen' && !s.hasMotion))) {
      cancelStroke();return;
    }
    // Safari may cancel capture after a fast pen stroke. Keep the samples already received.
    const end=e.type==='pointerup' ? point(e,s.g,s.type) : s.raw;
    if(s.type==='pen' && !e.pressure) end.pressure=s.raw.pressure;
    if(Math.hypot(end.x-s.raw.x,end.y-s.raw.y)>.01) sample(s,end,true);
    if(s.type==='pen' && !s.hasMotion && e.type==='pointerup') {
      dab({...s.raw,pressure:s.maxPressure || .5},s.size,s.color);
    }
    if(s.type==='pen' && !s.pressureSeen && s.hasMotion && s.zeroSamples<3) {
      for(const p of s.points) p.pressure=.5;
    }
    flushTail(s);
    const rect=strokeRect(s);
    const patch=rect.w && rect.h ? capturePatch(s.layer,rect,s.eraser ? s.before : s.layer.canvas) : null;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(s.eraser) applyEraser(s);
    else {
      s.layer.ctx.save(); s.layer.ctx.globalAlpha=s.alpha;
      if(rect.w && rect.h) s.layer.ctx.drawImage(mask,rect.x,rect.y,rect.w,rect.h,rect.x,rect.y,rect.w,rect.h);
      s.layer.ctx.restore();
    }
    maskDirty=rect; mask.remove(); tail.remove(); clipPreview?.remove(); stroke=null; s.layer.pixelVersion++;
    updateClips(s.layer,rect);
    diag.finish(s,patch ? 'committed' : 'no-patch');
    if(patch) {pushHistory(patch); scheduleSave();}
  }
  function recoverStroke() {
    if(stroke) endStroke({pointerId:stroke.id,type:'interrupted',pressure:0});
  }
  function resetInput() {
    recoverStroke(); touches.clear(); gesture=null; singlePan=null; mousePan=null; resumePen=null; legacyStylus=null;
  }
  window.addEventListener('blur',resetInput);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) {resetInput(); if(!autosaveBlocked) saveLocal();}
  });
  function capture(id) { try { viewport.setPointerCapture(id); } catch {} }
  function gestureValues() {
    const [a,b]=[...touches.values()];
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,
      distance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),angle:Math.atan2(b.y-a.y,b.x-a.x)};
  }
  function beginGesture() {
    const v=gestureValues(), c=center(), base={...view};
    gesture={start:v,base,center:c,anchor:inverse(v.x-c.x-base.x,v.y-c.y-base.y,base),
      time:performance.now(),moved:Boolean(singlePan?.moved) || performance.now()-Math.min(...[...touches.values()].map(t=>t.time))>180,cancelled:false};
    singlePan=null;
  }
  function changeGesture() {
    if(!gesture || gesture.cancelled || touches.size!==2) return;
    const g=gesture, v=gestureValues(), a=g.start;
    if(Math.hypot(v.x-a.x,v.y-a.y)>10 || Math.abs(v.distance-a.distance)>12 ||
       Math.abs(Math.atan2(Math.sin(v.angle-a.angle),Math.cos(v.angle-a.angle)))>.07) g.moved=true;
    if(!g.moved) return;
    setScale(g.base.scale*v.distance/a.distance);
    view.angle=g.base.angle+Math.atan2(Math.sin(v.angle-a.angle),Math.cos(v.angle-a.angle));
    const p=forward(g.anchor.x,g.anchor.y,view);
    view.x=v.x-g.center.x-p.x; view.y=v.y-g.center.y-p.y; updateView();
  }
  function hitCanvas(e) {
    const g=geometry(), p=point(e,g);
    return Number.isFinite(p.x) && p.x>=0 && p.y>=0 && p.x<W && p.y<H;
  }
  function down(e) {
    diag.note('appDown',{id:e.pointerId,type:e.pointerType,button:e.button,buttons:e.buttons,legacy:Boolean(e.legacy)});
    if(legacyStylus!==null && !e.legacy && (e.pointerType==='pen' || e.pointerType==='touch')) return;
    resumePen=null;
    if(stroke && e.pointerType!=='touch' &&
       (stroke.id===e.pointerId || (e.pointerType==='pen' && stroke.type==='pen') ||
        performance.now()-stroke.lastInput>1800)) recoverStroke();
    if(e.pointerType==='mouse' && (e.button===1 || (e.button===0 && e.shiftKey))) {
      if(stroke) return;
      e.preventDefault(); mousePan={id:e.pointerId,x:e.clientX,y:e.clientY,baseX:view.x,baseY:view.y};
      capture(e.pointerId); return;
    }
    if(e.button!==0 || fillBusy) {
      diag.note('downIgnored',{id:e.pointerId,reason:fillBusy ? 'fillBusy' : 'button'});return;
    }
    if(e.pointerType==='pen') {
      if(stroke && stroke.type==='touch') cancelStroke();
      touches.clear(); gesture=null; singlePan=null;
    }
    if(e.pointerType==='touch') {
      if(stroke && stroke.type!=='touch') return;
      e.preventDefault();
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,time:performance.now()});
      capture(e.pointerId);
      if(touches.size===2) { cancelStroke(); beginGesture(); return; }
      if(touches.size>2) { if(gesture) gesture.cancelled=true; return; }
      if((!$('touchDrawToggle').checked && tool!=='bucket') || !hitCanvas(e)) {
        singlePan={id:e.pointerId,x:e.clientX,y:e.clientY,baseX:view.x,baseY:view.y,moved:false}; return;
      }
    }
    if(stroke || !hitCanvas(e)) {
      diag.note('downIgnored',{id:e.pointerId,reason:stroke ? 'strokeActive' : 'outsideCanvas'});return;
    }
    e.preventDefault();
    // A pen/mouse bucket is a click action, so minor tip movement cannot cancel it.
    if(tool==='bucket' && e.pointerType!=='touch') {
      const l=active(), g=geometry(), p=point(e,g);
      if(!l || !l.visible || !l.opacity) {toast('表示中のレイヤーを選択してください');return;}
      if(l.clip && (!clipBase(layers.indexOf(l))?.visible || !clipBase(layers.indexOf(l))?.opacity)) {
        toast('下のレイヤーを表示してください');return;
      }
      bucketFill(l,p,$('colorInput').value,Number($('opacityInput').value)/100);return;
    }
    beginStroke(e); if(stroke) capture(e.pointerId);
  }
  function move(e) {
    const t=diag.begin();
    try {return moveImpl(e);}
    finally {diag.duration('moveHandler',t);}
  }
  function moveImpl(e) {
    if(mousePan && mousePan.id===e.pointerId) {
      view.x=mousePan.baseX+e.clientX-mousePan.x;view.y=mousePan.baseY+e.clientY-mousePan.y;updateView();return;
    }
    if(e.pointerType==='touch' && touches.has(e.pointerId)) {
      const t=touches.get(e.pointerId); t.x=e.clientX; t.y=e.clientY;
      if(gesture){
        if(Math.hypot(t.x-t.startX,t.y-t.startY)>12) gesture.moved=true;
        e.preventDefault();changeGesture();return;
      }
      if(singlePan && singlePan.id===e.pointerId) {
        const p=singlePan, dx=e.clientX-p.x, dy=e.clientY-p.y;
        if(Math.hypot(dx,dy)>8) p.moved=true;
        if(p.moved){view.x=p.baseX+dx;view.y=p.baseY+dy;updateView();}
        return;
      }
    }
    if(!stroke && resumePen && e.pointerType==='pen' && e.pointerId===resumePen.id &&
        (e.buttons & 1) && performance.now()<resumePen.until &&
        activeId===resumePen.layer && tool===resumePen.tool && hitCanvas(e)) {
      resumePen=null;beginStroke(e);if(stroke) capture(e.pointerId);
    }
    const s=stroke; if(!s || s.id!==e.pointerId) return;
    e.preventDefault();
    if(s.bucket || s.lasso){
      s.lastInput=performance.now();
      let events=[];
      try {if(typeof e.getCoalescedEvents==='function') events=e.getCoalescedEvents();} catch {}
      for(const ev of events) moveSpecial(s,point(ev,s.g));
      moveSpecial(s,point(e,s.g));return;
    }
    let events=[];
    try { if(typeof e.getCoalescedEvents==='function') events=e.getCoalescedEvents() || []; } catch {}
    // Coalesced events are the actual samples for this dispatch. The parent
    // event may have a different position and must not be appended as a sample.
    const samples=events.length ? events : [e];
    for(const ev of samples) {
      if(ev.pointerId != null && ev.pointerId!==s.id) continue;
      if(Number.isFinite(ev.timeStamp)) {
        if(Number.isFinite(s.sampleTime) && ev.timeStamp<s.sampleTime) {
          diag.count(s,'rejected');continue;
        }
        s.sampleTime=ev.timeStamp;
      }
      if(!Number.isFinite(ev.clientX) || !Number.isFinite(ev.clientY)) continue;
      sample(s,point(ev,s.g,s.type));
    }
    schedulePreview(s);
  }
  function finish(e) {
    if(stroke?.id===e.pointerId && Number.isFinite(e.timeStamp) &&
       Number.isFinite(stroke.startedAt) && e.timeStamp<stroke.startedAt) return;
    if(e.type==='pointercancel' && stroke?.id===e.pointerId && stroke.type==='pen' &&
       !stroke.bucket && !stroke.lasso) {
      resumePen={id:e.pointerId,layer:activeId,tool,until:performance.now()+2000};
    } else if(resumePen?.id===e.pointerId) resumePen=null;
    if(mousePan && mousePan.id===e.pointerId){mousePan=null;return;}
    if(e.pointerType==='touch' && touches.has(e.pointerId)) {
      const t=touches.get(e.pointerId);
      if(gesture && Math.hypot(e.clientX-t.startX,e.clientY-t.startY)>12) gesture.moved=true;
      if(e.type!=='pointerup' && gesture) gesture.cancelled=true;
      touches.delete(e.pointerId);
      if(gesture) {
        if(touches.size===0) {
          const tap=!gesture.cancelled && !gesture.moved && performance.now()-gesture.time<300;
          gesture=null; singlePan=null;
          if(tap) restore(undoStack,redoStack);
        }
        return;
      }
      if(singlePan && singlePan.id===e.pointerId){singlePan=null;return;}
    }
    endStroke(e);
  }
  viewport.addEventListener('pointerdown',down,true);
  // Capture at window level so changes in the event target do not lose samples.
  window.addEventListener('pointermove',e=>{
    if(legacyStylus!==null && (e.pointerType==='pen' || e.pointerType==='touch')) return;
    if(stroke?.id===e.pointerId || touches.has(e.pointerId) || mousePan?.id===e.pointerId ||
       resumePen?.id===e.pointerId) move(e);
  },{passive:false,capture:true});
  ['pointerup','pointercancel'].forEach(t=>window.addEventListener(t,e=>{
    if(legacyStylus!==null && (e.pointerType==='pen' || e.pointerType==='touch')) return;
    if(stroke?.id===e.pointerId || touches.has(e.pointerId) || mousePan?.id===e.pointerId ||
       resumePen?.id===e.pointerId) finish(e);
  },true));
  // WebKit can expose Pencil as a stylus Touch. Use it only when no pen pointer
  // is already active; never draw both streams for the same contact.
  function stylusEvent(t,e,type) {
    return {legacy:true,pointerId:-1-t.identifier,pointerType:'pen',button:0,
      buttons:type==='pointerup' || type==='pointercancel' ? 0 : 1,
      clientX:t.clientX,clientY:t.clientY,pressure:t.force,timeStamp:e.timeStamp,type,
      preventDefault:()=>{if(e.cancelable) e.preventDefault();}};
  }
  window.addEventListener('touchstart',e=>{
    if(legacyStylus!==null || fillBusy) return;
    const t=Array.from(e.changedTouches).find(v=>v.touchType==='stylus' && viewport.contains(v.target));
    if(!t) return;
    // A stylus touch can accompany an already active pen pointer. Keep the
    // original stream for the entire contact, regardless of its duration.
    if(stroke?.type==='pen') return;
    legacyStylus=t.identifier;
    down(stylusEvent(t,e,'pointerdown'));
  },{passive:false,capture:true});
  window.addEventListener('touchmove',e=>{
    if(legacyStylus===null) return;
    const t=Array.from(e.changedTouches).find(v=>v.identifier===legacyStylus);
    if(t) {const p=stylusEvent(t,e,'pointermove');p.preventDefault();move(p);}
  },{passive:false,capture:true});
  ['touchend','touchcancel'].forEach(type=>window.addEventListener(type,e=>{
    if(legacyStylus===null) return;
    const t=Array.from(e.changedTouches).find(v=>v.identifier===legacyStylus);
    if(!t) return;
    const p=stylusEvent(t,e,type==='touchend'?'pointerup':'pointercancel');
    p.preventDefault();finish(p);legacyStylus=null;resumePen=null;
  },{passive:false,capture:true}));
  viewport.addEventListener('contextmenu',e=>e.preventDefault());
  updateView();
  const defaults={brush:{size:8,opacity:100},eraser:{size:24,opacity:100},
    bucket:{size:8,opacity:100},lasso:{size:8,opacity:100}};
  const toolSettings=JSON.parse(JSON.stringify(defaults));
  try {
    const saved=JSON.parse(localStorage.getItem('sumi-tool-settings') || '{}');
    for(const key of Object.keys(defaults)) {
      const v=saved[key];
      if(v) {
        if(Number.isFinite(v.size)) toolSettings[key].size=Math.max(1,Math.min(100,Math.round(v.size)));
        if(Number.isFinite(v.opacity)) toolSettings[key].opacity=Math.max(1,Math.min(100,Math.round(v.opacity)));
      }
    }
  } catch {}
  function rememberTools() {
    try {localStorage.setItem('sumi-tool-settings',JSON.stringify(toolSettings));} catch {}
  }
  function showToolSettings() {
    const settings=toolSettings[tool];
    $('sizeInput').value=String(settings.size); $('opacityInput').value=String(settings.opacity);
    $('sizeValue').textContent=settings.size+' px'; $('opacityValue').textContent=settings.opacity+'%';
    const noSize=tool==='bucket' || tool==='lasso';
    $('sizeInput').closest('.vertical-control').classList.toggle('is-hidden',noSize);
  }
  document.querySelectorAll('[data-tool]').forEach(btn=>btn.onclick=()=>{
    if(stroke || fillBusy) return;
    tool=btn.dataset.tool;
    document.querySelectorAll('[data-tool]').forEach(b=>{
      b.classList.toggle('active',b===btn);b.setAttribute('aria-pressed',String(b===btn));
    });
    showToolSettings();
  });
  try { $('touchDrawToggle').checked = localStorage.getItem('sumi-touch-draw') === '1'; } catch {}
  $('touchDrawToggle').onchange = () => {
    try { localStorage.setItem('sumi-touch-draw', $('touchDrawToggle').checked ? '1' : '0'); } catch {}
  };
  $('sizeInput').oninput=e=>{
    toolSettings[tool].size=Number(e.target.value); $('sizeValue').textContent=e.target.value+' px'; rememberTools();
  };
  $('opacityInput').oninput=e=>{
    toolSettings[tool].opacity=Number(e.target.value); $('opacityValue').textContent=e.target.value+'%'; rememberTools();
  };
  showToolSettings();
  document.addEventListener('keydown', e => {
    if (['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault(); if (e.shiftKey) restore(redoStack, undoStack); else restore(undoStack, redoStack);
    }
  });
  function composite() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    layers.forEach((l,i)=>{if(l.visible){ctx.globalAlpha=l.opacity;ctx.drawImage(renderedLayer(l,i),0,0);}});
    return c;
  }
  $('exportBtn').onclick=async()=>{
    if(stroke) return;
    const name=await askName('png'); if(!name) return;
    try {
      const blob=await timed(canvasBlob(composite()),15000);
      download(blob,name+'.png'); toast('PNGを書き出しました');
    } catch { toast('PNG書き出しに失敗しました'); }
  };
  function download(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function canvasBlob(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(Error('PNG')), 'image/png'));
  }
  function dataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob);
    });
  }
  function metadata() {
    return {format:'sumi-studio', version:8, width:W, height:H, name:projectName, activeId,
      layers:layers.map(l => ({id:l.id, name:l.name, visible:l.visible, opacity:l.opacity, clip:l.clip}))};
  }
  async function makeProject(asFile) {
    const data=await autosaveData();
    if(asFile) {
      for(const l of data.layers) {await yieldUI(); l.image=await dataUrl(l.image);}
    }
    return data;
  }
  function decodeImage(source) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = source instanceof Blob ? URL.createObjectURL(source) : null;
      const timer=setTimeout(()=>{clean();reject(Error('画像の読み込みがタイムアウトしました'));},15000);
      const clean = () => { clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
      img.onload = () => { clean(); resolve(img); };
      img.onerror = () => { clean(); reject(Error('画像を読み込めません')); };
      img.src = url || source;
    });
  }
  function validSize(w,h) {
    return Number.isInteger(w) && Number.isInteger(h) && w>=128 && h>=128 &&
      w<=4096 && h<=4096 && w*h<=12000000;
  }
  function setDimensions(w,h) {
    W=w; H=h; mask.width=w; mask.height=h; tail.width=w; tail.height=h; maskDirty=null; tailDirty=null;
    stack.style.setProperty('--ratio', String(w/h));
    $('canvasInfo').textContent=w+' × '+h+' px';
  }
  async function prepareProject(data) {
    const w=data?.width ?? 1600, h=data?.height ?? 1000;
    if (!data || data.format!=='sumi-studio' || !validSize(w,h) ||
        !Array.isArray(data.layers) || !data.layers.length) throw Error('形式が異なります');
    const prepared=[];
    // Decode one layer at a time to limit peak memory on iPad.
    for(const item of data.layers) {
      if(!item || !item.image) throw Error('画像がありません');
      const img=await decodeImage(item.image);
      const l=makeLayer(String(item.name || 'レイヤー'),item,w,h);
      l.ctx.drawImage(img,0,0,w,h); prepared.push(l);
    }
    return {layers:prepared,activeId:data.activeId,width:w,height:h,name:data.name || '作品',
      cached:data.layers.map(item=>item.image instanceof Blob ? item.image : null)};
  }
  function installProject(p) {
    if(stroke) throw Error('描画中です');
    setDimensions(p.width,p.height); projectName=p.name || '作品';
    layers=p.layers; encodedLayers.clear(); projectGeneration++;
    p.cached?.forEach((blob,i)=>{if(blob) encodedLayers.set(layers[i].id,{version:0,blob});});
    activeId=layers.some(l=>l.id===p.activeId) ? p.activeId : layers[layers.length-1].id;
    resetHistory(); refresh();
    Object.assign(view,{x:0,y:0,scale:1,angle:0,flip:1}); updateView();
  }
  function askName(extension) {
    const dialog=$('nameDialog'), input=$('fileNameInput');
    $('nameHeading').textContent=extension==='png' ? 'PNG書き出し' : 'プロジェクト保存';
    input.value=projectName;
    return new Promise(resolve=>{
      let result=null;
      $('nameForm').onsubmit=e=>{
        e.preventDefault();
        let name=input.value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_')
          .replace(/\.(png|sumi)$/i,'').trim();
        if(!name){input.focus();return;}
        result=name; dialog.close();
      };
      $('cancelNameBtn').onclick=()=>dialog.close();
      dialog.onclose=()=>resolve(result);
      dialog.showModal(); input.focus(); input.select();
    });
  }
  $('saveProjectBtn').onclick=async()=>{
    if(stroke) return;
    const name=await askName('sumi'); if(!name) return;
    const generation=projectGeneration;
    try {
      const data=await makeProject(true); data.name=name;
      download(new Blob([JSON.stringify(data)],{type:'application/json'}),name+'.sumi');
      if(generation===projectGeneration) {projectName=name; scheduleSave();} toast('プロジェクトを保存しました');
    } catch { toast('保存に失敗しました'); }
  };
  $('loadProjectBtn').onclick = () => $('projectFile').click();
  $('projectFile').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file || stroke) return;
    if (!await actionMessage('現在の作品を読み込む作品に置き換えますか？')) return;
    const workspace = document.querySelector('.workspace');
    const topbar = document.querySelector('.topbar'); workspace.inert = true; topbar.inert = true;
    try { const p = await prepareProject(JSON.parse(await file.text())); if(!p.name || p.name==='作品') p.name=file.name.replace(/\.sumi$/i,'') || '作品'; installProject(p); autosaveBlocked = false; scheduleSave(); toast('プロジェクトを読み込みました'); }
    catch { toast('読み込みに失敗しました。現在の作品は保持されています'); }
    finally { workspace.inert = false; topbar.inert = false; }
  };
  function timed(promise, ms, onTimeout=()=>{}) {
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{onTimeout();reject(Error('応答がありません'));},ms);
      promise.then(v=>{clearTimeout(timer);resolve(v);},e=>{clearTimeout(timer);reject(e);});
    });
  }
  function openDb() {
    return new Promise((resolve,reject)=>{
      let finished=false;
      const req=indexedDB.open('SumiStudioDB',1);
      const fail=()=>{if(!finished){finished=true;clearTimeout(timer);reject(Error('保存先を開けません'));}};
      const timer=setTimeout(fail,4000);
      req.onupgradeneeded=()=>req.result.createObjectStore('projects');
      req.onblocked=fail; req.onerror=fail;
      req.onsuccess=()=>{
        if(finished){req.result.close();return;}
        finished=true;clearTimeout(timer);resolve(req.result);
      };
    });
  }
  function transactionDone(tx) {
    const done=new Promise((resolve,reject)=>{
      tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error || Error('保存失敗'));
      tx.onabort=()=>reject(tx.error || Error('保存中止'));
    });
    return timed(done,6000,()=>{try{tx.abort();}catch{}});
  }
  const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,16));
  async function autosaveData() {
    const data=metadata(), generation=projectGeneration;
    // Copy changed layers before yielding so the saved project has one consistent state.
    const changed=[];
    layers.forEach((l,i)=>{
      const cached=encodedLayers.get(l.id);
      if(cached && cached.version===l.pixelVersion) data.layers[i].image=cached.blob;
      else changed.push({id:l.id,version:l.pixelVersion,index:i,canvas:snapshot(l)});
    });
    for(const item of changed) {
      await yieldUI();
      // The snapshot is independent of ongoing strokes.
      const blob=await timed(canvasBlob(item.canvas),15000);
      data.layers[item.index].image=blob;
      if(generation===projectGeneration) encodedLayers.set(item.id,{version:item.version,blob});
    }
    const ids=new Set(layers.map(l=>l.id));
    for(const id of encodedLayers.keys()) if(!ids.has(id)) encodedLayers.delete(id);
    return data;
  }
  async function saveLocal() {
    const t=diag.begin();
    try {return await saveLocalImpl();}
    finally {diag.duration('autosaveWall',t);}
  }
  async function saveLocalImpl() {
    if(autosaveBlocked) return;
    // Never terminate a live contact just to save. The next stroke or blur recovers a lost contact.
    if(stroke){clearTimeout(saveTimer);saveTimer=setTimeout(saveLocal,1000);return;}
    if(saving){saveAgain=true;return;}
    saving=true; const rev=revision, generation=projectGeneration; let db;
    try {
      const data=await autosaveData();
      db=await openDb();
      if(generation!==projectGeneration) return;
      const tx=db.transaction('projects','readwrite');
      tx.objectStore('projects').put(data,'autosave');
      await transactionDone(tx);
      if(rev===revision) status('自動保存済み');
    } catch { status('自動保存不可'); }
    finally {
      if(db) db.close();
      saving=false;
      if(saveAgain || rev!==revision){saveAgain=false;clearTimeout(saveTimer);saveTimer=setTimeout(saveLocal,1200);}
    }
  }
  function scheduleSave() {
    if(autosaveBlocked){status('自動保存停止・ファイル保存を使用');return;}
    revision++; status('変更あり');clearTimeout(saveTimer);saveTimer=setTimeout(saveLocal,1600);
  }
  async function readRecord(key) {
    const db=await openDb();
    try {
      const req=db.transaction('projects','readonly').objectStore('projects').get(key);
      return await timed(new Promise((resolve,reject)=>{
        req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
      }),5000);
    } finally { db.close(); }
  }
  async function writeRecord(key,data) {
    const db=await openDb();
    try {
      const tx=db.transaction('projects','readwrite');
      tx.objectStore('projects').put(data,key);
      await transactionDone(tx);
    } finally { db.close(); }
  }
  let switching=false;
  const newDialog=$('newDialog');
  $('newProjectBtn').onclick=()=>{
    if(stroke || switching) return;
    $('newError').textContent=''; newDialog.showModal();
  };
  $('cancelNewBtn').onclick=()=>{if(!switching) newDialog.close();};
  newDialog.addEventListener('cancel',e=>{if(switching) e.preventDefault();});
  $('presetInput').onchange=e=>{
    if(e.target.value==='custom') {$('widthInput').focus();return;}
    const [w,h]=e.target.value.split('x');
    $('widthInput').value=w; $('heightInput').value=h;
  };
  for(const id of ['widthInput','heightInput']) $(id).oninput=()=>{$('presetInput').value='custom';};
  async function savePrevious() {
    const data=await autosaveData();
    await writeRecord('previous-project',data);
  }
  function switchingState(value) {
    switching=value;
    $('createBtn').disabled=value; $('previousBtn').disabled=value; $('cancelNewBtn').disabled=value;
  }
  $('newForm').onsubmit=async e=>{
    e.preventDefault(); if(switching || stroke) return;
    const w=Number($('widthInput').value), h=Number($('heightInput').value);
    if(!validSize(w,h)) {$('newError').textContent='各辺128〜4096 px、合計1200万画素以内にしてください。';return;}
    if(autosaveBlocked && !await actionMessage('未復元の自動保存データが上書きされる可能性があります。続けますか？')) return;
    switchingState(true); $('newError').textContent='前の作品を保存中…';
    try {
      try { await savePrevious(); }
      catch {
        if(!await actionMessage('前の作品を端末内に退避できませんでした。現在の作品を失う可能性があります。切り替えますか？')) return;
      }
      const l=makeLayer('レイヤー 1',{},w,h);
      installProject({layers:[l],activeId:l.id,width:w,height:h,name:'作品'});
      autosaveBlocked=false; scheduleSave(); newDialog.close(); toast('新規プロジェクトを作成しました');
    } catch { $('newError').textContent='作成できませんでした。解像度を下げてください。'; }
    finally { switchingState(false); }
  };
  $('previousBtn').onclick=async()=>{
    if(switching || stroke) return;
    switchingState(true); $('newError').textContent='読み込み中…';
    try {
      const data=await readRecord('previous-project');
      if(!data){$('newError').textContent='退避した作品はありません。';return;}
      const p=await prepareProject(data);
      if(!await actionMessage('現在の作品と退避した作品を入れ替えますか？')) return;
      await savePrevious();
      installProject(p); autosaveBlocked=false; scheduleSave(); newDialog.close();
      toast('前の作品を復元しました');
    } catch { $('newError').textContent='復元できませんでした。現在の作品は保持されています。'; }
    finally { switchingState(false); }
  };
  $('fullscreenBtn').onclick=async()=>{
    try {
      if(document.fullscreenElement || document.webkitFullscreenElement) {
        const exit=document.exitFullscreen || document.webkitExitFullscreen;
        if(!exit) throw Error();
        await exit.call(document);
      } else {
        const root=document.documentElement, enter=root.requestFullscreen || root.webkitRequestFullscreen;
        if(!enter) throw Error();
        await enter.call(root);
      }
    } catch {
      await actionMessage('このブラウザでは全画面表示を切り替えられません。Safari の共有メニューから「ホーム画面に追加」を選び、追加したアイコンから開いてください。',true);
    }
  };
  function fullscreenState() {
    const on=Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    $('fullscreenBtn').setAttribute('aria-pressed',String(on));
    $('fullscreenBtn').title=on?'全画面を終了':'全画面表示';
  }
  document.addEventListener('fullscreenchange',fullscreenState);
  document.addEventListener('webkitfullscreenchange',fullscreenState);
  $('retrySaveBtn').onclick=async()=>{
    if(!await actionMessage('現在の作品で自動保存データを上書きして再開しますか？')) return;
    let db;
    try { db=await openDb(); autosaveBlocked=false; scheduleSave(); }
    catch { status('自動保存不可'); }
    finally { if(db) db.close(); }
  };
  async function init() {
    const workspace = document.querySelector('.workspace');
    const topbar = document.querySelector('.topbar'); workspace.inert = true; topbar.inert = true;
    let db, foundData = false;
    try {
      db = await openDb();
      const tx = db.transaction('projects','readonly'), req = tx.objectStore('projects').get('autosave');
      const data = await timed(new Promise((resolve,reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }),5000);
      foundData = Boolean(data);
      if (data) { installProject(await prepareProject(data)); autosaveBlocked=false; status('前回の作品を復元'); }
      else { layers = [makeLayer('レイヤー 1')]; activeId = layers[0].id; refresh(); autosaveBlocked=false; status('準備完了'); }
    } catch {
      autosaveBlocked = true;
      layers = [makeLayer('レイヤー 1')]; activeId = layers[0].id; refresh();
      status(foundData ? '復元失敗・自動保存停止' : '自動保存不可');
    } finally { if (db) db.close(); workspace.inert = false; topbar.inert = false; }
    $('canvasInfo').textContent = W + ' × ' + H + ' px';
  }
  init();
})();
