var V=[],U=[],F=[],busy=false,totalCount=0,sid=null,resultsIndex=0;
var API_BASE=window.location.hostname.endsWith('vercel.app')?'':(window.location.hostname==='strongshuai.github.io'?'https://proxy-checker-nu.vercel.app':window.location.origin);
var isRemote=window.location.hostname.endsWith('vercel.app')||window.location.hostname==='strongshuai.github.io';
var proxyInput=document.getElementById("proxyInput");
var checkBtn=document.getElementById("checkBtn");
var stopBtn=document.getElementById("stopBtn");
var prog=document.getElementById("progress");
var progBar=document.getElementById("progressBar");
var validList=document.getElementById("validList");
var failList=document.getElementById("failList");
var vCount=document.getElementById("vCount");
var fCount=document.getElementById("fCount");
var sTotal=document.getElementById("sTotal");
var sValid=document.getElementById("sValid");
var sUnstable=document.getElementById("sUnstable");
var sInvalid=document.getElementById("sInvalid");
var sRate=document.getElementById("sRate");
var sCfBypass=document.getElementById("sCfBypass");
var sApiReachable=document.getElementById("sApiReachable");
var statusText=document.getElementById("statusText");
var proxyCountBadge=document.getElementById("proxyCountBadge");
var TARGET_PROFILE_KEY='proxy_checker_target_profile';
var ACTIVE_SESSION_KEY='proxy_checker_active_session';
var AUTH_TOKEN_KEY='proxy_checker_auth_token';
var authRequired=false;
var authenticated=false;
var workspaceReady=false;
var initializedWorkspace=null;
var serverWorkspaceToken='';
var autoModeAvailable=false;
var autoStatusTimer=null;
var autoStatusCache=null;
var autoResultsIndex=0;
var autoSessionId='';
var autoResultsTotal=0,autoResultsTimer=null,autoPageRequest=null,autoPageGeneration=0;
var autoSummaryLoading=false,autoSummaryEpoch=0,workspaceEpoch=0;
var autoRunResultKeys={};
var autoStopRequestedSession='';
var autoStopRepoPromptSession='';
var autoRepoRefreshSession='';
var autoLastRunning=false;
var autoProgressExpanded=false,autoProgressData=null;
var RESULT_RENDER_BATCH=400;
var resultRenderLimits={valid:RESULT_RENDER_BATCH,invalid:RESULT_RENDER_BATCH,repo:RESULT_RENDER_BATCH};
var resultsSaveTimer=null;
var resultsCacheRevision=0,resultsCacheDB=null,resultsCacheOpening=false,resultsCacheWaiters=[];
var appSettings={
  check_rounds:2,
  max_check_rounds:3,
  max_concurrent:30,
  max_concurrent_limit:200,
  timeout:12,
  detect_timeout:8,
  auth_session_days:7,
  run_log_limit:100,
  timezone:'UTC',
  timezone_options:[{id:'UTC',name:'UTC'}],
  password_configurable:true
};
var deepCheckInfo={
  available:false,
  label:'⚠️ Deep Check不可用',
  title:'Deep Check 是用真实浏览器复测代理的慢速检查；当前服务器没装这套组件，所以这里只能做普通检测。'
};
var targetProfiles=[
  {id:'generic',name:'常规代理检测',has_api:false,has_signup:false,has_cf_detection:false},
  {id:'openai',name:'OpenAI 检测',has_api:true,has_signup:false,has_cf_detection:true},
  {id:'grok',name:'Grok 检测',has_api:true,has_signup:false,has_cf_detection:true},
  {id:'gemini',name:'Gemini 检测',has_api:true,has_signup:false,has_cf_detection:false},
  {id:'claude',name:'Claude 检测',has_api:true,has_signup:false,has_cf_detection:true},
  {id:'zai',name:'Z.AI / ZCode 检测',has_api:true,has_signup:false,has_cf_detection:true}
];
var currentTargetProfile=localStorage.getItem(TARGET_PROFILE_KEY)||'generic';

// ============================================================
// [1] Real-time proxy count in textarea
// ============================================================
function updateProxyCount(){
  var lines=parseLines(proxyInput.value);
  var n=lines.length;
  proxyCountBadge.textContent=n+' 个代理';
}
proxyInput.addEventListener('input',updateProxyCount);
updateProxyCount();

// Textarea drag-to-resize
(function(){
  var handle=proxyInput.parentElement;
  var startY,startH;
  handle.addEventListener('mousedown',function(e){
    // Only trigger on the bottom 8px of the handle area
    var rect=handle.getBoundingClientRect();
    if(e.clientY<rect.bottom-8)return;
    e.preventDefault();
    startY=e.clientY;
    startH=proxyInput.offsetHeight;
    document.addEventListener('mousemove',onMove);
    document.addEventListener('mouseup',onUp);
    document.body.style.cursor='ns-resize';
    document.body.style.userSelect='none';
  });
  function onMove(ev){
    var h=startH+(ev.clientY-startY);
    if(h<80)h=80;if(h>600)h=600;
    proxyInput.style.height=h+'px';
  }
  function onUp(){
    document.removeEventListener('mousemove',onMove);
    document.removeEventListener('mouseup',onUp);
    document.body.style.cursor='';
    document.body.style.userSelect='';
  }
})();

function copyText(text){
  var ta=document.createElement("textarea");
  ta.value=text;
  ta.style.cssText="position:fixed;left:-9999px;top:-9999px";
  document.body.appendChild(ta);
  ta.select();
  try{document.execCommand("copy");toast("已复制")}catch(e){toast("复制失败")}
  document.body.removeChild(ta);
}
function toast(m){var t=document.getElementById("toast");t.textContent=m;t.classList.add("show");setTimeout(function(){t.classList.remove("show")},2500)}
function esc(s){var d=document.createElement("div");d.textContent=s;return d.innerHTML}
function attr(s){return esc(s).replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
function applyDeepCheckBadge(badge){
  if(!badge)return;
  badge.className=deepCheckInfo.available?'cap-badge cap-ok':'cap-badge cap-no';
  badge.innerHTML=esc(deepCheckInfo.label);
  badge.title=deepCheckInfo.title;
  badge.style.display='inline-flex';
}
function deepCheckBadgeHTML(){
  var cls=deepCheckInfo.available?'cap-badge cap-ok':'cap-badge cap-no';
  return '<span id="capBadge" class="'+attr(cls)+'" title="'+attr(deepCheckInfo.title)+'">'+esc(deepCheckInfo.label)+'</span>';
}
function parseLines(t){return t.split("\n").map(function(l){return l.trim()}).filter(function(l){return l.length>0 && !l.startsWith("#")})}
function dedup(){
  var lines=parseLines(proxyInput.value);
  var seen={};var unique=[];
  lines.forEach(function(l){var k=l.toLowerCase();if(!seen[k]){seen[k]=true;unique.push(l)}});
  proxyInput.value=unique.join("\n");
  updateProxyCount();
  toast("去重: "+lines.length+" -> "+unique.length+" 个");
}
function post(url,data,cb,timeout){
  var fullUrl=API_BASE+url;
  var xhr=new XMLHttpRequest();xhr.open("POST",fullUrl,true);
  xhr.timeout=timeout||0;
  xhr.setRequestHeader("Content-Type","application/json");
  var authToken=localStorage.getItem(AUTH_TOKEN_KEY);
  if(authToken)xhr.setRequestHeader("Authorization","Bearer "+authToken);
  xhr.onload=function(){
    var res=null;
    try{res=JSON.parse(xhr.responseText||"{}")}catch(e){cb("解析失败");return}
    if(xhr.status===401){
      if(url!=='/api/auth/login')localStorage.removeItem(AUTH_TOKEN_KEY);
      authenticated=false;
      if(url!=='/api/auth/login'&&(!API_BASE||API_BASE===window.location.origin)){
        location.replace('/login.html');
        return;
      }
      showAuthOverlay();
      cb(res.error||"请先输入登录密码",res);
      return;
    }
    if(xhr.status<200||xhr.status>=300){cb((res&&res.error)||('HTTP '+xhr.status),res);return}
    cb(null,res);
  };
  xhr.onerror=function(){cb("网络错误")};
  xhr.ontimeout=function(){cb("请求超时")};
  xhr.send(JSON.stringify(data));
}

function showAuthOverlay(){
  var overlay=document.getElementById('authOverlay');
  if(!overlay)return;
  overlay.classList.add('show');
  overlay.style.display='flex';
  setTimeout(function(){
    var input=document.getElementById('authPassword');
    if(input)input.focus();
  },50);
}

function hideAuthOverlay(){
  var overlay=document.getElementById('authOverlay');
  if(!overlay)return;
  overlay.classList.remove('show');
  overlay.style.display='none';
}

function requireAuthenticatedUI(){
  if(authRequired&&!authenticated){
    showAuthOverlay();
    toast('请输入登录密码');
    return false;
  }
  if(!workspaceReady){
    toast('正在确认数据身份，请稍后重试');
    checkCapabilities();
    return false;
  }
  return true;
}

function checkAuthStatus(){
  post('/api/auth/status',{},function(err,res){
    if(err||!res){
      authRequired=true;
      authenticated=false;
      showAuthOverlay();
      return;
    }
    authRequired=!!res.auth_required;
    authenticated=!!res.authenticated||!authRequired;
    if(authRequired&&!authenticated)showAuthOverlay();
    else hideAuthOverlay();
  });
}

function loginWithPassword(){
  var input=document.getElementById('authPassword');
  var msg=document.getElementById('authMessage');
  var btn=document.getElementById('authLoginBtn');
  var password=input?input.value:'';
  if(!password){
    if(msg)msg.textContent='请输入密码';
    return;
  }
  if(btn){btn.disabled=true;btn.textContent='🔐 登录中...'}
  post('/api/auth/login',{password:password},function(err,res){
    if(btn){btn.disabled=false;btn.textContent='🔐 登录'}
    if(err||!res||!res.ok){
      if(msg)msg.textContent=err||'登录失败';
      return;
    }
    if(res.token)localStorage.setItem(AUTH_TOKEN_KEY,res.token);
    authenticated=true;
    authRequired=!!res.auth_required;
    if(input)input.value='';
    if(msg)msg.textContent='';
    hideAuthOverlay();
    toast('已登录');
    checkCapabilities();
  });
}

function logoutAuth(){
  post('/api/auth/logout',{},function(){});
  localStorage.removeItem(AUTH_TOKEN_KEY);
  authenticated=false;
  workspaceReady=false;
  workspaceEpoch++;
  autoSummaryEpoch++;
  autoSummaryLoading=false;
  autoPageGeneration++;
  autoPageRequest=null;
  autoSessionId='';autoResultsIndex=0;autoResultsTotal=0;
  clearTimeout(autoResultsTimer);
  clearTimeout(autoStatusTimer);
  showAuthOverlay();
  toast('已退出');
}

// Check capabilities on load
function checkCapabilities(){
  post("/api/capabilities",{},function(err,res){
    if(err||!res||res.error){
      if(!workspaceReady){
        var statusBadge=document.getElementById('autoStatusBadge');
        if(statusBadge){statusBadge.textContent='连接失败';statusBadge.title=err||(res&&res.error)||'无法读取服务端配置，请刷新重试'}
      }
      return;
    }
    authRequired=!!res.auth_required;
    authenticated=!!res.authenticated||!authRequired;
    if(authRequired&&!authenticated)showAuthOverlay();
    if(res && Array.isArray(res.target_profiles) && res.target_profiles.length){
      targetProfiles=res.target_profiles;
      renderTargetProfileMenu();
      updateTargetProfileUI();
    }
    autoModeAvailable=!!(res&&res.auto_mode);
    checkedIncremental=!!res.checked_incremental;
    if(res&&res.settings)applyAppSettings(res.settings);
    updateAutoAvailability(res&&res.auto_mode_hint);
    if(authenticated&&!initializeWorkspace(res.workspace_token||''))return;
    if(autoModeAvailable&&authenticated)loadAutoStatus();
    if(res && res.deep_check){
      deepCheckInfo={
        available:true,
        label:'✅ Deep Check可用',
        title:'Deep Check 已可用：会用真实浏览器再测一次，速度慢一点，但更接近真实访问目标服务的结果。'
      };
    }else{
      deepCheckInfo={
        available:false,
        label:'⚠️ Deep Check不可用',
        title:'Deep Check 是用真实浏览器复测代理的慢速检查；当前服务器没装这套组件，所以这里只能做普通检测。'
      };
    }
    var badge=document.getElementById("capBadge");
    if(badge)applyDeepCheckBadge(badge);
  });
}

function getTargetProfileInfo(id){
  for(var i=0;i<targetProfiles.length;i++){
    if(targetProfiles[i].id===id)return targetProfiles[i];
  }
  return targetProfiles[0];
}

function renderTargetProfileMenu(){
  var menu=document.getElementById('targetProfileMenu');
  if(!menu)return;
  var html='';
  targetProfiles.forEach(function(profile){
    var active=profile.id===currentTargetProfile?' <span style="color:#22c55e;margin-left:auto">✅</span>':'';
    html+='<div class="fetch-menu-item" onclick="setTargetProfile(\''+esc(profile.id)+'\')">&#127919; '+esc(profile.name)+active+'</div>';
  });
  menu.innerHTML=html;
}

function updateTargetProfileUI(){
  var profile=getTargetProfileInfo(currentTargetProfile);
  var btn=document.getElementById('targetProfileBtn');
  if(btn)btn.innerHTML='&#127919; '+esc(profile.name)+' &#9660;';
  var serviceBtn=document.getElementById('filterServiceBtn');
  var apiBtn=document.getElementById('filterApiBtn');
  if(serviceBtn)serviceBtn.textContent=profile.has_cf_detection?'🛡️ 网页CF未拦截':'🌐 服务可达';
  if(apiBtn)apiBtn.textContent=profile.has_api?'🔌 API域名可达':'🌐 出口IP';
  updateStatLabels();
}

function setTargetProfile(id){
  currentTargetProfile=getTargetProfileInfo(id).id;
  localStorage.setItem(TARGET_PROFILE_KEY,currentTargetProfile);
  document.getElementById('targetProfileDropdown').classList.remove('open');
  renderTargetProfileMenu();
  updateTargetProfileUI();
}

function toggleTargetProfileMenu(){
  document.getElementById('targetProfileDropdown').classList.toggle('open');
}

document.addEventListener('click',function(e){
  var dd=document.getElementById('targetProfileDropdown');
  if(dd&&!e.target.closest('#targetProfileDropdown'))dd.classList.remove('open');
});

// GitHub Pages: show backend config panel
if(isRemote && !window.location.hostname.endsWith('vercel.app')){
  document.getElementById("backendConfig").style.display="block";
  var saved=localStorage.getItem("proxy_checker_backend");
  if(saved){
    API_BASE=saved.replace(/\/$/,"");
    document.getElementById("backendUrl").value=API_BASE;
  }
}

function connectBackend(){
  var url=document.getElementById("backendUrl").value.trim().replace(/\/$/,"");
  if(!url){toast("请输入后端地址");return}
  API_BASE=url;
  localStorage.setItem("proxy_checker_backend",url);
  document.getElementById("connStatus").textContent="连接中...";
  document.getElementById("connStatus").style.color="#eab308";
  post("/api/capabilities",{},function(err,res){
    if(err){
      document.getElementById("connStatus").textContent="连接失败";
      document.getElementById("connStatus").style.color="#ef4444";
      toast("无法连接到后端: "+err);
      return;
    }
    document.getElementById("connStatus").textContent="已连接 ✓";
    document.getElementById("connStatus").style.color="#22c55e";
    toast("后端连接成功");
    // 切换后端后重新初始化，避免旧请求把上一工作区的缓存写进新工作区。
    window.location.reload();
  });
}

var roundsSelect=document.getElementById("roundsSelect");
var concurrentInput=document.getElementById("concurrentInput");
var sRounds=document.getElementById("sRounds");
var CONCURRENT_KEY='proxy_checker_max_concurrent';
var ROUNDS_KEY='proxy_checker_rounds';

function normalizeConcurrent(value){
  var n=parseInt(value);
  if(!n||n<1)n=appSettings.max_concurrent||30;
  var limit=appSettings.max_concurrent_limit||200;
  if(n>limit)n=limit;
  return n;
}

function normalizeRounds(value){
  var n=parseInt(value);
  if(!n||n<1)n=appSettings.check_rounds||2;
  var max=appSettings.max_check_rounds||3;
  if(n>max)n=max;
  return n;
}

function renderRoundsSelect(maxRounds,selected){
  if(!roundsSelect)return;
  maxRounds=normalizeRounds(maxRounds||3);
  selected=normalizeRounds(selected||appSettings.check_rounds||2);
  var labels={1:'1轮(快速)',2:'2轮(推荐)',3:'3轮(严格)'};
  var html='';
  for(var i=1;i<=maxRounds;i++){
    html+='<option value="'+i+'" '+(i===selected?'selected':'')+'>'+(labels[i]||i+'轮')+'</option>';
  }
  roundsSelect.innerHTML=html;
  roundsSelect.value=String(selected);
}

function applyAppSettings(settings){
  if(!settings)return;
  appSettings=Object.assign({},appSettings,settings);
  var rounds=normalizeRounds(appSettings.check_rounds);
  renderRoundsSelect(appSettings.max_check_rounds,rounds);
  localStorage.setItem(ROUNDS_KEY,String(rounds));
  if(concurrentInput){
    concurrentInput.max=String(appSettings.max_concurrent_limit||200);
    var concurrent=normalizeConcurrent(appSettings.max_concurrent);
    concurrentInput.value=String(concurrent);
    localStorage.setItem(CONCURRENT_KEY,String(concurrent));
  }
  updateStatLabels();
}

function getConcurrentValue(){
  var n=normalizeConcurrent(concurrentInput?concurrentInput.value:30);
  if(concurrentInput)concurrentInput.value=String(n);
  localStorage.setItem(CONCURRENT_KEY,String(n));
  return n;
}

function getRoundsValue(){
  var n=normalizeRounds(roundsSelect?roundsSelect.value:appSettings.check_rounds);
  if(roundsSelect)roundsSelect.value=String(n);
  localStorage.setItem(ROUNDS_KEY,String(n));
  return n;
}

if(concurrentInput){
  concurrentInput.value=String(normalizeConcurrent(localStorage.getItem(CONCURRENT_KEY)||concurrentInput.value));
  concurrentInput.addEventListener('change',getConcurrentValue);
  concurrentInput.addEventListener('blur',getConcurrentValue);
}
renderRoundsSelect(appSettings.max_check_rounds,localStorage.getItem(ROUNDS_KEY)||appSettings.check_rounds);

function updateStatLabels(){
  if(!roundsSelect)return;
  var r=getRoundsValue();
  sRounds.textContent=r+"轮";
  document.querySelector('#sValid').closest('.stat').querySelector('.stat-label').textContent='稳定('+r+'/'+r+')';
  document.querySelector('#sUnstable').closest('.stat').querySelector('.stat-label').textContent='不稳定('+(r-1>0?r-1:1)+'/'+r+')';
  var profile=getTargetProfileInfo(currentTargetProfile);
  document.querySelector('#sCfBypass').closest('.stat').querySelector('.stat-label').textContent=profile.has_cf_detection?'网页CF未拦截':'服务可达';
  document.querySelector('#sApiReachable').closest('.stat').querySelector('.stat-label').textContent=profile.has_api?'API域名':'出口IP';
}
roundsSelect.addEventListener('change',updateStatLabels);
updateStatLabels();
renderTargetProfileMenu();
updateTargetProfileUI();

function startCheck(options){
  options=options||{};
  if(!requireAuthenticatedUI())return;
  if(busy) return;
  if(!options.skipAutoCheck&&autoModeAvailable){
    post('/api/auto/status',{token:getUserToken(),summary_only:true},function(err,res){
      if(!err&&res&&res.state&&res.state.running){
        renderAutoStatus(res);
        toast('自动任务正在执行，请先打开自动任务并停止');
        return;
      }
      var nextOptions=Object.assign({},options,{skipAutoCheck:true});
      startCheck(nextOptions);
    });
    return;
  }
  var lines=parseLines(proxyInput.value);
  if(!lines.length){toast("请输入至少一个代理");return}
  var rounds=getRoundsValue();
  var maxConcurrent=getConcurrentValue();
  sRounds.textContent=rounds+"轮";
  updateStatLabels();

  // Filter based on detect mode
  var toCheck=lines;
  var skippedCount=0;
  if(!options.force&&detectMode==='skip'&&getCheckedCount()>0){
    toCheck=lines.filter(function(p){return !isChecked(p)});
    skippedCount=lines.length-toCheck.length;
  }
  if(toCheck.length===0){
    toast("所有代理均已检测过，请切换到'强制检测全部'模式或清空检测记录");
    return;
  }
  // 检测历史只服务 skip 模式：force 或“强制检测全部”不写入，避免只增不减撑爆历史上限。
  checkRecordsHistory=shouldRecordChecked(options.force,detectMode);

  clearActiveSession();
  resetResultRenderLimits('results');
  busy=true; V=[]; U=[]; F=[]; totalCount=toCheck.length; resultsIndex=0;
  saveResults();
  checkBtn.disabled=true;
  document.getElementById('stopBtn').style.display="inline-flex";
  prog.style.display="block";
  progBar.style.width="0%";
  validList.innerHTML=""; failList.innerHTML="";
  if(skippedCount>0){
    statusText.textContent="跳过 "+skippedCount+" 个已检测代理，正在提交 "+toCheck.length+" 个...";
  }else{
    statusText.textContent="正在提交...";
  }
  var targetProfile=options.targetProfile||currentTargetProfile;
  post("/api/start",{proxies:toCheck,rounds:rounds,target_profile:targetProfile,max_concurrent:maxConcurrent,token:getUserToken()},function(err,res){
    if(err){toast(err);finishCheck(false);return}
    if(res&&res.auto_running){toast(res.error||'自动任务正在执行，请先停止自动任务');finishCheck(false);return}
    if(res&&res.error){toast(res.error);finishCheck(false);return}
    sid=res.session_id; totalCount=res.total;
    currentTargetProfile=res.target_profile||targetProfile;
    if(res.max_concurrent&&concurrentInput){
      concurrentInput.value=String(res.max_concurrent);
      localStorage.setItem(CONCURRENT_KEY,String(res.max_concurrent));
    }
    localStorage.setItem(TARGET_PROFILE_KEY,currentTargetProfile);
    saveActiveSession();
    statusText.textContent="正在检测 0/"+totalCount+"，并发 "+getConcurrentValue();
    poll();
  });
}

function saveActiveSession(){
  if(!sid||!busy)return;
  localStorage.setItem(ACTIVE_SESSION_KEY,JSON.stringify({
    session_id:sid,
    target_profile:currentTargetProfile,
    rounds:getRoundsValue(),
    max_concurrent:getConcurrentValue(),
    total:totalCount,
    input:proxyInput.value,
    results_index:resultsIndex,
    record_history:checkRecordsHistory,
    created:Date.now()
  }));
}

function clearActiveSession(){
  localStorage.removeItem(ACTIVE_SESSION_KEY);
}

function expireActiveSession(message){
  clearActiveSession();
  busy=false;sid=null;
  checkBtn.disabled=false;
  document.getElementById('stopBtn').style.display="none";
  prog.style.display="none";
  statusText.textContent=message;
  toast(message);
  updateSkipBadge();
}

function poll(){
  if(!busy||!sid) return;
  post("/api/status",{session_id:sid, since:resultsIndex},function(err,res){
    if(err){setTimeout(poll,1000);return}
    if(res.error){
      expireActiveSession("检测任务已过期，可重新开始");
      return;
    }
    if(res.new&&res.new.length>0){
      upsertResults(res.new);
      resultsIndex+=res.new.length;
      var pct=Math.round(res.total_done/totalCount*100);
      progBar.style.width=pct+"%";
      statusText.textContent="已检测 "+res.total_done+"/"+totalCount+" ("+pct+"%)";
      renderResultLists();
      updateStats();
      saveResults();
      saveActiveSession();
    }
    if(res.finished){
      // 只有以 skip 语义启动的手动检测才写入“已检测”历史；force 结果只展示不记历史。
      if(checkRecordsHistory){
        var allDetected=V.concat(U).concat(F);
        markCheckedBatch(allDetected.map(function(r){return r.original||r.proxy}));
        saveCheckedLocal();
        syncCheckedToServer();
      }
      clearActiveSession();
      finishCheck(false);
      toast("检测完成: "+V.length+" 稳定, "+U.length+" 不稳定, "+F.length+" 失效");
      statusText.textContent="检测完成";
    }else{setTimeout(poll,500)}
  });
}
function stopCheck(){
  if(!sid)return;
  post("/api/stop",{session_id:sid},function(){});
  clearActiveSession();
  finishCheck(true); toast("已停止");
}
function finishCheck(stopped){
  busy=false;sid=null;
  checkBtn.disabled=false;
  document.getElementById('stopBtn').style.display="none";
  prog.style.display="none";
  statusText.textContent=stopped?"已停止":"检测完成";
  saveResultsNow();
  updateSkipBadge();
}

function appendItem(list,r,type){
  if(list.querySelector(".empty"))list.innerHTML="";
  list.insertAdjacentHTML("beforeend",itemHTML(r,type));
}

function getResultByProxy(proxy){
  var key=proxyKeyValue(proxy);
  var all=V.concat(U);
  for(var i=0;i<all.length;i++){
    if(resultKey(all[i])===key)return all[i];
  }
  return null;
}

function proxyKeyValue(proxy){
  return String(proxy||'').trim().toLowerCase().replace(/^[a-z0-9+.-]+:\/\//,'');
}

function resultKey(r){
  return proxyKeyValue((r&&r.original)||((r&&r.proxy)||''));
}

function activeFilter(selector){
  var active=document.querySelector(selector+' .fbtn.active');
  return active?active.dataset.f:'all';
}

function auxReachable(r,key){
  var aux=r&&r.aux_reachable;
  return !!(aux&&aux[key]===true);
}

function resultPassesValidFilter(r,f){
  var lat=parseInt(r.latency||99999,10);
  var profile=getTargetProfileInfo(currentTargetProfile);
  if(f==='stable')return !!r.valid;
  if(f==='unstable')return !!r.unstable;
  if(f==='usable')return r.usable===true;
  if(f==='zcode')return auxReachable(r,'zcode');
  if(f==='cf_bypass')return profile.has_cf_detection?!!r.cf_bypass:!!r.service_reachable;
  if(f==='api_or_ip')return profile.has_api?r.api_reachable===true:!!r.ip;
  if(f==='fast')return lat<1000;
  if(f==='mid')return lat>=1000&&lat<3000;
  if(f==='slow')return lat>=3000;
  return !!r.valid||!!r.unstable;
}

function resultPassesInvalidFilter(r,f){
  var err=getResultErrorText(r);
  var cfChallenge=String(r.cf_challenge_type||'');
  if(f==='timeout')return !!err&&err.indexOf('超时')>-1;
  if(f==='cf_block')return cfChallenge.length>0&&!r.cf_bypass;
  if(f==='conn')return !!err&&err.indexOf('超时')===-1&&cfChallenge.length===0;
  if(f==='other')return !err&&cfChallenge.length===0;
  return true;
}

function resultItemType(r){
  if(r.valid)return 'valid';
  if(r.unstable)return 'unstable';
  return 'invalid';
}

function patchListRows(list,entries){
  // 旧测试替身没有 DOM 插入 API；实际浏览器按键保留未变化节点。
  if(!list.insertBefore){list.innerHTML=entries.map(function(e){return e.html}).join('');return}
  var previous=list._proxyRows||new Map(),next=new Map(),cursor=list.firstChild;
  var scroll=list.scrollTop;
  entries.forEach(function(entry){
    var cached=previous.get(entry.key),node;
    if(cached&&cached.node.parentNode===list&&cached.html===entry.html)node=cached.node;
    else{
      var template=document.createElement('template');
      template.innerHTML=entry.html;
      node=template.content.firstElementChild;
      if(cached&&cached.node.querySelector('.detail-panel.show')){
        var detail=node.querySelector('.detail-panel');
        if(detail)detail.classList.add('show');
      }
    }
    if(node!==cursor)list.insertBefore(node,cursor);
    cursor=node.nextSibling;
    next.set(entry.key,{node:node,html:entry.html});
  });
  while(cursor){var after=cursor.nextSibling;list.removeChild(cursor);cursor=after}
  list._proxyRows=next;
  list.scrollTop=scroll;
}

function renderLimitedList(list,items,listKey,emptyText){
  if(!items.length){patchListRows(list,[{key:'empty',html:'<div class="empty">'+emptyText+'</div>'}]);return}
  var limit=resultRenderLimits[listKey]||RESULT_RENDER_BATCH;
  var visible=items.slice(0,limit);
  var entries=visible.map(function(r){return {key:'result:'+resultKey(r),html:itemHTML(r,resultItemType(r))}});
  if(items.length>visible.length){
    entries.push({key:'more',html:'<div class="list-more"><span>已渲染 '+visible.length+' / '+items.length+' 条，复制/入库仍会处理全部结果</span><button class="btn btn-ghost" onclick="showMoreResults(\''+listKey+'\')">➕ 显示更多</button></div>'});
  }
  patchListRows(list,entries);
}

function renderResultLists(){
  var validFilter=activeFilter('#vFilters');
  var invalidFilter=activeFilter('#fFilters');
  var validItems=V.concat(U).filter(function(r){return resultPassesValidFilter(r,validFilter)});
  var invalidItems=F.filter(function(r){return resultPassesInvalidFilter(r,invalidFilter)});
  renderLimitedList(validList,validItems,'valid','等待检测...');
  renderLimitedList(failList,invalidItems,'invalid','等待检测...');
}

function applyActiveResultFilters(){
  renderResultLists();
}

function showMoreResults(listKey){
  resultRenderLimits[listKey]=(resultRenderLimits[listKey]||RESULT_RENDER_BATCH)+RESULT_RENDER_BATCH;
  if(listKey==='repo')renderRepo();
  else renderResultLists();
}

function resetResultRenderLimits(scope){
  if(scope==='repo'){
    resultRenderLimits.repo=RESULT_RENDER_BATCH;
    return;
  }
  if(scope==='valid'){
    resultRenderLimits.valid=RESULT_RENDER_BATCH;
    return;
  }
  if(scope==='invalid'){
    resultRenderLimits.invalid=RESULT_RENDER_BATCH;
    return;
  }
  resultRenderLimits.valid=RESULT_RENDER_BATCH;
  resultRenderLimits.invalid=RESULT_RENDER_BATCH;
  if(scope!=='results')resultRenderLimits.repo=RESULT_RENDER_BATCH;
}

function upsertResults(rows){
  // 批内按最后一次出现的顺序覆盖，旧列表只扫描一次，避免恢复大量结果时平方级增长。
  // 索引仅属于当前批次，清空列表、恢复缓存或切换任务不需要维护额外的全局索引。
  var updates=new Map();
  rows.forEach(function(r){
    var key=resultKey(r);
    if(!key)return;
    updates.delete(key);
    updates.set(key,r);
  });
  if(!updates.size)return false;
  var keep=function(r){return !updates.has(resultKey(r))};
  V=V.filter(keep);
  U=U.filter(keep);
  F=F.filter(keep);
  updates.forEach(function(r){
    if(r.valid)V.push(r);
    else if(r.unstable)U.push(r);
    else F.push(r);
  });
  return true;
}

function getResultCountry(r){
  var country=r.country;
  if(!country&&r.checks_detail&&r.checks_detail.ip_info)country=r.checks_detail.ip_info.country;
  return country?String(country).toUpperCase():'';
}

function getResultErrorText(r){
  if(r.error)return r.error;
  if(!r.valid&&r.status_code&&r.status_code!==200)return 'HTTP '+r.status_code;
  return '';
}

function getRecommendedUseLabel(use){
  var map={
    web_api:'网页+API',
    web:'网页可用',
    api:'API可用',
    generic:'基础代理',
    unstable:'不稳定',
    invalid:'失效'
  };
  return map[use]||'待判断';
}

function getRecommendedUseTitle(use){
  var map={
    web_api:'网页和 API 域名都测通了，优先拿来做目标服务相关访问。',
    web:'目标网页能打开，但 API 域名不一定通，适合网页访问。',
    api:'API 域名能连上，适合程序请求；不代表账号、Key 或额度可用。',
    generic:'基础代理能连通并能拿到出口 IP，适合先收进池子再按目标复测。',
    unstable:'有成功记录但不稳定，可能受网络波动、代理限速或目标封锁影响。',
    invalid:'这次检测没体现可用价值，通常是连接失败、超时或目标不可达。'
  };
  return map[use]||'还没有足够信息判断这条代理更适合怎么用。';
}

function getGradeTitle(grade){
  var map={
    A:'等级 A：网页和 API 都稳定可达，整体最值得优先使用。',
    B:'等级 B：目标网页或 API 至少一项稳定可达，有实际用途。',
    C:'等级 C：基础代理可用，但目标专项能力一般。',
    D:'等级 D：有成功记录但多轮不稳定，建议复测后再用。',
    F:'等级 F：基础连接或目标检测失败，不建议使用。',
    '?':'等级未知：这条记录来自导入或旧数据，还没有完整检测结果。'
  };
  return map[grade]||map['?'];
}

function getFinalBadgeTitle(grade,state){
  if(state==='valid')return '最终结论：这条代理对当前检测模式有实际用途。'+getGradeTitle(grade);
  if(state==='unstable')return '最终结论：有成功但不够稳定，建议复测后再用。'+getGradeTitle(grade);
  return '最终结论：这条代理当前不建议使用。'+getGradeTitle(grade);
}

function getIpTypeTitle(type){
  if(type==='datacenter')return '机房 IP，通常来自云服务器或数据中心，速度可能好，但更容易被风控。';
  if(type==='residential')return '住宅 IP，通常更像普通家庭宽带，可能更容易通过风控，但稳定性不保证。';
  return '查到了出口 IP，但暂时无法判断它是机房、住宅还是其它类型。';
}

function tagTitle(kind,value){
  var text={
    target:'检测模式：'+(value||'当前模式')+'。结果只代表当前服务器跑这个模式时的网络可达性。',
    service_ok:'目标首页或网页入口能通过这个代理打开，说明网页访问路径可用。',
    service_fail:'目标首页或网页入口没通过这个代理打通；API 可能仍单独可用。',
    ip:'目标网站看到的是这个出口 IP，不一定等于你填写的代理服务器 IP。',
    country:'出口 IP 查询到的国家或地区，结果依赖第三方 IP 数据库。',
    cf_ok:'目标网页这一次没有被 Cloudflare 挑战页卡住。它不保证注册、登录、Auth0 等其它入口也能通过。',
    cf_fail:'访问目标网页时撞上 Cloudflare 挑战或拦截页，浏览器里可能需要额外验证。',
    cf_unknown:'这个模式会看网页 CF 状态，但本次没有确认网页入口未被 Cloudflare 拦截。',
    api_ok:'目标 API 域名能连上。401/403 也算域名可达，不代表账号、Key 或额度可用。',
    api_fail:'目标 API 域名没连通，可能是代理、DNS、TLS 或目标侧拦截导致。',
    api_unknown:'当前检测模式没有拿到 API 结果，不能据此判断 API 是否可用。',
    checks:'多轮检测通过数/总轮数，数字越接近满分越稳定。',
    latency:'通过这个代理完成检测请求的大致耗时，越低越快，但只代表本次检测。',
    aux_ok:'当前模式的附加目标（例如 ZCode 业务入口 zcode.z.ai）能通过这个代理连上。它是本模式「可用」的必要条件。',
    aux_fail:'当前模式的附加目标连不上。就算网页和 API 域名都通，这条线路对该模式要用的服务也没用。',
    protocol_note:'协议提示：部分客户端或语言标准库不支持该协议（例如 Go 标准库的代理探测不支持 socks4）。',
    usable_ok:'本模式的达标门槛全部通过，这条线路可以用于该模式的目标服务。',
    usable_bad:'本模式的达标门槛没通过（评级只是线路本身的质量，不代表对本模式目标可用）。',
    streak:'连续通过复测的轮次。免费代理寿命很短，连续多轮通过才算得上稳定。',
    shared_ip:'同一个出口 IP 出现在多条线路里，这些代理很可能是同一个来源。',
    error:'后端返回的失败原因或 HTTP 状态，仅用于排查，不一定代表代理完全不可用。'
  };
  return text[kind]||'这个标签是当前检测结果的一项摘要。';
}

function tagHTML(className,content,title,style){
  var cls='tag'+(className?' '+className:'');
  var attrs='class="'+attr(cls)+'"';
  if(style)attrs+=' style="'+attr(style)+'"';
  if(title)attrs+=' title="'+attr(title)+'"';
  return '<span '+attrs+'>'+content+'</span>';
}

function itemHTML(r,type){
  var lat=r.latency?r.latency+"ms":"-";
  var spd=r.latency?(r.latency<1000?"speed-fast":r.latency<3000?"speed-mid":"speed-slow"):"";
  var err=getResultErrorText(r);
  var errTag=err?'<span style="color:#555" title="'+attr(tagTitle('error'))+'">'+esc(err)+'</span>':'';
  var profileId=r.target_profile||currentTargetProfile;
  var profileInfo=getTargetProfileInfo(profileId);
  var hasCfDetection=!!profileInfo.has_cf_detection||!!r.cf_challenge;
  var targetTag=r.target_name?tagHTML('',esc(r.target_name),tagTitle('target',r.target_name),'background:rgba(255,255,255,.06);color:#aaa'):'';
  var useTag=r.recommended_use?tagHTML('tag-ok',esc(getRecommendedUseLabel(r.recommended_use)),getRecommendedUseTitle(r.recommended_use)):'';
  var serviceTag='';
  if(r.service_reachable===true) serviceTag=tagHTML('tag-ok','服务可达',tagTitle('service_ok'));
  else if(r.service_reachable===false) serviceTag=tagHTML('tag-fail','服务不可达',tagTitle('service_fail'));

  // Grade badge
  var gradeColors={'A':'#22c55e','B':'#10b981','C':'#eab308','D':'#f97316','F':'#ef4444'};
  var gradeLabels={'A':'最优','B':'目标可用','C':'基础可用','D':'不稳定','F':'失效'};
  var g=r.grade||'F';
  var gradeTag=tagHTML('','等级'+esc(g),getGradeTitle(g),'background:rgba(0,0,0,.3);color:'+(gradeColors[g]||'#888')+';font-weight:700');

  // IP tag
  var ipTag=r.ip?tagHTML('tag-ip','IP: '+esc(r.ip),tagTitle('ip')):'';
  var country=getResultCountry(r);
  var countryTag=country?tagHTML('tag-country','国家: '+esc(country),tagTitle('country')):'';
  // IP type tag
  var ipTypeTag='';
  if(r.ip_type==='datacenter') ipTypeTag=tagHTML('tag-dc','机房',getIpTypeTitle(r.ip_type));
  else if(r.ip_type==='residential') ipTypeTag=tagHTML('tag-res','住宅',getIpTypeTitle(r.ip_type));
  else if(r.ip) ipTypeTag=tagHTML('','类型未知',getIpTypeTitle(r.ip_type),'background:rgba(255,255,255,.06);color:#666');

  // CF bypass tag
  var cfTag='';
  if(hasCfDetection){
    if(r.cf_bypass) cfTag=tagHTML('tag-cf','&#9989; 网页CF未拦截',tagTitle('cf_ok'));
    else if(r.cf_challenge) cfTag=tagHTML('tag-cf-fail','&#10060; 网页CF拦截('+esc(r.cf_challenge_type||'?')+')',tagTitle('cf_fail'));
    else cfTag=tagHTML('','网页CF未确认',tagTitle('cf_unknown'),'background:rgba(255,255,255,.06);color:#666');
  }

  // API tag
  var apiTag='';
  if(r.api_reachable===true) apiTag=tagHTML('tag-ok','API域名可达',tagTitle('api_ok'));
  else if(r.api_reachable===false) apiTag=tagHTML('tag-fail','API域名不可达',tagTitle('api_fail'));
  else if(profileInfo.has_api) apiTag=tagHTML('','API未检测',tagTitle('api_unknown'),'background:rgba(255,255,255,.06);color:#666');

  // 附加目标（aux）标签。只有当前模式真的声明了附加探针（结果里带 aux_reachable）才显示，
  // 没有 aux 的模式一个标签都不多。
  var auxKeys=r.aux_reachable?Object.keys(r.aux_reachable):[];
  var auxAllOk=false;
  var auxTag='';
  if(auxKeys.length){
    var auxNames=[];
    var auxOkCount=0;
    auxKeys.forEach(function(k){
      var ok=auxReachable(r,k);
      if(ok)auxOkCount++;
      auxNames.push((k==='zcode'?'ZCode入口':k)+(ok?'可达':'不可达'));
    });
    auxAllOk=auxOkCount===auxKeys.length;
    auxTag=tagHTML(auxAllOk?'tag-ok':'tag-fail','&#128279; '+esc(auxNames.join(' / ')),tagTitle(auxAllOk?'aux_ok':'aux_fail'));
  }

  // 本档可用性（达标门槛结论），与 grade 是两件事
  var usableTag='';
  if(r.usable===true) usableTag=tagHTML('tag-ok','&#127919; 本档可用',tagTitle('usable_ok'));
  else if(r.usable===false) usableTag=tagHTML('tag-fail','&#127919; 本档不可用',tagTitle('usable_bad'));

  // 协议提示（例如 socks4）
  var protoNoteTag=r.protocol_note?tagHTML('','&#9888; '+esc(r.detected_protocol||'')+' 协议',esc(tagTitle('protocol_note')),'background:rgba(234,179,8,.15);color:#eab308'):'';

  // Check count tag
  var chkTag='';
  if(r.checks_total!==undefined){
    var pct=(r.checks_passed||0)+"/"+r.checks_total;
    chkTag=r.valid?tagHTML('tag-ok',esc(pct),tagTitle('checks')):
           r.unstable?tagHTML('tag-unstable',esc(pct),tagTitle('checks')):
           tagHTML('tag-fail',esc(pct),tagTitle('checks'));
  }

  // Badge
  var badge=r.valid?tagHTML('tag-ok',esc(gradeLabels[g]||''),getFinalBadgeTitle(g,'valid')):
            r.unstable?tagHTML('tag-unstable','不稳定',getFinalBadgeTitle(g,'unstable')):
            tagHTML('tag-fail',esc(gradeLabels[g]||''),getFinalBadgeTitle(g,'invalid'));
  var repoBtn=type==='invalid'?'':'<button class="copy-btn" onclick="event.stopPropagation();addSingleResultToRepo(this)" data-p="'+esc(r.proxy)+'">📦 添加到仓库</button>';

  // Detail panel (expandable)
  var detailId='detail_'+type+'_'+encodeURIComponent(resultKey(r)).replace(/'/g,'%27');
  var detailHTML='';
  if(r.checks_detail && Object.keys(r.checks_detail).length>0){
    var d=r.checks_detail;
    var rows='';
    if(d.service) rows+='<div class="detail-row"><span class="detail-key">服务:</span><span>'+(d.service.status||'-')+' '+(d.service.reachable?'<span style="color:#22c55e">可达</span>':'<span style="color:#ef4444">不可达</span>')+(d.service.cf_detected?' <span style="color:#ef4444">CF:'+esc(d.service.cf_type||'detected')+'</span>':'')+'</span></div>';
    else if(d.chat) rows+='<div class="detail-row"><span class="detail-key">首页:</span><span>'+(d.chat.status||'-')+(d.chat.cf_detected?' <span style="color:#ef4444">CF:'+esc(d.chat.cf_type||'detected')+'</span>':'')+'</span></div>';
    if(d.api) rows+='<div class="detail-row"><span class="detail-key">API域名:</span><span>'+(d.api.status||'-')+' '+(d.api.reachable?'<span style="color:#22c55e">可达</span>':'<span style="color:#ef4444">不可达</span>')+'</span></div>';
    if(d.aux && typeof d.aux==='object'){
      Object.keys(d.aux).forEach(function(k){
        var a=d.aux[k]||{};
        var state=a.ok?'<span style="color:#22c55e">可达</span>':(a.blocked?'<span style="color:#ef4444">拦截/占位页</span>':'<span style="color:#ef4444">不可达</span>');
        rows+='<div class="detail-row"><span class="detail-key">'+esc(a.label||k)+':</span><span>'+(a.status||'-')+' '+state+(a.reason?' '+esc(a.reason):'')+(a.error?' '+esc(a.error):'')+'</span></div>';
      });
    }
    if(r.usable_reason) rows+='<div class="detail-row"><span class="detail-key">达标门槛:</span><span style="color:#ef4444">'+esc(r.usable_reason)+'</span></div>';
    if(d.ip_info) rows+='<div class="detail-row"><span class="detail-key">IP信息:</span><span>'+esc(d.ip_info.org||'')+' ('+esc(d.ip_info.country||'')+')</span></div>';
    if(r.cf_indicators && r.cf_indicators.length>0) rows+='<div class="detail-row"><span class="detail-key">CF特征:</span><span style="color:#ef4444">'+esc(r.cf_indicators.join(', '))+'</span></div>';
    detailHTML='<div class="detail-panel" id="'+detailId+'">'+rows+'</div>';
  }

  return '<div class="proxy-item '+type+'" data-lat="'+(r.latency||99999)+'" data-err="'+(err?"y":"n")+'" data-stable="'+(r.valid?"y":r.unstable?"u":"n")+'" data-service="'+(r.service_reachable?"y":"n")+'" data-api="'+(r.api_reachable===true?"y":"n")+'" data-ip="'+(r.ip?"y":"n")+'" data-cf="'+(r.cf_bypass?"y":"n")+'" data-cf-challenge="'+(r.cf_challenge_type||"")+'" data-grade="'+g+'" data-ip-type="'+(r.ip_type||"")+'" data-country="'+(country?"y":"n")+'" data-aux="'+(auxKeys.length?(auxAllOk?"y":"n"):"")+'" data-usable="'+(r.usable===true?"y":r.usable===false?"n":"")+'" onclick="toggleDetail(\''+detailId+'\')">'+
    '<div style="flex:1;min-width:0">'+
    '<div class="proxy-addr">'+esc(r.proxy)+'</div>'+
    '<div class="proxy-meta">'+targetTag+gradeTag+useTag+chkTag+serviceTag+cfTag+ipTag+countryTag+ipTypeTag+apiTag+auxTag+usableTag+protoNoteTag+errTag+'</div>'+
    detailHTML+
    '</div>'+
    '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0">'+
    (r.latency?tagHTML('tag-lat','<span class="speed-dot '+spd+'"></span>'+esc(lat),tagTitle('latency')):'')+
    badge+
    repoBtn+
    '<button class="copy-btn" onclick="event.stopPropagation();clip(this)" data-p="'+esc(r.proxy)+'">📋 复制</button>'+
    '</div></div>';
}

function toggleDetail(id){
  var el=document.getElementById(id);
  if(el) el.classList.toggle("show");
}

function updateStats(){
  var total=V.length+U.length+F.length;
  sTotal.textContent=total;
  sValid.textContent=V.length;
  sUnstable.textContent=U.length;
  sInvalid.textContent=F.length;
  sRate.textContent=total>0?Math.round(V.length/total*100)+"%":"0%";
  vCount.textContent=V.length+U.length;
  fCount.textContent=F.length;

  var allR=V.concat(U).concat(F);
  var profile=getTargetProfileInfo(currentTargetProfile);
  if(profile.has_cf_detection){
    sCfBypass.textContent=allR.filter(function(r){return r.cf_bypass}).length;
  }else{
    sCfBypass.textContent=allR.filter(function(r){return r.service_reachable}).length;
  }
  sApiReachable.textContent=profile.has_api?
    allR.filter(function(r){return r.api_reachable===true}).length:
    allR.filter(function(r){return r.ip}).length;
}
function clip(el){copyText(el.dataset.p)}
function copyValidProxies(){
  var all=V.concat(U);
  copyText(all.map(function(r){return r.proxy}).join("\n"));
  toast("已复制 "+all.length+" 个可用代理");
}
function copyFailedProxies(){copyText(F.map(function(r){return r.proxy}).join("\n"));toast("已复制 "+F.length+" 个失效代理")}
function clearValid(){
  V=[];U=[];resetResultRenderLimits('valid');renderResultLists();
  updateStats();saveResults();toast('已清空有效代理');
}
function clearFailed(){
  F=[];resetResultRenderLimits('invalid');renderResultLists();
  updateStats();saveResults();toast('已清空失效代理');
}
function clearAll(){
  if(busy)stopCheck();
  proxyInput.value="";V=[];U=[];F=[];totalCount=0;sid=null;
  clearResultsCache();
  resetResultRenderLimits();
  validList.innerHTML='<div class="empty">等待检测...</div>';
  failList.innerHTML='<div class="empty">等待检测...</div>';
  vCount.textContent="0";fCount.textContent="0";
  sTotal.textContent="0";sValid.textContent="0";sUnstable.textContent="0";sInvalid.textContent="0";
  sCfBypass.textContent="0";sApiReachable.textContent="0";
  sRate.textContent="0%";statusText.textContent="";
  updateProxyCount();
}

// [3] Export as TXT — one proxy per line
function exportResults(){
  var all=V.concat(U).concat(F);
  if(!all.length){toast("没有可导出的结果");return}
  var lines=all.map(function(r){return r.proxy}).join("\n");
  var b=new Blob([lines],{type:'text/plain'});
  var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='proxy-results-'+Date.now()+'.txt';a.click();
  toast('已导出 '+all.length+' 个代理');
}

function loadDemo(){
  proxyInput.value="# 示例(支持自动识别协议)\n127.0.0.1:7890\n192.168.1.1:1080\n# 也支持带前缀\nhttp://user:pass@proxy.example.com:8080\nhttps://proxy.example.com:8443\nsocks4://your-proxy:1080\nsocks5://your-proxy:1080\nsocks5h://your-proxy:1080";
  updateProxyCount();
  toast('已加载示例');
}

// Tab switching
function switchTab(tab){
  document.querySelectorAll('.result-tab').forEach(function(t){t.classList.remove('active')});
  document.querySelectorAll('.tab-panel').forEach(function(p){p.classList.remove('active')});
  if(tab==='valid'){
    document.getElementById('tabBtnValid').classList.add('active');
    document.getElementById('tabValid').classList.add('active');
  }else if(tab==='invalid'){
    document.getElementById('tabBtnInvalid').classList.add('active');
    document.getElementById('tabInvalid').classList.add('active');
  }else if(tab==='repo'){
    document.getElementById('tabBtnRepo').classList.add('active');
    document.getElementById('tabRepo').classList.add('active');
    renderRepo();
  }
}

// Filter buttons
document.querySelectorAll('.fbtn').forEach(function(btn){
  btn.addEventListener('click',function(){
    var bar=btn.closest('.filter-bar');
    bar.querySelectorAll('.fbtn').forEach(function(b){b.classList.remove('active')});
    btn.classList.add('active');
    var f=btn.dataset.f;
    if(bar.id==='repoFilters'){
      var gradeBtn=document.getElementById('repoGradeFilterBtn');
      if(gradeBtn&&btn.id!=='repoGradeFilterBtn'){
        gradeBtn.dataset.f='grade_all';
        gradeBtn.textContent='🏅 等级筛选 ▾';
      }
      resetResultRenderLimits('repo');
      filterRepoList(f);
      return;
    }
    if(bar.id==='vFilters')resetResultRenderLimits('valid');
    else if(bar.id==='fFilters')resetResultRenderLimits('invalid');
    renderResultLists();
  });
});
document.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();if(busy)stopCheck();else startCheck()}});

function filterRepoList(f){
  renderRepo();
}

function applyRepoFilter(){
  renderRepo();
}

// ============================================================
// [4] Grade dropdown — add proxies to repo by grade
// ============================================================
function toggleGradeMenu(){
  var dd=document.getElementById('gradeDropdown');
  dd.classList.toggle('open');
}
function toggleRepoGradeMenu(){
  var dd=document.getElementById('repoGradeDropdown');
  if(dd)dd.classList.toggle('open');
}
function setRepoGradeFilter(filter,label){
  var bar=document.getElementById('repoFilters');
  var btn=document.getElementById('repoGradeFilterBtn');
  var dd=document.getElementById('repoGradeDropdown');
  if(!bar||!btn)return;
  bar.querySelectorAll('.fbtn').forEach(function(b){b.classList.remove('active')});
  btn.dataset.f=filter;
  btn.textContent='🏅 '+label+' ▾';
  btn.classList.add('active');
  if(dd)dd.classList.remove('open');
  resetResultRenderLimits('repo');
  renderRepo();
}
document.addEventListener('click',function(e){
  if(!e.target.closest('#gradeDropdown'))document.getElementById('gradeDropdown').classList.remove('open');
  if(!e.target.closest('#repoGradeDropdown')){
    var repoGrade=document.getElementById('repoGradeDropdown');
    if(repoGrade)repoGrade.classList.remove('open');
  }
});

function addToRepoByGrade(grade){
  document.getElementById('gradeDropdown').classList.remove('open');
  var all=V.concat(U);
  var filtered;
  if(grade==='ALL'){
    filtered=all;
  }else{
    filtered=all.filter(function(r){return (r.grade||'F')===grade});
  }
  if(!filtered.length){toast('没有等级 '+grade+' 的代理');return}
  var changed=addRepoItems(filtered.map(resultToRepoItem));
  if(changed.added>0||changed.updated>0){
    toast('已同步仓库: 新增 '+changed.added+' 个，更新 '+changed.updated+' 个');
  }else{
    toast('仓库中已存在这些代理');
  }
}

// ============================================================
// [5] 我的仓库 — localStorage persistence
// ============================================================
var REPO_KEY='proxy_checker_repo';
var USER_TOKEN_KEY='proxy_checker_token';
var REPO_SYNCED_KEY='proxy_checker_synced';
var REPO_CLEARED_KEY='repo_manually_cleared';
var repoCache=null,repoCacheRevision=null,repoCacheGeneration=0;
var repoSaveSequence=0;
var userTokenCache=null;

function readRepoSyncMeta(){
  try{return JSON.parse(localStorage.getItem(REPO_SYNCED_KEY))||{}}catch(e){return {}}
}

function rememberRepoSync(count,revision){
  if(revision===undefined)revision=readRepoSyncMeta().revision;
  try{localStorage.setItem(REPO_SYNCED_KEY,JSON.stringify({count:Number(count)||0,time:Date.now(),revision:revision}))}catch(e){}
}

function getRepoBaseCount(repo){
  return compactRepo(repo||loadRepo()).length;
}

function saveRepoRequest(repo,mode,baseCount,callback){
  loadRepo();
  var revision=repoCacheRevision,generation=repoCacheGeneration,identity=workspaceEpoch;
  // 新保存开始就使之前的回读失效，避免回读增加代次后丢掉本次保存的成功响应。
  var saveSequence=++repoSaveSequence;
  var submitted=compactRepo(repo);
  var payload={repo:submitted,token:getUserToken(),mode:mode,base_count:baseCount,base_revision:revision};
  post('/api/repo/save',payload,function(err,res){
    if(identity!==workspaceEpoch)return;
    if(!err&&res&&res.ok&&generation===repoCacheGeneration&&
       (revision!==null||res.current_count===0)&&res.count===submitted.length&&
       JSON.stringify(compactRepo(repoCache))===JSON.stringify(submitted)){
      saveRepo(submitted,{sync:false,revision:res.repo_revision});
      // 服务端会保护 up_kbps/up_error 这类只读测量字段，submitted 里没有它们；
      // 不回读的话仓库列表要刷新页面才看得到读数（P2）。
      refreshRepoAfterSave(res.repo_revision,saveSequence);
    }
    callback(err,res);
  });
}

function refreshRepoAfterSave(savedRevision,saveSequence){
  // 保存成功后后台回读云端仓库：服务端保护下来的 up_kbps/up_error 只能从服务端拿回来。
  // 用当前代次做守卫——回读期间用户又改了仓库就放弃回写；silent 保证失败不打扰用户；
  // sync:false（loadRepoFromServer 内部就是）保证回读不会再触发一次同步，不会打成循环。
  if(saveSequence!==repoSaveSequence)return;
  var expected=repoCacheGeneration;
  // requireSource:'json' —— 只有 JSON 快照才允许回写。txt 兜底是「只有地址」的占位条目
  // （grade='?'、没有 latency/ip/usable/up_kbps），拿它覆盖本地缓存等于把读数与元信息一起抹掉。
  loadRepoFromServer(function(){}, {expectedGeneration:expected, silent:true, replaceEmpty:false,
    expectedSaveSequence:saveSequence, requireSource:'json', fallbackRevision:savedRevision});
}

function compactRepoItem(p){
  var item={proxy:String(p.proxy||'')};
  if(!item.proxy)return null;
  item.grade=p.grade||'?';
  if(p.latency!==undefined&&p.latency!==null)item.latency=p.latency;
  if(p.ip)item.ip=p.ip;
  if(p.country)item.country=String(p.country).toUpperCase();
  if(p.ip_type)item.ip_type=p.ip_type;
  if(p.service_reachable===true)item.service_reachable=true;
  if(p.api_reachable===true)item.api_reachable=true;
  if(p.cf_bypass)item.cf_bypass=true;
  if(p.recommended_use)item.recommended_use=p.recommended_use;
  if(p.target_profile)item.target_profile=p.target_profile;
  if(p.target_name)item.target_name=p.target_name;
  item.added=p.added||Date.now();
  item.updated=p.updated||item.added;
  // up_kbps/up_error 是检测链路写入的只读测量字段：压缩白名单漏了它们，
  // 「加载仓库 → 本地保存 → 同步云端」这一趟就会把上行读数抹掉（服务端另有保护兜底）。
  ['usable','usable_reason','aux_reachable','protocol_note','last_ok','last_checked_at','pass_streak','fail_count','ip_shared','up_kbps','up_error'].forEach(function(k){
    if(p[k]!==undefined&&p[k]!==null)item[k]=p[k];
  });
  return item;
}

function compactRepo(repo){
  var out=[];
  var seen={};
  (repo||[]).forEach(function(p){
    var item=compactRepoItem(p||{});
    if(!item||seen[item.proxy])return;
    seen[item.proxy]=true;
    out.push(item);
  });
  return out;
}

function getUserToken(){
  if(serverWorkspaceToken)return serverWorkspaceToken;
  if(userTokenCache)return userTokenCache;
  var t='';
  try{t=localStorage.getItem(USER_TOKEN_KEY)||''}catch(e){}
  if(!t){
    t='user_'+Math.random().toString(36).substr(2,12);
    try{localStorage.setItem(USER_TOKEN_KEY,t)}catch(e){}
  }
  userTokenCache=t;
  return t;
}

function initializeWorkspace(fixedToken){
  var identity=API_BASE+'|'+fixedToken;
  if(initializedWorkspace!==null){
    if(initializedWorkspace!==identity){window.location.reload();return false}
    workspaceReady=true;
    return true;
  }
  workspaceEpoch++;
  serverWorkspaceToken=fixedToken;
  // 固定身份使用独立缓存，避免新窗口原有的仓库/检测历史误写入指定身份。
  // 仅当浏览器原本就是该身份时，才复制旧格式缓存；原缓存保留，切回旧模式仍可用。
  var previousToken='';
  var migrateLegacy=false;
  var migrationKey='proxy_checker_cache_migrated:'+fixedToken;
  try{
    previousToken=localStorage.getItem(USER_TOKEN_KEY)||'';
    migrateLegacy=!!fixedToken&&previousToken===fixedToken&&localStorage.getItem(migrationKey)!=='1';
  }catch(e){}
  function cacheKey(base){
    if(!fixedToken)return base;
    var key=base+':'+fixedToken;
    if(migrateLegacy){
      try{
        var old=localStorage.getItem(base);
        if(old!==null&&localStorage.getItem(key)===null)localStorage.setItem(key,old);
      }catch(e){}
    }
    return key;
  }
  REPO_KEY=cacheKey('proxy_checker_repo');
  REPO_SYNCED_KEY=cacheKey('proxy_checker_synced');
  REPO_CLEARED_KEY=cacheKey('repo_manually_cleared');
  CHECKED_KEY=cacheKey('proxy_checker_checked');
  RESULTS_KEY=cacheKey('proxy_checker_results');
  ACTIVE_SESSION_KEY=cacheKey('proxy_checker_active_session');
  if(migrateLegacy){try{localStorage.setItem(migrationKey,'1')}catch(e){}}
  repoCache=null;repoCacheRevision=null;repoCacheGeneration++;
  initializedWorkspace=identity;
  workspaceReady=true;
  restoreWorkspaceData();
  return true;
}

// ============================================================
// Auto mode — backend scheduler controls
// ============================================================
function updateAutoAvailability(hint){
  var btn=document.getElementById('autoModeBtn');
  var badge=document.getElementById('autoStatusBadge');
  if(!btn||!badge)return;
  if(autoModeAvailable){
    btn.disabled=false;
    btn.title='后台按计划自动拉取、检测并更新仓库';
    badge.title='自动任务状态';
  }else{
    btn.disabled=true;
    btn.title=hint||'当前部署不支持后台自动任务';
    badge.className='auto-status-badge error';
    badge.textContent='自动不可用';
    badge.title=hint||'当前部署不支持后台自动任务';
  }
}

function formatAutoTime(ts,timezone){
  if(!ts)return '-';
  var d=new Date(Number(ts)*1000);
  if(isNaN(d.getTime()))return '-';
  var tz=timezone||appSettings.timezone||'UTC';
  try{
    return new Intl.DateTimeFormat('zh-CN',{
      timeZone:tz,
      year:'numeric',
      month:'2-digit',
      day:'2-digit',
      hour:'2-digit',
      minute:'2-digit',
      second:'2-digit',
      hour12:false
    }).format(d).replace(/\//g,'-');
  }catch(e){
    var pad=function(n){return n<10?'0'+n:String(n)};
    return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate())+' '+pad(d.getUTCHours())+':'+pad(d.getUTCMinutes());
  }
}

function formatAutoDuration(seconds){
  var s=Math.max(0,Math.round(Number(seconds)||0));
  if(s<60)return s+' 秒';
  var m=Math.round(s/60);
  if(m<60)return m+' 分';
  var h=s/3600;
  return (h>=10?Math.round(h):Math.round(h*10)/10)+' 小时';
}

function getAutoTimezone(data){
  return (data&&data.config&&data.config.timezone)||appSettings.timezone||'UTC';
}

function getAutoProgressPercent(data){
  var state=(data&&data.state)||{};
  var total=Number(state.total||0);
  var done=Number(state.done||0);
  if(!state.running||total<=0)return 0;
  return Math.max(0,Math.min(100,Math.round(done/total*100)));
}

function autoStatusText(data){
  var state=(data&&data.state)||{};
  var config=(data&&data.config)||{};
  if(!autoModeAvailable)return '自动不可用';
  if(state.status==='unknown')return '正在读取自动任务状态';
  if(state.running){
    if(state.stage==='fetching')return '自动拉取中';
    if(state.stage==='loading_repo')return '自动合并中';
    if(state.stage==='stopping')return '自动停止中 '+(state.done||0)+'/'+(state.total||0);
    return (config.maintenance_mode==='continuous'?(state.work_type==='refresh'?'存量复测中 ':'增量发现中 '):'自动检测中 ')+(state.done||0)+'/'+(state.total||0);
  }
  if(!config.enabled)return '自动未开启';
  if(state.status==='failed')return '自动上次失败';
  if(state.status==='interrupted')return '自动曾中断';
  if(state.status==='stopped')return '自动已停止';
  return '等待下次 '+formatAutoTime(state.next_run_at,getAutoTimezone(data));
}

function renderAutoStatus(data,noPoll){
  if(!data)return;
  autoStatusCache=data;
  var badge=document.getElementById('autoStatusBadge');
  if(badge){
    var state=data.state||{};
    var config=data.config||{};
    var progress=getAutoProgressPercent(data);
    badge.textContent=autoStatusText(data);
    if(autoResultsTotal>autoResultsIndex)badge.textContent+=' · 恢复结果 '+autoResultsIndex+'/'+autoResultsTotal;
    badge.style.setProperty('--auto-progress',progress+'%');
    badge.className='auto-status-badge';
    if(state.running)badge.classList.add('running');
    else if(config.enabled&&state.status!=='failed'&&state.status!=='interrupted')badge.classList.add('waiting');
    else if(state.status==='failed'||state.status==='interrupted')badge.classList.add('error');
    badge.title='进度: '+progress+'%，本批新拉取 '+(state.source_count||0)+'，仓库 '+(state.repo_count||0)+'，跳过 '+(state.skipped||0)+'，计划时区: '+getAutoTimezone(data);
  }
  var stopBtn=document.getElementById('autoStopBtn');
  if(stopBtn)stopBtn.disabled=!(data.state&&data.state.running);
  renderAutoProgress(data);
  if(!noPoll){
    if(data.state&&data.state.running)startAutoPolling(data.state.stage==='stopping'?1000:2500);
    else startAutoPolling(10000);
  }
}

function refreshRepoAfterAuto(summary){
  if(!summary||summary.status!=='completed')return;
  var expected=Number(summary.repo_count||0);
  if(!expected||expected<=loadRepo().length)return;
  var key=[summary.finished_at||'',expected].join(':');
  if(autoRepoRefreshSession===key)return;
  autoRepoRefreshSession=key;
  loadRepoFromServer(function(count){
    if(count>0){
      toast('自动任务已更新仓库，已刷新到 '+count+' 个代理');
    }
  });
}

function processAutoRealtimeResults(data){
  if(!data)return;
  var state=data.state||{};
  var sessionId=state.session_id||autoSessionId;
  if(state.session_id&&state.session_id!==autoSessionId){
    autoSessionId=state.session_id;
    autoResultsIndex=0;
    autoRunResultKeys={};
    autoStopRepoPromptSession='';
  }
  var incoming=Array.isArray(data.new)?data.new:[];
  var changed=false;
  if(incoming.length){
    changed=upsertResults(incoming);
    if(data.config&&data.config.maintenance_mode==='continuous'){
      // 长期循环只保留各分类最近 1000 条诊断，不累积无限历史；订阅仓库不受影响。
      V=V.slice(-1000);U=U.slice(-1000);F=F.slice(-1000);
    }
    incoming.forEach(function(result){
      var key=resultKey(result);
      if(!key)return;
      autoRunResultKeys[key]=true;
    });
    // 与后端一致：只有自动任务本身是 skip 模式才写检测历史（force 不增长历史）。
    // 优先用本 run 启动时记录的 detect_mode（state.detect_mode）：保存配置切换模式时，
    // 旧 run 的尾页结果仍应按它启动时的模式决定是否写历史。
    var autoDetectMode=state.detect_mode||(data.config&&data.config.detect_mode)||'skip';
    if(shouldRecordChecked(false,autoDetectMode)){
      markCheckedBatch(incoming.map(function(r){return r.original||r.proxy}).filter(Boolean));
      saveCheckedLocal();
      syncCheckedToServer();
    }
  }
  if(typeof data.results_index==='number')autoResultsIndex=data.results_index;
  if(changed){
    renderResultLists();
    updateStats();
    saveResults();
  }
  if(autoLastRunning&&!state.running&&state.last_summary){
    refreshRepoAfterAuto(state.last_summary);
  }else if(!state.running&&state.status==='completed'&&state.last_summary){
    refreshRepoAfterAuto(state.last_summary);
  }
  autoLastRunning=!!state.running;
  if(!state.running&&state.status==='stopped'&&autoResultsIndex>=autoResultsTotal&&
     !(data.config&&data.config.maintenance_mode==='continuous')){
    maybePromptAutoStoppedRepo(sessionId||autoStopRequestedSession);
  }
}

function getCurrentAutoRepoCandidates(){
  var all=V.concat(U);
  return all.filter(function(result){
    return !!autoRunResultKeys[resultKey(result)];
  });
}

function maybePromptAutoStoppedRepo(sessionId){
  var promptKey=sessionId||autoStopRequestedSession;
  if(!autoStopRequestedSession||!promptKey||autoStopRepoPromptSession===promptKey)return;
  autoStopRepoPromptSession=promptKey;
  autoStopRequestedSession='';
  var candidates=getCurrentAutoRepoCandidates();
  if(!candidates.length){
    toast('自动任务已停止，暂无可入库的有效结果');
    return;
  }
  if(!confirm('自动任务已停止，已检测到 '+candidates.length+' 条有效/不稳定代理。是否写入我的仓库并同步云端？'))return;
  var changed=addRepoItems(candidates.map(resultToRepoItem));
  toast('已写入仓库: 新增 '+changed.added+' 个，更新 '+changed.updated+' 个');
}

function startAutoPolling(delay){
  if(!autoModeAvailable||!authenticated)return;
  clearTimeout(autoStatusTimer);
  autoStatusTimer=setTimeout(loadAutoStatus,delay||5000);
}

function acceptAutoStatus(data){
  autoSummaryEpoch++;
  autoSummaryLoading=false;
  var revision=data.state&&data.state.repo_revision;
  if(typeof revision==='number'&&revision!==repoCacheRevision){
    loadRepoFromServer(null,{replaceEmpty:true});
  }
  if(Object.prototype.hasOwnProperty.call(data,'results_session_id')){
    var session=data.results_session_id||'';
    if(session!==autoSessionId){
      autoSessionId=session;
      autoResultsIndex=0;
      autoRunResultKeys={};
      autoPageGeneration++;
      autoPageRequest=null;
      clearTimeout(autoResultsTimer);
    }
    autoResultsTotal=data.results_total||0;
    renderAutoStatus(data);
    // 摘要的 results_index 是服务器总数，不是已经收到的结果游标。
    processAutoRealtimeResults(Object.assign({},data,{new:[],results_index:autoResultsIndex}));
    loadAutoResultPage();
  }else{
    // 兼容尚未升级的服务端。
    renderAutoStatus(data);
    processAutoRealtimeResults(data);
  }
}

function loadAutoResultPage(){
  if(!authenticated||autoPageRequest||!autoSessionId||autoResultsIndex>=autoResultsTotal)return;
  var request={generation:autoPageGeneration,session:autoSessionId};
  autoPageRequest=request;
  post('/api/auto/results',{token:getUserToken(),session_id:request.session,since:autoResultsIndex,limit:1000},function(err,res){
    if(request.generation!==autoPageGeneration||request.session!==autoSessionId)return;
    autoPageRequest=null;
    if(err||!res||res.error){
      if(res&&(res.reset||res.expired)){
        autoResultsTotal=autoResultsIndex;
        loadAutoStatus();
      }else{
        clearTimeout(autoResultsTimer);
        autoResultsTimer=setTimeout(loadAutoResultPage,3000);
      }
      return;
    }
    if(res.session_id!==autoSessionId)return;
    autoResultsTotal=res.results_total;
    processAutoRealtimeResults(Object.assign({},autoStatusCache,{new:res.new,results_index:res.results_index}));
    renderAutoStatus(autoStatusCache,true);
    if(res.has_more){
      clearTimeout(autoResultsTimer);
      autoResultsTimer=setTimeout(loadAutoResultPage,50);
    }
  },30000);
}

function loadAutoStatus(callback){
  if(!autoModeAvailable||!authenticated){
    if(callback)callback(null);
    return;
  }
  if(autoSummaryLoading)return;
  autoSummaryLoading=true;
  var requestEpoch=autoSummaryEpoch,identityEpoch=workspaceEpoch;
  post('/api/auto/status',{token:getUserToken(),since:autoResultsIndex,session_id:autoSessionId,summary_only:true},function(err,res){
    if(requestEpoch!==autoSummaryEpoch||identityEpoch!==workspaceEpoch||!authenticated)return;
    autoSummaryLoading=false;
    if(!err&&res&&!res.error){
      acceptAutoStatus(res);
      if(callback)callback(res);
    }else{
      var badge=document.getElementById('autoStatusBadge');
      if(badge){
        badge.textContent='状态加载失败，正在重试';
        badge.className='auto-status-badge error';
        badge.title=err||(res&&res.error)||'无法读取自动任务状态';
      }
      // 暂时断网或网关错误不代表任务关闭；保留结果和续传游标，稍后重新获取。
      startAutoPolling(5000);
      if(callback)callback(null);
    }
  },60000); // 首次响应可能包含数万条结果，为低速网络留出传输时间。
}

function autoProfileOptions(selected){
  return targetProfiles.map(function(profile){
    return '<option value="'+esc(profile.id)+'" '+(profile.id===selected?'selected':'')+'>'+esc(profile.name)+'</option>';
  }).join('');
}

function timezoneOptions(selected){
  var options=appSettings.timezone_options||[{id:'UTC',name:'UTC'}];
  selected=selected||appSettings.timezone||'UTC';
  return options.map(function(item){
    return '<option value="'+esc(item.id)+'" '+(item.id===selected?'selected':'')+'>'+esc(item.name||item.id)+' · '+esc(item.id)+'</option>';
  }).join('');
}

function toggleAutoProgressDetail(){
  autoProgressExpanded=!autoProgressExpanded;
  if(autoProgressData)renderAutoProgress(autoProgressData);
  else{
    var box=document.getElementById('autoProgress');
    if(box)box.classList.toggle('expanded',autoProgressExpanded);
  }
}

function renderAutoProgress(data){
  var box=document.getElementById('autoProgress');
  if(!box||!data)return;
  autoProgressData=data;
  var state=data.state||{};
  var config=data.config||{};
  var tz=getAutoTimezone(data);
  var stageMap={
    starting:'准备启动',
    fetching:'拉取免费代理',
    loading_repo:'合并仓库代理',
    detecting:'批量检测',
    updating_repo:'更新仓库',
    stopping:'正在停止',
    completed:'已完成',
    stopped:'已停止',
    failed:'失败',
    interrupted:'已中断',
    idle:'等待中',
    disabled:'未开启'
  };
  // 摘要行常显，明细行折叠；折叠状态由 autoProgressExpanded 控制，轮询重绘不会把它弹回去。
  var lines=[];
  var detailCount=0;
  function add(text,detail){
    if(detail)detailCount++;
    lines.push('<div'+(detail?' class="auto-detail"':'')+'>'+text+'</div>');
  }
  function value(v){return v===undefined||v===null?'未知':esc(v)}
  add('状态: '+esc(autoStatusText(data)));
  add('阶段: '+esc(stageMap[state.stage]||state.stage||'-'));
  add('自动任务档位: '+esc(config.target_profile||'未知')+' · 发现策略: '+esc(config.detect_mode||'未知')+'（与手动按钮独立）');
  if(config.maintenance_mode==='continuous'){
    add('存量到期 '+value(state.due_count)+' · 最老已知复测年龄 '+value(state.oldest_refresh_age_seconds)+' 秒 · 时间未知 '+value(state.unknown_age_count),true);
    add('发现队列 '+value(state.discovery_pending)+' · 待发布 '+value(state.pending_count)+' · 任务级未完成 '+value(state.incomplete_count)+(state.batch_truncated?'（本批预算截断）':''),true);
    if(state.batch_truncated){
      add('上批预算 '+value(state.batch_seconds)+' 秒用尽：完成 '+(state.done||0)+'/'+(state.total||0)+'，剩余 '+value(state.incomplete_count)+' 条未完成，已排入重试队列，下一批继续');
    }
    add('已发布仓库 '+value(state.repo_count)+' · 版本 '+value(state.repo_revision)+' · 最近发布 '+(state.last_published_at?esc(formatAutoTime(state.last_published_at/1000,tz)):'尚无发布'),true);
    add('本批提交: 新增 '+value(state.repo_added)+' / 更新 '+value(state.repo_updated)+' / 移除 '+value(state.repo_removed)+' / 冲突跳过 '+value(state.conflict_skipped),true);
    var batchSources=Array.isArray(state.source_current_ids)&&state.source_current_ids.length?state.source_current_ids.join('、'):state.source_current_id;
    add('来源覆盖 '+value(state.source_supported_count)+'/'+value(state.source_total_count)+'（结构化源需 HTTP 直取；需 Node/已下线的源仍在"全部来源"里） · 本批来源 '+esc(batchSources||'存量／等待中'),true);
    if(state.candidate_deduplicated!==undefined||state.candidate_filtered!==undefined||state.selection_seconds!==undefined){
      add('本批选批: 有效输入 '+value(state.total)+' · 过滤库存／历史 '+value(state.candidate_filtered)+' · 合并重复候选 '+value(state.candidate_deduplicated)+' · 选批（含抓取） '+value(state.selection_seconds)+' 秒',true);
    }
    add('最近抓取: '+(state.source_last_fetched_at?esc(formatAutoTime(state.source_last_fetched_at/1000,tz))+' · '+esc(state.source_last_id||'-'):'尚无升级后记录'),true);
    var totals=state.maintenance_totals||{};
    if(totals.since){
      add('本工作区升级后累计（自 '+esc(formatAutoTime(totals.since/1000,tz))+'，跨档位，重入库重复计次）',true);
      add('成功抓取 '+value(totals.source_fetches||0)+' 次 · 读取候选 '+value(totals.source_candidates||0)+' 条次 · 来源错误 '+value(totals.source_errors||0)+' 次',true);
      add('已提交检测: 发现 '+value(totals.discover_checked||0)+' / 复测 '+value(totals.refresh_checked||0)+' · 累计新增 '+value(totals.repo_added||0)+' / 累计更新 '+value(totals.repo_updated||0)+' / 累计移除 '+value(totals.repo_removed||0),true);
    }else{
      add('升级后累计: 尚无记录，不从当前批次推算历史总量。',true);
    }
    if(state.discover_machine_seconds!==undefined||state.refresh_machine_seconds!==undefined){
      var dm=Number(state.discover_machine_seconds||0), rm=Number(state.refresh_machine_seconds||0);
      add('机时（升级后累计）: 发现 '+formatAutoDuration(dm)+' · 复测 '+formatAutoDuration(rm)+((dm+rm)>0?' · 发现占 '+Math.round(dm*100/(dm+rm))+'%':''),true);
    }
    add('缺少档位待人工确认 '+value(state.migration_required)+' · 其他档位保留 '+value(state.other_profile_count),true);
    add('目标间隔不是时限保证；页面仅保留各分类最近 1000 条诊断，检测通过不等于已提交。',true);
    if(state.source_error)add(esc(state.source_error)+'；下批仍优先检查存量。');
  }
  add('计划时区: '+esc(tz),true);
  add('当前时间: '+esc((data.server_time&&data.server_time.text)||formatAutoTime((data.server_time&&data.server_time.timestamp),tz)),true);
  if(data.server_time&&data.server_time.server_text&&data.server_time.server_text!==data.server_time.text)add('服务器本地: '+esc(data.server_time.server_text)+' '+esc(data.server_time.server_timezone||''),true);
  if(config.enabled)add('下次执行: '+esc(state.next_run_text||formatAutoTime(state.next_run_at,tz)));
  if(state.running){
    add('进度: '+(state.done||0)+'/'+(state.total||0)+'，有效 '+(state.valid_count||0)+'，不稳定 '+(state.unstable_count||0)+'，失效 '+(state.invalid_count||0));
    add('本批新拉取 '+(state.source_count||0)+'，仓库 '+(state.repo_count||0)+'，本批待检测 '+(state.input_count||0)+'，过滤跳过 '+(state.skipped||0),true);
  }
  if(state.last_summary){
    var s=state.last_summary;
    add('上次: '+esc(s.status||'-')+'，检测 '+(s.done||0)+'/'+(s.total||0)+'，入库 +'+(s.repo_added||0)+'，更新 '+(s.repo_updated||0)+'，删除 '+(s.repo_removed||0));
    if(s.error)add('<span style="color:#ef4444">错误: '+esc(s.error)+'</span>');
  }
  if(Array.isArray(state.history)&&state.history.length){
    var history='';
    state.history.slice(-5).reverse().forEach(function(item){
      history+='<div>'+esc(formatAutoTime(item.finished_at,item.timezone||tz))+' · '+esc(item.work_type==='refresh'?'存量复测':item.work_type==='discover'?'新代理发现':item.status||'-')+' · '+(item.done||0)+'/'+(item.total||0)+(item.batch_truncated?'（预算截断）':'')+' · 有效 '+(item.valid_count||0)+'</div>';
    });
    detailCount++;
    lines.push('<div class="auto-history auto-detail">'+history+'</div>');
  }
  if(detailCount)lines.push('<div class="auto-detail-toggle"><button type="button" onclick="toggleAutoProgressDetail()">'+(autoProgressExpanded?'收起明细':'展开全部明细（'+detailCount+' 项）')+'</button></div>');
  box.innerHTML=lines.join('');
  box.classList.toggle('expanded',!!autoProgressExpanded);
}

function openAutoSettings(){
  if(!requireAuthenticatedUI())return;
  if(!autoModeAvailable){
    toast('当前部署不支持后台自动任务');
    return;
  }
  showAutoModal(autoStatusCache||{config:{target_profile:currentTargetProfile},state:{status:'unknown'}});
  post('/api/auto/get',{token:getUserToken(),since:autoResultsIndex,session_id:autoSessionId,summary_only:true},function(err,res){
    if(!document.querySelector('.modal-overlay[data-modal=\"auto\"]'))return;
    if(err||res.error){
      toast(err||res.error||'读取自动任务失败');
      return;
    }
    acceptAutoStatus(res);
    showAutoModal(res);
  });
}

function showAutoModal(data){
  var existing=document.querySelector('.modal-overlay[data-modal=\"auto\"]');
  if(existing)existing.remove();
  var config=(data&&data.config)||{};
  var state=(data&&data.state)||{};
  var overlay=document.createElement('div');
  overlay.className='modal-overlay show';
  overlay.dataset.modal='auto';
  overlay.onclick=function(e){if(e.target===overlay)overlay.remove()};
  // 卡片限高在视口内：头部与底部按钮常驻，只有正文滚动，避免长状态把按钮顶出屏幕。
  autoProgressExpanded=false;
  var html='<div class="modal-box modal-scroll" style="max-width:640px;text-align:left">';
  html+='<div class="modal-scroll-head">';
  html+='<div class="modal-icon" style="background:linear-gradient(135deg,rgba(34,197,94,.15),rgba(34,197,94,.05));border-color:rgba(34,197,94,.22)">⏱️</div>';
  html+='<h3 style="text-align:center">自动任务</h3>';
  html+='</div>';
  html+='<div class="modal-scroll-body">';
  html+='<div class="auto-progress" id="autoProgress"></div>';
  html+='<div class="settings-note">启用后台自动检测：保存后服务器会按时间规则自动跑，不需要浏览器一直打开。立即运行：不等下次计划时间，马上跑一轮；是否启用定时由上面的勾选决定。</div>';
  html+='<div class="auto-form">';
  html+='<div class="auto-field full"><label><input id="autoEnabled" type="checkbox" '+(config.enabled?'checked':'')+' style="width:auto;height:auto;margin-right:8px">启用后台自动检测</label></div>';
  html+='<div class="auto-field full"><label>运行方式</label><select id="autoMaintenanceMode"><option value="legacy">旧模式：按计划完成整轮后发布</option><option value="continuous">持续维护（推荐）：存量优先、发现分批、中途发布</option></select></div>';
  html+='<div class="auto-field full"><div class="settings-note">持续维护：存量目标 15 分钟复测一次，不受已检测历史跳过；默认连续复测耗时达到 120 秒即让出发现机会，零散到期项不连续占批。主来源公平轮转，待检跨源去重、过滤后从其他缓存补量；每批最多新抓取一个来源，不等待凑满。每批存量最多 100 / 发现最多 200，预算 180 秒起（不低于单条硬超时，避免批次被系统性截断；轮数越多下限越高），每 20 条或 10 秒发布。旧时间规则仅旧模式生效；停止后等待再次保存或立即运行。</div></div>';
  html+='<div class="auto-field"><label>时间规则</label><select id="autoScheduleType" onchange="updateAutoScheduleFields()"><option value="interval" '+(config.schedule_type==='interval'?'selected':'')+'>每隔 N 小时</option><option value="daily" '+(config.schedule_type==='daily'?'selected':'')+'>每天固定时间</option></select></div>';
  html+='<div class="auto-field" id="autoIntervalField"><label>间隔小时</label><input id="autoIntervalHours" type="number" min="0.01" max="720" step="0.25" value="'+esc(config.interval_hours||6)+'"></div>';
  html+='<div class="auto-field" id="autoDailyField"><label>固定时间（计划时区）</label><input id="autoDailyTime" type="time" value="'+esc(config.daily_time||'03:00')+'"></div>';
  html+='<div class="auto-field"><label>计划时区</label><select id="autoTimezone">'+timezoneOptions(config.timezone||appSettings.timezone)+'</select></div>';
  html+='<div class="auto-field"><label>自动任务目标档位</label><select id="autoTargetProfile">'+autoProfileOptions(config.target_profile||currentTargetProfile)+'</select></div>';
  html+='<div class="auto-field"><label>发现检测范围（不影响存量刷新）</label><select id="autoDetectMode"><option value="skip">只检测新代理</option><option value="force">强制检测全部</option></select></div>';
  html+='<div class="auto-field full"><label>入库策略</label><select id="autoRepoPolicy"><option value="stable_only">只入库稳定可用(A/B)，复测失败旧代理会删除</option><option value="target_only">只入库本档目标可用(usable)，最严格</option><option value="include_unstable">包含不稳定(A/B/C/D)，复测失败旧代理会删除</option><option value="archive_all">所有结果都留档，失效代理也保留</option></select></div>';
  html+='<div class="auto-field full"><div class="settings-note">本轮自动检测使用全局设置：'+esc(getRoundsValue())+' 轮，并发 '+esc(getConcurrentValue())+'。要修改请打开“设置”。</div></div>';
  html+='</div>';
  html+='</div>';
  html+='<div class="auto-action-row modal-footer">';
  html+='<button class="btn btn-primary" onclick="saveAutoSettings()">💾 保存设置</button>';
  html+='<button class="btn btn-ghost" onclick="runAutoNow()">▶️ 立即运行</button>';
  html+='<button class="btn btn-danger" id="autoStopBtn" onclick="stopAutoNow()" '+(state.running?'':'disabled')+'>⏹️ 停止任务</button>';
  html+='<button class="btn btn-ghost" onclick="this.closest(\'.modal-overlay\').remove()">✖️ 关闭</button>';
  html+='</div></div>';
  overlay.innerHTML=html;
  document.body.appendChild(overlay);
  document.getElementById('autoMaintenanceMode').value=config.maintenance_mode||'legacy';
  document.getElementById('autoDetectMode').value=config.detect_mode||'skip';
  document.getElementById('autoRepoPolicy').value=config.repo_update_policy||'stable_only';
  updateAutoScheduleFields();
  renderAutoProgress(data);
}

function updateAutoScheduleFields(){
  var type=document.getElementById('autoScheduleType');
  var interval=document.getElementById('autoIntervalField');
  var daily=document.getElementById('autoDailyField');
  if(!type||!interval||!daily)return;
  interval.style.display=type.value==='interval'?'flex':'none';
  daily.style.display=type.value==='daily'?'flex':'none';
}

function readAutoConfigFromModal(){
  return Object.assign({},(autoStatusCache&&autoStatusCache.config)||{},{
    maintenance_mode:document.getElementById('autoMaintenanceMode').value,
    enabled:!!document.getElementById('autoEnabled').checked,
    schedule_type:document.getElementById('autoScheduleType').value,
    interval_hours:parseFloat(document.getElementById('autoIntervalHours').value)||6,
    daily_time:document.getElementById('autoDailyTime').value||'03:00',
    timezone:document.getElementById('autoTimezone').value||appSettings.timezone||'UTC',
    target_profile:document.getElementById('autoTargetProfile').value,
    rounds:getRoundsValue(),
    max_concurrent:getConcurrentValue(),
    detect_mode:document.getElementById('autoDetectMode').value,
    repo_update_policy:document.getElementById('autoRepoPolicy').value
  });
}

function saveAutoSettings(){
  var config=readAutoConfigFromModal();
  post('/api/auto/save',{token:getUserToken(),config:config,summary_only:true},function(err,res){
    if(err||res.error){toast('保存失败: '+(err||res.error));return}
    acceptAutoStatus(res);
    toast('自动任务设置已保存');
  });
}

function runAutoNow(){
  var config=readAutoConfigFromModal();
  post('/api/auto/save',{token:getUserToken(),config:config,summary_only:true},function(saveErr,saveRes){
    if(saveErr||saveRes.error){toast('保存失败: '+(saveErr||saveRes.error));return}
    post('/api/auto/run-now',{token:getUserToken(),summary_only:true},function(err,res){
      if(err||res.error){toast(err||res.error||'启动失败');if(res)renderAutoStatus(res);return}
      if(!Object.prototype.hasOwnProperty.call(res,'results_session_id')){
        autoResultsIndex=0;
        autoSessionId=(res.state&&res.state.session_id)||'';
        autoRunResultKeys={};
      }
      autoStopRequestedSession='';
      autoStopRepoPromptSession='';
      acceptAutoStatus(res);
      toast(res.started?'自动任务已启动':'自动任务已在运行');
    });
  });
}

function stopAutoNow(){
  var state=(autoStatusCache&&autoStatusCache.state)||{};
  autoStopRequestedSession=state.session_id||autoSessionId||('auto_stop_'+Date.now());
  post('/api/auto/stop',{token:getUserToken(),since:autoResultsIndex,session_id:autoSessionId,summary_only:true},function(err,res){
    if(err){toast(err);return}
    acceptAutoStatus(res);
    toast(res.stopped?'已请求停止自动任务':'当前没有自动任务');
  });
}

// ============================================================
// Global settings and run logs
// ============================================================
function openAppSettings(){
  if(!requireAuthenticatedUI())return;
  showSettingsModal(appSettings);
  post('/api/settings/get',{},function(err,res){
    if(!document.querySelector('.modal-overlay[data-modal=\"settings\"]'))return;
    if(err||res.error){toast(err||res.error||'读取设置失败');return}
    if(res.settings)applyAppSettings(res.settings);
    showSettingsModal(res.settings||appSettings);
  });
}

function settingsRoundsOptions(selected){
  var max=appSettings.max_check_rounds||3;
  selected=normalizeRounds(selected||appSettings.check_rounds||2);
  var html='';
  for(var i=1;i<=max;i++){
    html+='<option value="'+i+'" '+(i===selected?'selected':'')+'>'+i+'轮'+(i===2?'（推荐）':'')+'</option>';
  }
  return html;
}

function showSettingsModal(settings){
  var existing=document.querySelector('.modal-overlay[data-modal=\"settings\"]');
  if(existing)existing.remove();
  settings=Object.assign({},appSettings,settings||{});
  var overlay=document.createElement('div');
  overlay.className='modal-overlay show';
  overlay.dataset.modal='settings';
  overlay.onclick=function(e){if(e.target===overlay)overlay.remove()};
  var html='<div class="modal-box modal-scroll" style="max-width:720px;text-align:left">';
  html+='<div class="modal-scroll-head">';
  html+='<div class="modal-icon" style="background:linear-gradient(135deg,rgba(124,92,252,.16),rgba(124,92,252,.05));border-color:rgba(124,92,252,.22)">⚙️</div>';
  html+='<h3 style="text-align:center">设置</h3>';
  html+='</div>';
  html+='<div class="modal-scroll-body">';
  html+='<div class="settings-note">这里保存的是服务运行参数。轮次默认最多 3 轮，轮次越高越慢；并发越高越快，但服务器和代理源压力也越大。</div>';
  html+='<div class="settings-note" style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span>Deep Check 状态</span>'+deepCheckBadgeHTML()+'</div>';
  html+='<div class="auto-form">';
  html+='<div class="auto-field"><label>检测轮次</label><select id="settingsRounds">'+settingsRoundsOptions(settings.check_rounds)+'</select></div>';
  html+='<div class="auto-field"><label>默认并发</label><input id="settingsConcurrent" type="number" min="1" max="'+esc(settings.max_concurrent_limit||200)+'" step="1" value="'+esc(settings.max_concurrent||30)+'"></div>';
  html+='<div class="auto-field"><label>并发上限</label><input id="settingsConcurrentLimit" type="number" min="1" max="1000" step="1" value="'+esc(settings.max_concurrent_limit||200)+'"></div>';
  html+='<div class="auto-field"><label>请求超时（秒）</label><input id="settingsTimeout" type="number" min="3" max="120" step="1" value="'+esc(settings.timeout||12)+'"></div>';
  html+='<div class="auto-field"><label>协议识别超时（秒）</label><input id="settingsDetectTimeout" type="number" min="3" max="120" step="1" value="'+esc(settings.detect_timeout||8)+'"></div>';
  html+='<div class="auto-field"><label>登录有效天数</label><input id="settingsSessionDays" type="number" min="1" max="365" step="1" value="'+esc(settings.auth_session_days||7)+'"></div>';
  html+='<div class="auto-field"><label>日志保留条数</label><input id="settingsLogLimit" type="number" min="20" max="1000" step="10" value="'+esc(settings.run_log_limit||100)+'"></div>';
  html+='<div class="auto-field full"><label>默认时区</label><select id="settingsTimezone">'+timezoneOptions(settings.timezone||appSettings.timezone)+'</select></div>';
  html+='<div class="auto-field full"><label>新登录密码</label><input id="settingsPassword" type="password" autocomplete="new-password" placeholder="'+(settings.password_configurable?'留空表示不修改':'当前由环境变量控制，页面不能永久修改')+'" '+(settings.password_configurable?'':'disabled')+'></div>';
  html+='<div class="auto-field full"><label>确认新密码</label><input id="settingsPasswordConfirm" type="password" autocomplete="new-password" placeholder="再次输入新密码" '+(settings.password_configurable?'':'disabled')+'></div>';
  html+='</div>';
  html+='</div>';
  html+='<div class="auto-inline modal-footer" style="justify-content:center">';
  html+='<button class="btn btn-primary" onclick="saveAppSettings()">💾 保存设置</button>';
  html+='<button class="btn btn-ghost" onclick="this.closest(\'.modal-overlay\').remove()">✖️ 关闭</button>';
  html+='</div></div>';
  overlay.innerHTML=html;
  document.body.appendChild(overlay);
}

function readSettingsFromModal(){
  var password=document.getElementById('settingsPassword').value;
  var confirm=document.getElementById('settingsPasswordConfirm').value;
  if(password||confirm){
    if(password!==confirm){
      toast('两次输入的新密码不一致');
      return null;
    }
    if(password.length<4){
      toast('新密码至少 4 位');
      return null;
    }
  }
  return {
    check_rounds:parseInt(document.getElementById('settingsRounds').value)||2,
    max_check_rounds:3,
    max_concurrent:parseInt(document.getElementById('settingsConcurrent').value)||30,
    max_concurrent_limit:parseInt(document.getElementById('settingsConcurrentLimit').value)||200,
    timeout:parseInt(document.getElementById('settingsTimeout').value)||12,
    detect_timeout:parseInt(document.getElementById('settingsDetectTimeout').value)||8,
    auth_session_days:parseInt(document.getElementById('settingsSessionDays').value)||7,
    run_log_limit:parseInt(document.getElementById('settingsLogLimit').value)||100,
    timezone:document.getElementById('settingsTimezone').value||'UTC',
    auth_password:password||''
  };
}

function saveAppSettings(){
  var settings=readSettingsFromModal();
  if(!settings)return;
  post('/api/settings/save',{settings:settings},function(err,res){
    if(err||res.error){toast(err||res.error||'保存设置失败');return}
    if(res.token)localStorage.setItem(AUTH_TOKEN_KEY,res.token);
    applyAppSettings(res.settings||settings);
    if(autoStatusCache)renderAutoStatus(autoStatusCache);
    toast(res.password_changed?'设置已保存，登录密码已更新':'设置已保存');
  });
}

function openRunLogs(){
  if(!requireAuthenticatedUI())return;
  showRunLogsModal(null);
  post('/api/logs/list',{token:getUserToken()},function(err,res){
    if(!document.querySelector('.modal-overlay[data-modal=\"logs\"]'))return;
    if(err||res.error){toast(err||res.error||'读取检测日志失败');return}
    showRunLogsModal(res.logs||[]);
  });
}

function logStatusLabel(status){
  var map={running:'运行中',completed:'已完成',stopped:'已停止',failed:'失败',interrupted:'已中断'};
  return map[status]||status||'-';
}

function showRunLogsModal(logs){
  var existing=document.querySelector('.modal-overlay[data-modal=\"logs\"]');
  if(existing)existing.remove();
  var overlay=document.createElement('div');
  overlay.className='modal-overlay show';
  overlay.dataset.modal='logs';
  overlay.onclick=function(e){if(e.target===overlay)overlay.remove()};
  var html='<div class="modal-box modal-scroll" style="max-width:820px;text-align:left">';
  html+='<div class="modal-scroll-head">';
  html+='<div class="modal-icon" style="background:linear-gradient(135deg,rgba(96,165,250,.16),rgba(96,165,250,.05));border-color:rgba(96,165,250,.22)">📋</div>';
  html+='<h3 style="text-align:center">📋 日志</h3>';
  html+='</div>';
  html+='<div class="modal-scroll-body">';
  html+='<div class="settings-note">记录手动检测和自动任务的开始时间、结束时间、模式、轮次、并发、数量和结果摘要。</div>';
  html+='<div class="log-list" id="runLogList">';
  if(logs===null){
    html+='<div class="empty">正在读取日志...</div>';
  }else if(!logs.length){
    html+='<div class="empty">还没有检测日志</div>';
  }else{
    logs.forEach(function(item){
      var title=(item.type==='auto'?'⏱️ 自动任务':'▶ 手动检测')+' · '+logStatusLabel(item.status);
      html+='<div class="log-item">';
      html+='<div class="log-title"><span>'+esc(title)+'</span><span>'+esc(item.started_text||formatAutoTime(item.started_at,item.timezone||appSettings.timezone))+'</span></div>';
      html+='<div>结束: '+esc(item.finished_text||formatAutoTime(item.finished_at,item.timezone||appSettings.timezone))+' · 耗时: '+esc(item.duration_seconds!==undefined?item.duration_seconds+'秒':'-')+'</div>';
      html+='<div class="log-meta">';
      html+='<span class="log-pill">'+esc(item.target_name||item.target_profile||'常规代理检测')+'</span>';
      html+='<span class="log-pill">'+esc(item.rounds||'-')+'轮</span>';
      html+='<span class="log-pill">并发 '+esc(item.max_concurrent||'-')+'</span>';
      if(item.schedule_type)html+='<span class="log-pill">'+esc(item.schedule_type==='daily'?'每天固定':'间隔执行')+'</span>';
      if(item.timezone)html+='<span class="log-pill">'+esc(item.timezone)+'</span>';
      html+='<span class="log-pill">检测 '+esc(item.done||0)+'/'+esc(item.total||0)+'</span>';
      html+='<span class="log-pill">有效 '+esc(item.valid_count||0)+'</span>';
      html+='<span class="log-pill">不稳定 '+esc(item.unstable_count||0)+'</span>';
      html+='<span class="log-pill">失效 '+esc(item.invalid_count||0)+'</span>';
      if(item.repo_added!==undefined)html+='<span class="log-pill">入库 +'+esc(item.repo_added||0)+'</span>';
      if(item.repo_removed!==undefined)html+='<span class="log-pill">删除 '+esc(item.repo_removed||0)+'</span>';
      html+='</div>';
      if(item.error)html+='<div style="color:#ef4444;margin-top:4px">错误: '+esc(item.error)+'</div>';
      html+='</div>';
    });
  }
  html+='</div>';
  html+='</div>';
  html+='<div class="auto-inline modal-footer" style="justify-content:center">';
  html+='<button class="btn btn-danger" onclick="clearRunLogs()">&#128465; 清空日志</button>';
  html+='<button class="btn btn-ghost" onclick="openRunLogs();this.closest(\'.modal-overlay\').remove()">🔄 刷新</button>';
  html+='<button class="btn btn-ghost" onclick="this.closest(\'.modal-overlay\').remove()">✖️ 关闭</button>';
  html+='</div></div>';
  overlay.innerHTML=html;
  document.body.appendChild(overlay);
}

function clearRunLogs(){
  if(!confirm('确定清空检测日志？'))return;
  post('/api/logs/clear',{token:getUserToken()},function(err,res){
    if(err||res.error){toast(err||res.error||'清空失败');return}
    var modal=document.querySelector('.modal-overlay.show');
    if(modal)modal.remove();
    showRunLogsModal(res.logs||[]);
    toast('检测日志已清空');
  });
}

var repoLinkToken='';

function repoExportQuery(){
  var parts=[];
  var usable=document.getElementById('repoOnlyUsable');
  var socks4=document.getElementById('repoExcludeSocks4');
  var shared=document.getElementById('repoExcludeShared');
  if(usable&&usable.checked)parts.push('usable=1');
  if(socks4&&socks4.checked)parts.push('exclude_socks4=1');
  if(shared&&shared.checked)parts.push('exclude_shared_ip=1');
  return parts.length?('?'+parts.join('&')):'';
}

function updateRepoExportLinks(){
  var query=repoExportQuery();
  var txt=document.getElementById('repoTxtLinkInput');
  var jsn=document.getElementById('repoJsonLinkInput');
  if(txt)txt.value=API_BASE+'/api/repo/'+repoLinkToken+'.txt'+query;
  if(jsn)jsn.value=API_BASE+'/api/repo/'+repoLinkToken+'.json'+query;
  var note=document.getElementById('repoExportNote');
  if(note)note.textContent=query?('已加过滤：'+query.slice(1)):'当前是全部代理（未加过滤）';
}

function syncRepoToServer(repoOverride){
  if(!requireAuthenticatedUI())return;
  var repo=compactRepo(repoOverride||loadRepo());
  var token=getUserToken();
  saveRepoRequest(repo,'merge',getRepoBaseCount(repo),function(err,res){
    if(res&&res.stale_repo){
      toast(res.error||'云端仓库已更新，正在刷新');
      loadRepoFromServer();
      return;
    }
    if(!err&&res&&res.ok){
      rememberRepoSync(res.count,res.repo_revision);
      updateCloudRepoCount();
    }
  });
}

function syncRepoReplace(repo,baseCount,callback){
  if(!requireAuthenticatedUI())return;
  repo=compactRepo(repo);
  saveRepoRequest(repo,'replace',baseCount,function(err,res){
    if(err){if(callback)callback(err);return}
    if(res&&res.stale_repo){
      toast(res.error||'云端仓库已更新，正在刷新');
      loadRepoFromServer(function(){if(callback)callback(null,res)},{replaceEmpty:true});
      return;
    }
    if(res&&res.ok)rememberRepoSync(res.count,res.repo_revision);
    if(callback)callback(null,res);
  });
}

function markRepoManuallyCleared(){
  try{localStorage.setItem(REPO_CLEARED_KEY,'1')}catch(e){}
}

function loadRepoFromServer(callback,options){
  options=Object.assign({replaceEmpty:true},options||{});
  var token=getUserToken(),identityEpoch=workspaceEpoch;
  function readRevision(xhr){
    var header=xhr.getResponseHeader?xhr.getResponseHeader('X-Repo-Revision'):null;
    if(header!==null&&header!==''&&Number.isFinite(Number(header)))return Number(header);
    // 保存后的回读带了 fallbackRevision：代理剥掉响应头时不至于把已知版本号清零。
    return options.fallbackRevision===undefined?null:options.fallbackRevision;
  }
  // 统一的回写入口。expectedGeneration / requireSource 只有"保存后回读"才带：
  // 加载期间用户若又改了仓库（代次变了）就放弃回写，不能让云端旧快照盖掉新编辑；
  // requireSource='json' 时只认 JSON 快照——txt 兜底只有地址（grade='?'、没有 latency 与上行读数），
  // 拿它覆盖本地缓存等于把 grade/latency/up_kbps 一起抹成占位值。
  function applyRepo(repo,count,revision,updateCount,source){
    if(options.expectedGeneration!==undefined&&options.expectedGeneration!==repoCacheGeneration)return false;
    if(options.expectedSaveSequence!==undefined&&options.expectedSaveSequence!==repoSaveSequence)return false;
    if(options.requireSource&&options.requireSource!==source)return false;
    saveRepo(repo,{sync:false,revision:revision});
    rememberRepoSync(count,revision);
    if(updateCount!==false)updateCloudRepoCount();
    renderRepo();
    return true;
  }
  function tryLoadJson(t,cb){
    var xhr=new XMLHttpRequest();
    xhr.open('GET',API_BASE+'/api/repo/'+t+'.json',true);
    xhr.onload=function(){
      if(identityEpoch!==workspaceEpoch||token!==getUserToken()||!authenticated)return;
      if(xhr.status===200){
        try{
          var data=JSON.parse(xhr.responseText);
          var revision=readRevision(xhr);
          if(Array.isArray(data)&&(data.length>0||revision!==null)){cb(data.length,data,null,revision,'json');return}
        }catch(e){}
        // Fallback to txt
        tryLoadTxt(t,cb);
      }else if(xhr.status===503){cb(0,null,'仓库状态损坏，保留缓存');}
      else{tryLoadTxt(t,cb)}
    };
    xhr.onerror=function(){if(identityEpoch===workspaceEpoch)tryLoadTxt(t,cb)};
    xhr.send();
  }
  function tryLoadTxt(t,cb){
    var xhr=new XMLHttpRequest();
    xhr.open('GET',API_BASE+'/api/repo/'+t+'.txt',true);
    xhr.onload=function(){
      if(xhr.status===200){
        var text=xhr.responseText.trim();
        if(!text){cb(0,[],null,readRevision(xhr),'empty');return}
        var lines=text.split('\n').filter(function(l){return l.trim()});
        var repo=lines.map(function(p){return {proxy:p,grade:'?',latency:null,ip:null,country:null,ip_type:null,service_reachable:null,api_reachable:null,cf_bypass:false,recommended_use:'generic',target_profile:'generic',target_name:'常规代理检测',added:Date.now()}});
        cb(repo.length,repo,null,readRevision(xhr),'txt');
      }else if(xhr.status===404){cb(0)}
      else{cb(0,null,'读取失败')}
    };
    xhr.onerror=function(){cb(0,null,'网络错误')};
    xhr.send();
  }
  // 第 5 个参数是数据来源：'json'（完整快照）| 'txt'（只有地址的兜底）| 'empty'（空仓库）。
  // 既有调用点忽略它即可，行为不变。
  tryLoadJson(token,function(count,repo,err,revision,source){
    if(identityEpoch!==workspaceEpoch||token!==getUserToken()||!authenticated)return;
    if(err){
      // 保存后的后台回读是静默的：失败只保留本地缓存，不打扰用户。
      if(!options.silent)toast('云端仓库读取失败，保留本地缓存');
      if(callback)callback(0);
      return;
    }
    if(count>0){
          applyRepo(repo,count,revision,undefined,source);
          if(callback)callback(count,source);
    }else{
      if(options.replaceEmpty){
        applyRepo([],0,revision,false,source);
        if(callback)callback(0,source);
        return;
      }
      if(!options.fallbackDefault||token==='default'){
        if(callback)callback(0,source);
        return;
      }
      tryLoadJson('default',function(count2,repo2,err2,revision2,source2){
        if(count2>0){
          applyRepo(repo2,count2,null,undefined,source2);
          if(callback)callback(count2,source2);
        }else{
          if(callback)callback(0,source2);
        }
      });
    }
  });
}
var RESULTS_KEY='proxy_checker_results';
var CHECKED_KEY='proxy_checker_checked';
var detectMode=localStorage.getItem('proxy_checker_detect_mode')||'skip'; // 'skip' or 'force'
var checkRecordsHistory=false; // 本次手动检测是否按 skip 语义写入检测历史
var checkedProxies=new Set();
var checkedSyncTimer=null;
var checkedIncremental=false,checkedPending=new Set(),checkedSyncBusy=false;
var checkedClearPending=false,checkedClearVersion=0,checkedLocalTimer=null;

function persistCheckedSync(){
  try{localStorage.setItem(CHECKED_KEY+':pending',JSON.stringify({pending:Array.from(checkedPending),
      clear:checkedClearPending,version:checkedClearVersion}))}catch(e){}
}
function loadCheckedLocal(){
  try{
    var sync=JSON.parse(localStorage.getItem(CHECKED_KEY+':pending'))||{};
    checkedPending=new Set(Array.isArray(sync.pending)?sync.pending:[]);
    checkedClearPending=sync.clear===true;
    checkedClearVersion=Number(sync.version)||0;
    var arr=JSON.parse(localStorage.getItem(CHECKED_KEY))||[];
    checkedProxies=new Set(checkedClearPending?checkedPending:arr);
    checkedPending.forEach(function(p){checkedProxies.add(p)});
  }catch(e){checkedProxies=new Set()}
}
function saveCheckedLocal(){
  if(checkedLocalTimer)return;
  checkedLocalTimer=setTimeout(function(){
    checkedLocalTimer=null;
    persistCheckedSync();
    try{localStorage.setItem(CHECKED_KEY,JSON.stringify([...checkedProxies]))}catch(e){}
  },3000);
}
function syncCheckedToServer(delay){
  if(checkedSyncBusy||checkedSyncTimer)return;
  if(checkedIncremental&&!checkedClearPending&&!checkedPending.size)return;
  checkedSyncTimer=setTimeout(function(){
    checkedSyncTimer=null;
    var clearing=checkedClearPending,version=checkedClearVersion;
    var arr=clearing?[]:checkedIncremental?Array.from(checkedPending).slice(0,1000):Array.from(checkedProxies).slice(-50000);
    checkedSyncBusy=true;
    post(checkedIncremental&&!clearing?'/api/checked/append':'/api/checked/save',{proxies:arr,token:getUserToken()},function(err,res){
      checkedSyncBusy=false;
      if(!err&&res&&res.ok&&version===checkedClearVersion){
        if(clearing)checkedClearPending=false;
        else arr.forEach(function(p){checkedPending.delete(p)});
        persistCheckedSync();
      }
      if(checkedClearPending||checkedPending.size)syncCheckedToServer(err||!res||!res.ok?5000:100);
    },30000);
  },delay||5000);
}
function loadCheckedFromServer(callback){
  var token=getUserToken();
  var version=checkedClearVersion;
  var xhr=new XMLHttpRequest();
  xhr.open('GET',API_BASE+'/api/checked/'+token+'.txt',true);
  xhr.onload=function(){
    if(version!==checkedClearVersion){if(callback)callback(0);return}
    if(xhr.status===200){
      var lines=xhr.responseText.split('\n').map(function(l){return l.trim()}).filter(Boolean);
      if(!checkedClearPending){
        var confirmed=new Set(lines);
        checkedProxies.forEach(function(p){if(!confirmed.has(p))checkedPending.add(p)});
        lines.forEach(function(p){checkedProxies.add(p);checkedPending.delete(p)});
      }
      persistCheckedSync();
      saveCheckedLocal();
      if(checkedClearPending||checkedPending.size)syncCheckedToServer();
      if(callback)callback(lines.length);
    }else{if(callback)callback(0)}
  };
  xhr.onerror=function(){if(callback)callback(0)};
  xhr.send();
}
function markChecked(proxy){
  if(checkedProxies.has(proxy))return false;
  checkedProxies.add(proxy);
  checkedPending.add(proxy);
  return true;
}
function shouldRecordChecked(force,mode){return !force&&mode==='skip'}
function markCheckedBatch(proxies){
  var changed=false;
  proxies.forEach(function(p){changed=markChecked(p)||changed});
  return changed;
}
function isChecked(proxy){return checkedProxies.has(proxy)}
function getCheckedCount(){return checkedProxies.size}

function setDetectMode(mode){
  detectMode=mode;
  localStorage.setItem('proxy_checker_detect_mode',mode);
  document.getElementById('detectDropdown').classList.remove('open');
  var label=document.getElementById('detectBtnLabel');
  if(mode==='skip'){label.textContent='跳过已检测'}
  else{label.textContent='强制检测全部'}
  updateSkipBadge();
}
function toggleDetectMenu(){
  document.getElementById('detectDropdown').classList.toggle('open');
}
document.addEventListener('click',function(e){
  if(!e.target.closest('.detect-dropdown'))document.getElementById('detectDropdown').classList.remove('open');
});
function updateSkipBadge(){
  var badge=document.getElementById('skipBadge');
  var count=getCheckedCount();
  if(detectMode==='skip'&&count>0){
    badge.style.display='inline';
    badge.textContent=count+'个已检测';
  }else{
    badge.style.display='none';
  }
}
function clearCheckedHistory(){
  if(!getCheckedCount()){toast('检测记录为空');return}
  if(!confirm('确定清空检测记录？清空后所有代理将被重新检测。'))return;
  checkedProxies.clear();
  checkedPending.clear();
  checkedClearVersion++;
  checkedClearPending=true;
  persistCheckedSync();
  saveCheckedLocal();
  syncCheckedToServer();
  updateSkipBadge();
  toast('检测记录已清空');
}

// Initialize detect mode UI
(function(){
  var label=document.getElementById('detectBtnLabel');
  if(detectMode==='force'){label.textContent='强制检测全部'}
  else{label.textContent='跳过已检测'}
})();

function withResultsDB(callback){
  if(!window.indexedDB){callback(null);return}
  if(resultsCacheDB){callback(resultsCacheDB);return}
  resultsCacheWaiters.push(callback);
  if(resultsCacheOpening)return;
  resultsCacheOpening=true;
  var answered=false;
  function finish(db){
    if(answered){if(db)db.close();return}
    answered=true;resultsCacheOpening=false;resultsCacheDB=db;
    var waiting=resultsCacheWaiters;resultsCacheWaiters=[];
    waiting.forEach(function(cb){cb(db)});
  }
  try{
    var request=window.indexedDB.open('proxy-checker-cache-v1',1);
    request.onupgradeneeded=function(){request.result.createObjectStore('results')};
    request.onsuccess=function(){
      request.result.onversionchange=function(){request.result.close();resultsCacheDB=null};
      finish(request.result);
    };
    request.onerror=request.onblocked=function(){finish(null)};
  }catch(e){finish(null)}
}

function fallbackResultsCache(key,value){
  // 降级时只缓存完整的小任务；大任务刷新后从服务器重新恢复，不能截断后误用游标。
  try{
    if(value.valid.length+value.unstable.length+value.invalid.length<=2000)localStorage.setItem(key,JSON.stringify(value));
    else localStorage.setItem(key,'{"valid":[],"unstable":[],"invalid":[]}');
  }catch(e){}
}

function saveResultsNow(){
  clearTimeout(resultsSaveTimer);resultsSaveTimer=null;
  var key=RESULTS_KEY,revision=resultsCacheRevision;
  var marker=null;
  try{marker=localStorage.getItem(key)}catch(e){}
  function currentWrite(){
    if(key!==RESULTS_KEY||revision!==resultsCacheRevision)return false;
    try{return localStorage.getItem(key)===marker}catch(e){return false}
  }
  var value={valid:V.slice(),unstable:U.slice(),invalid:F.slice()};
  withResultsDB(function(db){
    if(!currentWrite())return;
    if(!db){fallbackResultsCache(key,value);return}
    try{
      var tx=db.transaction('results','readwrite');
      tx.objectStore('results').put(value,API_BASE+'|'+key);
      tx.oncomplete=function(){
        if(!currentWrite())return;
        try{localStorage.removeItem(key)}catch(e){}
      };
      tx.onabort=tx.onerror=function(){
        if(currentWrite())fallbackResultsCache(key,value);
      };
    }catch(e){if(currentWrite())fallbackResultsCache(key,value)}
  });
}
function saveResults(){
  resultsCacheRevision++;
  if(!resultsSaveTimer)resultsSaveTimer=setTimeout(saveResultsNow,5000);
}
function clearResultsCache(){
  resultsCacheRevision++;
  clearTimeout(resultsSaveTimer);resultsSaveTimer=null;
  var key=RESULTS_KEY;
  // 小型空快照也是持久化清空标记：即使 IndexedDB 删除失败，刷新也不能恢复旧结果。
  try{localStorage.setItem(key,JSON.stringify({valid:[],unstable:[],invalid:[],
      cleared_generation:Date.now()+'_'+Math.random()}))}catch(e){}
  withResultsDB(function(db){
    if(db){try{db.transaction('results','readwrite').objectStore('results').delete(API_BASE+'|'+key)}catch(e){}}
  });
}
function loadSavedResults(callback){
  var key=RESULTS_KEY,revision=resultsCacheRevision,finished=false;
  function finish(value,legacy){
    if(finished)return;finished=true;
    if(key!==RESULTS_KEY||revision!==resultsCacheRevision){if(callback)callback(false);return}
    if(value){
      V=Array.isArray(value.valid)?value.valid:[];
      U=Array.isArray(value.unstable)?value.unstable:[];
      F=Array.isArray(value.invalid)?value.invalid:[];
      if(legacy)saveResultsNow();
    }
    if(callback)callback(!!value);
  }
  function legacy(){
    var value=null;
    try{value=JSON.parse(localStorage.getItem(key))}catch(e){}
    finish(value,true);
  }
  // 正常的 IDB 写入会删除旧快照；仍存在的本地快照表示待迁移、降级或清空，优先采用。
  try{if(localStorage.getItem(key)!==null){legacy();return}}catch(e){}
  withResultsDB(function(db){
    if(!db){legacy();return}
    try{
      var request=db.transaction('results','readonly').objectStore('results').get(API_BASE+'|'+key);
      request.onsuccess=function(){if(request.result)finish(request.result,false);else legacy()};
      request.onerror=legacy;
    }catch(e){legacy()}
  });
}

function restoreActiveSession(){
  var raw=localStorage.getItem(ACTIVE_SESSION_KEY);
  if(!raw)return false;
  var active;
  try{active=JSON.parse(raw)}catch(e){clearActiveSession();return false}
  if(!active||!active.session_id){clearActiveSession();return false}
  sid=active.session_id;
  currentTargetProfile=active.target_profile||currentTargetProfile;
  localStorage.setItem(TARGET_PROFILE_KEY,currentTargetProfile);
  if(active.input&&parseLines(proxyInput.value).length===0){
    proxyInput.value=active.input;
    updateProxyCount();
  }
  if(active.rounds)roundsSelect.value=String(normalizeRounds(active.rounds));
  if(active.max_concurrent&&concurrentInput){
    concurrentInput.value=String(normalizeConcurrent(active.max_concurrent));
    localStorage.setItem(CONCURRENT_KEY,concurrentInput.value);
  }
  // 刷新后恢复活动会话时，沿用启动时记录的“是否写检测历史”语义；
  // 旧版本存档没有该字段，按旧行为默认跟随 skip 模式。
  checkRecordsHistory=active.record_history===true||
    (active.record_history===undefined&&shouldRecordChecked(false,detectMode));
  updateTargetProfileUI();
  busy=true;
  totalCount=active.total||V.length+U.length+F.length;
  resultsIndex=V.length+U.length+F.length;
  checkBtn.disabled=true;
  document.getElementById('stopBtn').style.display="inline-flex";
  prog.style.display="block";
  var pct=totalCount>0?Math.round(resultsIndex/totalCount*100):0;
  progBar.style.width=pct+"%";
  statusText.textContent="已恢复检测进度 "+resultsIndex+"/"+totalCount;
  poll();
  return true;
}

function loadRepo(){
  if(repoCache)return repoCache;
  try{
    var snapshot=JSON.parse(localStorage.getItem(REPO_KEY+':snapshot'));
    if(snapshot&&Array.isArray(snapshot.repo)){
      repoCache=compactRepo(snapshot.repo);
      repoCacheRevision=typeof snapshot.revision==='number'?snapshot.revision:null;
    }else{
      repoCache=compactRepo(JSON.parse(localStorage.getItem(REPO_KEY))||[]);
      // 旧格式内容和元信息不是原子一对，不能把共享版本附给旧内容。
      repoCacheRevision=null;
    }
  }catch(e){repoCache=[];repoCacheRevision=null;}
  repoCacheGeneration++;
  return repoCache;
}
function saveRepo(repo,options){
  options=options||{};
  if(Object.prototype.hasOwnProperty.call(options,'revision')){
    repoCacheRevision=typeof options.revision==='number'?options.revision:null;
  }
  repoCache=compactRepo(repo);
  repoCacheGeneration++;
  var json=JSON.stringify(repoCache);
  var localSaved=false;
  try{
    localStorage.setItem(REPO_KEY+':snapshot',JSON.stringify({repo:repoCache,revision:repoCacheRevision}));
    localStorage.setItem(REPO_KEY,json);
    localSaved=true;
  }catch(e){
    try{
      localStorage.removeItem(RESULTS_KEY);
      localStorage.setItem(REPO_KEY+':snapshot',JSON.stringify({repo:repoCache,revision:repoCacheRevision}));
      localStorage.setItem(REPO_KEY,json);
      localSaved=true;
    }catch(e2){
      try{localStorage.removeItem(REPO_KEY);localStorage.removeItem(REPO_KEY+':snapshot')}catch(e3){}
      if(!saveRepo._quotaWarned){
        toast('仓库太大，本地缓存已跳过，仍会同步到云端');
        saveRepo._quotaWarned=true;
      }
    }
  }
  if(options.sync!==false){
    clearTimeout(saveRepo._timer);
    saveRepo._timer=setTimeout(function(){syncRepoToServer(repoCache)},1000);
  }
  return localSaved;
}

function resultToRepoItem(r){
  var item={
    proxy:r.proxy,
    grade:r.grade||'F',
    latency:r.latency,
    ip:r.ip,
    country:getResultCountry(r),
    ip_type:r.ip_type,
    service_reachable:r.service_reachable,
    api_reachable:r.api_reachable,
    cf_bypass:r.cf_bypass,
    recommended_use:r.recommended_use,
    target_profile:r.target_profile||currentTargetProfile,
    target_name:r.target_name||getTargetProfileInfo(currentTargetProfile).name,
    added:Date.now(),
    updated:Date.now()
  };
  // 手动检测的结果也要带读数入库（否则点完「检测」后这条线没有 up_kbps）。
  // 没测到就**不带这个键**：addRepoItems 用 Object.assign 合并，显式写 undefined
  // 会把仓库里已有的读数抹掉——「测不到」不能当成「没有读数」。
  if(r.up_kbps!==undefined&&r.up_kbps!==null)item.up_kbps=r.up_kbps;
  if(r.up_error)item.up_error=r.up_error;
  return item;
}

function addRepoItems(items){
  if(!items.length)return {added:0,updated:0};
  try{localStorage.removeItem(REPO_CLEARED_KEY)}catch(e){}
  var repo=loadRepo();
  var indexByProxy={};
  repo.forEach(function(p,i){indexByProxy[p.proxy]=i});
  var added=0;
  var updated=0;
  items.forEach(function(item){
    var idx=indexByProxy[item.proxy];
    if(idx===undefined){
      repo.push(item);
      indexByProxy[item.proxy]=repo.length-1;
      added++;
    }else{
      item.added=repo[idx].added||item.added;
      repo[idx]=Object.assign({},repo[idx],item);
      updated++;
    }
  });
  saveRepo(repo);
  renderRepo();
  return {added:added,updated:updated};
}

function addSingleResultToRepo(button){
  var proxy=button.dataset.p;
  var result=getResultByProxy(proxy);
  if(!result){toast('这个代理不在有效列表里');return}
  var changed=addRepoItems([resultToRepoItem(result)]);
  if(changed.added>0)toast('已添加到仓库，稍后自动同步云端');
  else toast('仓库已更新，稍后自动同步云端');
}

function proxyProto(value){
  var text=String(value||'');
  return text.indexOf('://')>0?text.split('://')[0].toLowerCase():'';
}

function repoPassesFilter(p,f){
  var g=p.grade||'F';
  var country=p.country?String(p.country).toUpperCase():'';
  if(f==='grade_a')return g==='A';
  if(f==='grade_b')return g==='B';
  if(f==='grade_c')return g==='C';
  if(f==='grade_d')return g==='D';
  if(f==='usable')return p.usable===true;
  if(f==='zcode')return auxReachable(p,'zcode');
  if(f==='shared')return p.ip_shared===true;
  if(f==='service')return p.service_reachable===true;
  if(f==='api')return p.api_reachable===true;
  if(f==='cf')return !!p.cf_bypass;
  if(f==='dc')return p.ip_type==='datacenter';
  if(f==='res')return p.ip_type==='residential';
  if(f==='country')return !!country;
  return true;
}

function renderRepo(){
  var repo=loadRepo();
  var list=document.getElementById('repoList');
  var cnt=document.getElementById('repoCount');
  cnt.textContent=repo.length;
  if(!repo.length){
    patchListRows(list,[{key:'empty',html:'<div class="empty">仓库为空，检测完成后可将代理添加到仓库</div>'}]);
    return;
  }
  var entries=[];
  var displayRepo=repo.map(function(p,i){return {item:p,index:i}}).sort(function(a,b){
    return (b.item.updated||b.item.added||0)-(a.item.updated||a.item.added||0);
  }).filter(function(entry){return repoPassesFilter(entry.item,activeFilter('#repoFilters'))});
  if(!displayRepo.length){
    patchListRows(list,[{key:'empty',html:'<div class="empty">当前筛选没有匹配的仓库代理</div>'}]);
    return;
  }
  var limit=resultRenderLimits.repo||RESULT_RENDER_BATCH;
  var visibleRepo=displayRepo.slice(0,limit);
  visibleRepo.forEach(function(entry){
    var html='';
    var p=entry.item;
    var i=entry.index;
    var gradeColors={'A':'#22c55e','B':'#10b981','C':'#eab308','D':'#f97316','F':'#ef4444'};
    var gradeLabels={'A':'最优','B':'目标可用','C':'基础可用','D':'不稳定','F':'失效','?':'待判断'};
    var g=p.grade||'F';
    var lat=p.latency?p.latency+'ms':'-';
    var spd=p.latency?(p.latency<1000?"speed-fast":p.latency<3000?"speed-mid":"speed-slow"):"";
    var country=p.country?String(p.country).toUpperCase():'';
    html+='<div class="proxy-item valid" data-lat="'+(p.latency||99999)+'" data-grade="'+g+'" data-service="'+(p.service_reachable===true?"y":"n")+'" data-api="'+(p.api_reachable===true?"y":"n")+'" data-cf="'+(p.cf_bypass?"y":"n")+'" data-ip-type="'+(p.ip_type||"")+'" data-country="'+(country?"y":"n")+'">'+
      '<div style="flex:1;min-width:0">'+
      '<div class="proxy-addr">'+esc(p.proxy)+'</div>'+
      '<div class="proxy-meta">'+
      (p.target_name?tagHTML('',esc(p.target_name),tagTitle('target',p.target_name),'background:rgba(255,255,255,.06);color:#aaa'):'')+
      tagHTML('','等级'+esc(g),getGradeTitle(g),'background:rgba(0,0,0,.3);color:'+(gradeColors[g]||'#888')+';font-weight:700')+
      (p.recommended_use?tagHTML('tag-ok',esc(getRecommendedUseLabel(p.recommended_use)),getRecommendedUseTitle(p.recommended_use)):'')+
      (p.service_reachable===true?tagHTML('tag-ok','服务可达',tagTitle('service_ok')):'')+
      (p.api_reachable===true?tagHTML('tag-ok','API域名可达',tagTitle('api_ok')):'')+
      (country?tagHTML('tag-country','国家: '+esc(country),tagTitle('country')):'')+
      (p.ip_type==='datacenter'?tagHTML('tag-dc','机房',getIpTypeTitle(p.ip_type)):p.ip_type==='residential'?tagHTML('tag-res','住宅',getIpTypeTitle(p.ip_type)):'')+
      (p.cf_bypass?tagHTML('tag-cf','网页CF未拦截',tagTitle('cf_ok')):'')+
      (p.aux_reachable?tagHTML(auxReachable(p,'zcode')?'tag-ok':'tag-fail','&#128279; ZCode入口'+(auxReachable(p,'zcode')?'可达':'不可达'),tagTitle(auxReachable(p,'zcode')?'aux_ok':'aux_fail')):'')+
      (p.usable===true?tagHTML('tag-ok','&#127919; 本档可用',tagTitle('usable_ok')):p.usable===false?tagHTML('tag-fail','&#127919; 本档不可用',tagTitle('usable_bad')):'')+
      (p.pass_streak>1?tagHTML('','&#128200; 连续'+esc(p.pass_streak)+'轮',tagTitle('streak'),'background:rgba(34,197,94,.15);color:#22c55e'):'')+
      (p.ip_shared?tagHTML('','&#128101; 共享出口',tagTitle('shared_ip'),'background:rgba(234,179,8,.15);color:#eab308'):'')+
      (p.protocol_note?tagHTML('','&#9888; '+esc(proxyProto(p.proxy))+' 协议',tagTitle('protocol_note'),'background:rgba(234,179,8,.15);color:#eab308'):'')+
      '</div></div>'+
      '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0">'+
      (p.latency?tagHTML('tag-lat','<span class="speed-dot '+spd+'"></span>'+esc(lat),tagTitle('latency')):'')+
      tagHTML('tag-ok',esc(gradeLabels[g]||''),getFinalBadgeTitle(g,g==='D'?'unstable':g==='F'?'invalid':'valid'))+
      '<button class="copy-btn" style="opacity:0.6" onclick="event.stopPropagation();clip(this)" data-p="'+esc(p.proxy)+'">📋 复制</button>'+
      '<button class="copy-btn" style="opacity:0.6;color:#ef4444" onclick="event.stopPropagation();removeFromRepo('+i+')">🗑 删除</button>'+
      '</div></div>';
    entries.push({key:'repo:'+proxyKeyValue(p.proxy),html:html});
  });
  if(displayRepo.length>visibleRepo.length){
    entries.push({key:'more',html:'<div class="list-more"><span>已渲染 '+visibleRepo.length+' / '+displayRepo.length+' 条，复制/导出仍会处理全部仓库</span><button class="btn btn-ghost" onclick="showMoreResults(\'repo\')">➕ 显示更多</button></div>'});
  }
  patchListRows(list,entries);
  list.style.maxHeight='420px';
  list.style.overflowY='auto';
}

function removeFromRepo(idx){
  var repo=loadRepo();
  var baseCount=getRepoBaseCount(repo);
  repo.splice(idx,1);
  saveRepo(repo,{sync:false});
  renderRepo();
  syncRepoReplace(repo,baseCount,function(err,res){
    if(err){toast('删除同步失败: '+err);return}
    if(res&&res.stale_repo)return;
    toast('已从仓库移除');
  });
}

function exportRepo(){
  var repo=loadRepo();
  if(!repo.length){toast('仓库为空');return}
  var lines=repo.map(function(p){return p.proxy}).join("\n");
  var b=new Blob([lines],{type:'text/plain'});
  var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='proxy-repo-'+Date.now()+'.txt';a.click();
  toast('已导出 '+repo.length+' 个代理');
}

function copyRepo(){
  var repo=loadRepo();
  if(!repo.length){toast('仓库为空');return}
  copyText(repo.map(function(p){return p.proxy}).join("\n"));
  toast("已复制 "+repo.length+" 个代理");
}

function recheckRepo(){
  if(busy){toast('正在检测中，请先停止当前任务');return}
  var repo=loadRepo();
  if(!repo.length){toast('仓库为空');return}
  var proxies=repo.map(function(p){return p.proxy}).filter(function(p){return p&&p.trim()});
  if(!proxies.length){toast('仓库没有可检测的代理');return}
  proxyInput.value=proxies.join("\n");
  updateProxyCount();
  switchTab('valid');
  startCheck({force:true});
}

function restoreRepoFromCloud(){
  if(!requireAuthenticatedUI())return;
  document.getElementById('repoCloudDropdown').classList.remove('open');
  var local=loadRepo();
  if(local.length>0 && !confirm('清空本地仓库并从云端恢复？'))return;
  saveRepo([],{sync:false});
  rememberRepoSync(0);
  renderRepo();
  loadRepoFromServer(function(count){
    if(count>0){
      try{localStorage.removeItem(REPO_CLEARED_KEY)}catch(e){}
      toast('已从云端恢复 '+count+' 个代理');
    }else{
      markRepoManuallyCleared();
      toast('云端没有仓库数据，已清空本地仓库');
    }
  },{replaceEmpty:true});
}

function toggleRepoIO(){
  document.getElementById('repoIODropdown').classList.toggle('open');
}
function toggleRepoCloud(){
  document.getElementById('repoCloudDropdown').classList.toggle('open');
  updateCloudRepoCount();
}
function toggleRepoClear(){
  document.getElementById('repoClearDropdown').classList.toggle('open');
}
document.addEventListener('click',function(e){
  if(!e.target.closest('#repoIODropdown'))document.getElementById('repoIODropdown').classList.remove('open');
  if(!e.target.closest('#repoCloudDropdown'))document.getElementById('repoCloudDropdown').classList.remove('open');
  if(!e.target.closest('#repoClearDropdown')){
    var clearDropdown=document.getElementById('repoClearDropdown');
    if(clearDropdown)clearDropdown.classList.remove('open');
  }
});

function fetchCloudRepo(callback){
  var token=getUserToken();
  function tryJson(t,cb){
    var xhr=new XMLHttpRequest();
    xhr.open('GET',API_BASE+'/api/repo/'+t+'.json',true);
    xhr.onload=function(){
      if(xhr.status===200){
        try{
          var data=JSON.parse(xhr.responseText);
          if(Array.isArray(data)){cb(compactRepo(data));return}
        }catch(e){}
      }
      tryTxt(t,cb);
    };
    xhr.onerror=function(){tryTxt(t,cb)};
    xhr.send();
  }
  function tryTxt(t,cb){
    var xhr=new XMLHttpRequest();
    xhr.open('GET',API_BASE+'/api/repo/'+t+'.txt',true);
    xhr.onload=function(){
      if(xhr.status===200){
        var lines=xhr.responseText.split('\n').map(function(l){return l.trim()}).filter(Boolean);
        cb(compactRepo(lines.map(function(proxy){return {proxy:proxy}})));
      }else{
        cb([]);
      }
    };
    xhr.onerror=function(){cb([])};
    xhr.send();
  }
  tryJson(token,function(repo){
    callback(repo);
  });
}

function updateCloudRepoCount(){
  var badge=document.getElementById('repoCloudCount');
  if(!badge)return;
  badge.textContent='读取中';
  fetchCloudRepo(function(repo){
    badge.textContent=repo.length+' 个';
  });
}

function saveRepoToCloud(){
  if(!requireAuthenticatedUI())return;
  document.getElementById('repoCloudDropdown').classList.remove('open');
  try{localStorage.removeItem(REPO_CLEARED_KEY)}catch(e){}
  var repo=loadRepo();
  if(!repo.length){toast('仓库为空，无需保存');return}
  var token=getUserToken();
  saveRepoRequest(repo,'merge',getRepoBaseCount(repo),function(err,res){
    if(err){toast('保存失败: '+err);return}
    if(res&&res.stale_repo){
      toast(res.error||'云端仓库已更新，正在刷新');
      loadRepoFromServer();
      return;
    }
    if(res&&res.ok){
      rememberRepoSync(res.count,res.repo_revision);
      updateCloudRepoCount();
      toast('已保存 '+res.count+' 个代理到云端');
    }
  });
}

function clearRepoByGrade(grade){
  var repo=loadRepo();
  if(!repo.length){toast('仓库已经是空的');return}
  var target=grade==='ALL'?'全部':('等级 '+grade);
  var next=grade==='ALL'?[]:repo.filter(function(item){return (item.grade||'?')!==grade});
  var removed=repo.length-next.length;
  if(!removed){toast('没有可清空的 '+target+' 代理');return}
  if(!confirm('确定清空 '+target+' 代理？会同步更新云端仓库和 TXT / JSON 链接。'))return;
  document.getElementById('repoClearDropdown').classList.remove('open');
  var baseCount=getRepoBaseCount(repo);
  saveRepo(next,{sync:false});
  if(grade==='ALL')markRepoManuallyCleared();
  renderRepo();
  syncRepoReplace(next,baseCount,function(err,res){
    if(err){toast('清空同步失败: '+err);return}
    if(res&&res.stale_repo)return;
    updateCloudRepoCount();
    toast('已清空 '+removed+' 个 '+target+' 代理');
  });
}

function clearRepo(){
  clearRepoByGrade('ALL');
}

function importRepoTxt(input){
  try{localStorage.removeItem(REPO_CLEARED_KEY)}catch(e){}
  var file=input.files[0];
  if(!file)return;
  var reader=new FileReader();
  reader.onload=function(e){
    var text=e.target.result;
    var lines=text.split("\n").map(function(l){return l.trim()}).filter(function(l){return l.length>0&&!l.startsWith("#")});
    if(!lines.length){toast("文件中没有有效的代理");return}
    var repo=loadRepo();
    var existingSet={};
    repo.forEach(function(p){existingSet[p.proxy]=true});
    var added=0;
    lines.forEach(function(proxy){
      if(!existingSet[proxy]){
        repo.push({proxy:proxy,grade:"?",latency:null,ip:null,country:null,ip_type:null,service_reachable:null,api_reachable:null,cf_bypass:false,recommended_use:'generic',target_profile:'generic',target_name:'常规代理检测',added:Date.now()});
        existingSet[proxy]=true;
        added++;
      }
    });
    saveRepo(repo);
    renderRepo();
    toast("已导入 "+added+" 个代理到仓库"+(added<lines.length?"（跳过 "+(lines.length-added)+" 个重复）":""));
  };
  reader.readAsText(file);
  input.value="";
}

function exportRepoJson(){
  var repo=loadRepo();
  if(!repo.length){toast('仓库为空');return}
  var json=JSON.stringify(compactRepo(repo),null,2);
  var b=new Blob([json],{type:'application/json'});
  var a=document.createElement('a');
  a.href=URL.createObjectURL(b);
  a.download='proxy-repo-'+Date.now()+'.json';
  a.click();
  toast('已导出 '+repo.length+' 个代理 JSON');
}

function importRepoJson(input){
  try{localStorage.removeItem(REPO_CLEARED_KEY)}catch(e){}
  var file=input.files[0];
  if(!file)return;
  var reader=new FileReader();
  reader.onload=function(e){
    var data;
    try{data=JSON.parse(e.target.result)}catch(err){toast('JSON 格式不正确');input.value='';return}
    if(!Array.isArray(data)){toast('JSON 必须是代理数组');input.value='';return}
    var incoming=compactRepo(data.map(function(item){return typeof item==='string'?{proxy:item}:item}));
    if(!incoming.length){toast('JSON 中没有有效代理');input.value='';return}
    var repo=loadRepo();
    var indexByProxy={};
    repo.forEach(function(item,i){indexByProxy[item.proxy]=i});
    var added=0;
    var updated=0;
    incoming.forEach(function(item){
      var idx=indexByProxy[item.proxy];
      if(idx===undefined){
        repo.push(item);
        indexByProxy[item.proxy]=repo.length-1;
        added++;
      }else{
        item.added=repo[idx].added||item.added;
        repo[idx]=Object.assign({},repo[idx],item);
        updated++;
      }
    });
    saveRepo(repo);
    renderRepo();
    toast('已导入 JSON: 新增 '+added+' 个，更新 '+updated+' 个');
    input.value='';
  };
  reader.readAsText(file);
}

// 先获得已登录的服务端身份，再恢复缓存、仓库和任务，不能与 capabilities 请求抢跑。
function restoreWorkspaceData(){
  renderRepo();
  loadCheckedLocal();
  if(checkedClearPending||checkedPending.size)syncCheckedToServer();
  updateSkipBadge();
  loadCheckedFromServer(function(count){
    if(count>0){updateSkipBadge();toast('从服务器恢复 '+count+' 条检测记录')}
  });
  var repoClearedManually=localStorage.getItem(REPO_CLEARED_KEY);
  if(serverWorkspaceToken||(!repoClearedManually&&!loadRepo().length)){
    // 单人工作区以服务端为准，即使本地有旧缓存也刷新，空仓库同样可以同步。
    loadRepoFromServer(function(count){
      if(count>0){toast('从服务器恢复 '+count+' 个仓库代理')}
    },{replaceEmpty:!!serverWorkspaceToken});
  }
  loadSavedResults(function(restored){
  if(restored){
    var all=V.concat(U).concat(F);
    if(all.length>0){
      resetResultRenderLimits('results');
      renderResultLists();
      updateStats();
      statusText.textContent="已恢复 "+all.length+" 条历史结果";
    }
  }
  if(!busy)restoreActiveSession();
  });
}

// Get repo link — sync to server and show URL
function getRepoLink(button){
  if(!requireAuthenticatedUI())return;
  var repo=loadRepo();
  if(!repo.length){toast('仓库为空');return}
  var token=getUserToken();
  var btn=button||(typeof event!=='undefined'?event.target:null);
  if(btn){
    btn.innerHTML='&#128279; 同步中...';
    btn.disabled=true;
  }
  saveRepoRequest(repo,'merge',getRepoBaseCount(repo),function(err,res){
    if(btn){
      btn.innerHTML='&#128279; 仓库链接';
      btn.disabled=false;
    }
    if(res&&res.stale_repo){
      toast(res.error||'云端仓库已更新，正在刷新');
      loadRepoFromServer();
      return;
    }
    if(err||!res||res.error){toast('同步失败: '+(err||(res&&res.error)||'无响应'));return}
    rememberRepoSync(res.count,res.repo_revision);
    repoLinkToken=token;
    var txtUrl=API_BASE+'/api/repo/'+token+'.txt';
    var jsonUrl=API_BASE+'/api/repo/'+token+'.json';
    copyText(txtUrl);
    toast('链接已复制 ('+res.count+'个代理)');
    var overlay=document.createElement('div');
    overlay.className='modal-overlay show';
    overlay.onclick=function(e){if(e.target===overlay)overlay.remove()};
    var html='<div class="modal-box" style="max-width:620px">';
    html+='<div class="modal-icon" style="background:linear-gradient(135deg,rgba(96,165,250,.15),rgba(96,165,250,.05));border-color:rgba(96,165,250,.2)">&#128279;</div>';
    html+='<h3>仓库链接</h3>';
    html+='<p style="margin-bottom:16px">TXT 适合直接给代理工具订阅，JSON 保留等级、国家、用途等完整信息。</p>';
    html+='<label style="display:block;text-align:left;color:#888;font-size:12px;font-weight:700;margin-bottom:6px">TXT 链接</label>';
    html+='<input id="repoTxtLinkInput" readonly value="'+txtUrl+'" style="width:100%;padding:12px 14px;background:#0d0d1a;border:1px solid rgba(255,255,255,.1);border-radius:10px;color:#e0e0e0;font-family:monospace;font-size:12px;margin-bottom:12px">';
    html+='<label style="display:block;text-align:left;color:#888;font-size:12px;font-weight:700;margin-bottom:6px">JSON 链接</label>';
    html+='<input id="repoJsonLinkInput" readonly value="'+jsonUrl+'" style="width:100%;padding:12px 14px;background:#0d0d1a;border:1px solid rgba(255,255,255,.1);border-radius:10px;color:#e0e0e0;font-family:monospace;font-size:12px;margin-bottom:14px">';
    html+='<div style="text-align:left;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:12px 14px;margin-bottom:18px">';
    html+='<div style="color:#888;font-size:12px;font-weight:700;margin-bottom:8px">导出过滤（可选，勾选后链接自动带上参数）</div>';
    html+='<label style="display:flex;align-items:center;gap:8px;color:#ccc;font-size:13px;margin-bottom:6px"><input type="checkbox" id="repoOnlyUsable" onchange="updateRepoExportLinks()"> 只要本档可用的（usable）</label>';
    html+='<label style="display:flex;align-items:center;gap:8px;color:#ccc;font-size:13px;margin-bottom:6px"><input type="checkbox" id="repoExcludeSocks4" onchange="updateRepoExportLinks()"> 排除 socks4（部分客户端不支持）</label>';
    html+='<label style="display:flex;align-items:center;gap:8px;color:#ccc;font-size:13px"><input type="checkbox" id="repoExcludeShared" onchange="updateRepoExportLinks()"> 排除共享出口（同一 IP 多条线路）</label>';
    html+='<div id="repoExportNote" style="color:#666;font-size:11px;margin-top:8px">当前是全部代理（未加过滤）</div>';
    html+='</div>';
    html+='<div style="display:flex;gap:10px;justify-content:center">';
    html+='<button class="btn btn-ghost" onclick="navigator.clipboard.writeText(document.getElementById(\'repoTxtLinkInput\').value);toast(\'已复制TXT链接\')">📋 复制TXT</button>';
    html+='<button class="btn btn-ghost" onclick="navigator.clipboard.writeText(document.getElementById(\'repoJsonLinkInput\').value);toast(\'已复制JSON链接\')">📋 复制JSON</button>';
    html+='<button class="btn btn-primary" onclick="this.closest(\'.modal-overlay\').remove()">✖️ 关闭</button>';
    html+='</div></div>';
    overlay.innerHTML=html;
    document.body.appendChild(overlay);
    document.getElementById('repoTxtLinkInput').select();
  });
}

// ============================================================
// Fetch free proxies from external sources
// ============================================================
var fetchSources=[];
var fetchMenu=document.getElementById('fetchMenu');
var fetchDropdown=document.getElementById('fetchDropdown');

function initFetchMenu(){
  post('/api/capabilities',{},function(err,res){
    if(err||!res)return;
    if(!res.fetch_proxies)return;
    fetchSources=res.proxy_sources||[];
    if(!fetchSources.length)return;
    var html='<div class="fetch-menu-item" onclick="doFetchProxies(\'all\')">&#9889; 一键拉取所有免费代理</div>';
    fetchSources.forEach(function(s){
      html+='<div class="fetch-menu-item" onclick="doFetchProxies(\''+esc(s.id)+'\')">'+esc(s.name)+'</div>';
    });
    fetchMenu.innerHTML=html;
    document.getElementById('fetchBtn').style.display='inline-flex';
  });
}
checkCapabilities();
initFetchMenu();

function toggleFetchMenu(){
  fetchDropdown.classList.toggle('open');
}
document.addEventListener('click',function(e){
  if(!e.target.closest('.fetch-dropdown'))fetchDropdown.classList.remove('open');
});

function doFetchProxies(sourceId){
  if(!requireAuthenticatedUI())return;
  fetchDropdown.classList.remove('open');
  var btn=document.getElementById('fetchBtn');
  var origText=btn.innerHTML;
  btn.innerHTML='&#8987; 拉取中...';
  btn.disabled=true;
  statusText.textContent='正在从 '+(sourceId==='all'?'所有免费代理源':sourceId)+' 拉取代理...';
  post('/api/fetch-proxies',{source:sourceId,limit:50000},function(err,res){
    btn.innerHTML=origText;
    btn.disabled=false;
    if(err){
      toast('拉取失败: '+err);
      statusText.textContent='';
      return;
    }
    if(res.error){
      toast('拉取失败: '+res.error);
      statusText.textContent='';
      return;
    }
    var proxyLines=res.proxies.map(function(p){return p.proxy});
    var existing=proxyInput.value.trim();
    if(existing){
      proxyInput.value=existing+'\n'+proxyLines.join('\n');
    }else{
      proxyInput.value=proxyLines.join('\n');
    }
    updateProxyCount();
    toast('已从 '+res.source+' 拉取 '+res.count+' 个代理');
    statusText.textContent='已追加 '+res.count+' 个代理';
  });
}
