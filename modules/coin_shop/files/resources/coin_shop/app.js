const requestId=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('')
const $=id=>document.getElementById(id)
const state={csrf:'',account:'',accounts:[],game:'',page:1,total:0,plans:[],view:'goods',planView:'active',detail:null,detailGeneration:0,generation:0,offset:0}
const labels={queued:'等待开放',preparing:'准备中',ready:'等待提交',submitting:'兑换中',succeeded:'兑换成功',failed:'未兑换',verification:'需安全验证',limited:'请求受限',unknown:'结果待确认',missed:'错过本批',cancelled:'已取消',acknowledged:'已核对'}
const GAME_ICONS={hk4e:'https://upload-bbs.mihoyo.com/game/ys/icon.png',nap:'https://upload-bbs.mihoyo.com/game/zzz/icon.png',hkrpg:'https://fastcdn.mihoyo.com/static-resource-v2/2025/09/09/6d67420c3de1b8308a3691471075b91e_8846301207260982621.png',bh3:'https://upload-bbs.mihoyo.com/game/bh3/app_icon.png',nxx:'https://upload-bbs.mihoyo.com/game/wd/icon.png',bh2:'https://upload-bbs.mihoyo.com/game/bh2/icon.png'}
const active=['queued','preparing','ready','submitting']
const fmt=n=>Number(n).toLocaleString('zh-CN')
const time=n=>n?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(n)):'暂未公布'
const now=()=>Date.now()+state.offset
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
function image(src,name){const n=el('img');n.alt=name||'';n.loading='lazy';if(/^https:\/\//.test(src||''))n.src=src;n.addEventListener('error',()=>{n.removeAttribute('src');n.alt='商品图片暂不可用'},{once:true});return n}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;setTimeout(()=>$('toast').hidden=true,4500)}
function error(message){$('message').textContent=message;$('message').hidden=false}
async function api(path,{body}={}){const response=await fetch('./api/'+path,{method:body?'POST':'GET',credentials:'same-origin',headers:body?{'Content-Type':'application/json','X-Shop-CSRF':state.csrf}:{},...(body?{body:JSON.stringify(body)}:{})});let data;try{data=await response.json()}catch{throw new Error('商城暂时无法连接，请稍后刷新。')}if(!data.ok){if(response.status===401){$('content').hidden=true;$('login-needed').hidden=false}throw new Error(data.message||'操作失败，请稍后重试。')}if(data.data?.now)state.offset=data.data.now-Date.now();return data.data}
function q(values){return new URLSearchParams(values).toString()}
function empty(container,text){container.replaceChildren(el('div','loading',text))}
function available(g){return (!g.start||g.start<=now())&&(!g.end||g.end>now())&&g.status==='online'&&(g.unlimited||g.stock>0)&&(!g.limit||g.exchanged<g.limit)}
function nextAt(g){return g.nextTime>now()?g.nextTime:g.start>now()?g.start:0}
function remaining(at){const sec=Math.max(0,Math.ceil((at-now())/1000));if(sec>86400)return `${Math.floor(sec/86400)}天${Math.floor(sec%86400/3600)}小时后开放`;if(sec>3600)return `${Math.floor(sec/3600)}小时${Math.floor(sec%3600/60)}分后开放`;return `${Math.floor(sec/60)}分${sec%60}秒后开放`}
function renderGoods(goods){const box=$('goods');box.replaceChildren();if(!goods.length){empty(box,'这个分区暂时没有商品，换个分区看看吧。');return}
 for(const good of goods){const card=el('article','good'),picture=el('div','good-picture');picture.append(image(good.image,good.name),el('span','good-badge',good.type===1?'心动周边':'游戏好礼'));card.append(picture,el('h3','good-name',good.name));const meta=el('div','good-meta'),price=el('span','price',fmt(good.price));price.append(el('small','', '米游币'));meta.append(price,el('span','stock',good.unlimited?'不限库存':good.stock>0?`余 ${fmt(good.stock)} 件`:'本批已兑完'));card.append(meta)
 const at=nextAt(good),note=el('p','time-note',at?`${time(at)} · 下一批 ${fmt(good.nextStock)} 件`:available(good)?'现在可兑，心动就带走':good.exchanged>=good.limit&&good.limit?'本账号已达到兑换上限':'下一批时间待官方公布');card.append(note)
 const button=el('button','primary'+(!available(good)?' reserve':''),available(good)?'看看详情 · 去兑换':at?'预约下一批':'查看商品详情');button.addEventListener('click',()=>openDetail(good.id));card.append(button);box.append(card)} }
function renderGames(games){const box=$('games');box.replaceChildren();const values=[{key:'',name:'全部好礼'},...games.map(g=>typeof g==='string'?{key:g,name:g}:{key:String(g.key||g.game||g.code||''),name:String(g.name||g.game_name||g.label||g.key||'')}).filter(g=>g.key&&g.key!=='all')];for(const item of values){const b=el('button',item.key===state.game?'selected':'');const badge=el('span','game-icon');if(GAME_ICONS[item.key])badge.append(image(GAME_ICONS[item.key],''));else if(item.key==='bbs'){const logo=el('img');logo.src='./mys-mascot.png';logo.alt='';badge.append(logo)}else badge.textContent='✿';b.append(badge,el('span','game-name',item.name.replace('崩坏：星穹铁道','星穹铁道')));b.addEventListener('click',()=>{state.game=item.key;state.page=1;loadGoods()});box.append(b)}}
async function loadGoods(){const generation=++state.generation,account=state.account;empty($('goods'),'正在读取米游社商品…');$('message').hidden=true;try{const data=await api('goods?'+q({accountId:account,game:state.game,page:state.page}));if(generation!==state.generation||account!==state.account)return;state.total=data.total;renderGoods(data.goods);renderGames(data.games);$('catalog-caption').textContent=`共 ${fmt(data.total)} 件好礼 · 库存与开放时间来自米游社`;$('page-label').textContent=`${state.page} / ${Math.max(1,Math.ceil(data.total/20))}`;$('previous').disabled=state.page<=1;$('next').disabled=state.page*20>=data.total}catch(e){if(generation===state.generation){empty($('goods'),'商品暂时无法加载');error(e.message)}}}
async function balance(){const account=state.account;try{const d=await api('points?'+q({accountId:account}));if(account===state.account){$('balance').replaceChildren(document.createTextNode(fmt(d.points)),el('small','','枚'))}}catch(e){error(e.message)}}
async function loadPlans(){const account=state.account;try{const d=await api('plans?'+q({accountId:account}));if(account!==state.account)return;state.plans=d.plans;renderPlans()}catch(e){error(e.message)}}
const planGroup=plan=>active.includes(plan.status)?'active':plan.status==='succeeded'?'succeeded':'history'
const planEmpty={active:'当前没有进行中的预约，去商城看看下一批好礼吧。',succeeded:'还没有兑换成功的记录。成功兑换后会显示在这里。',history:'暂无其他记录。未兑换、已取消和待确认的记录会保留在这里。'}
function setPlanView(view){state.planView=view;renderPlans()}
function renderPlans(){const box=$('plans');box.replaceChildren();const counts={active:0,succeeded:0,history:0};for(const plan of state.plans)counts[planGroup(plan)]++;$('plan-count').textContent=counts.active;for(const view of Object.keys(counts)){const button=$('plans-'+view);button.classList.toggle('selected',view===state.planView);button.setAttribute('aria-pressed',String(view===state.planView));$('plans-'+view+'-count').textContent=counts[view]}const unknown=state.plans.filter(p=>p.status==='unknown').length;$('plans-notice').hidden=!unknown;$('plans-notice').textContent=unknown?'有 '+unknown+' 条兑换结果待确认，请到“其他记录”核对。':'';const visible=state.plans.filter(p=>planGroup(p)===state.planView).sort((a,b)=>state.planView==='active'?a.at-b.at:(b.finishedAt||b.updatedAt||b.createdAt||b.at)-(a.finishedAt||a.updatedAt||a.createdAt||a.at));if(!visible.length){empty(box,planEmpty[state.planView]);return}for(const plan of visible){const row=el('article','plan'),main=el('div','plan-main');main.append(el('h3','',plan.name),el('p','',`${fmt(plan.price)} 米游币 · ${time(plan.at)}${plan.role?' · UID '+plan.role.uid:plan.addressLabel?' · '+plan.addressLabel:''}`),el('p','',plan.message));if(active.includes(plan.status)||plan.status==='unknown'){const actions=el('div','plan-actions'),button=el('button','text-button',plan.status==='unknown'?'我已核对官方兑换记录':'取消预约');button.addEventListener('click',async()=>{if(!confirm(plan.status==='unknown'?'请先到米游社确认是否已扣币、是否兑换成功。确认已核对后关闭此记录？':'取消这次预约？已提交的兑换无法撤回。'))return;button.disabled=true;try{await api(plan.status==='unknown'?'acknowledge':'cancel',{body:{id:plan.id,confirm:true}});await loadPlans()}catch(e){toast(e.message);button.disabled=false}});actions.append(button);main.append(actions)}row.append(image(plan.image,plan.name),main,el('span','plan-state',labels[plan.status]||plan.status));box.append(row)}}
async function openDetail(id){const account=state.account,generation=++state.detailGeneration;state.detail=null;$('detail-body').replaceChildren(el('div','loading','正在核对商品、余额与兑换目标…'));$('detail').showModal();try{const data=await api('detail?'+q({accountId:account,goodsId:id}));if(account!==state.account||generation!==state.detailGeneration||!$('detail').open)return;state.detail={...data,account,requests:{now:requestId(),next:requestId()}};renderDetail()}catch(e){if(generation!==state.detailGeneration)return;$('detail-body').replaceChildren(el('div','message',e.message))}}
function renderDetail(){const {good,points,roles,addresses,targetType}=state.detail,isAccount=targetType==='account',body=$('detail-body');body.replaceChildren();const head=el('div','detail-head'),heading=el('div');heading.append(el('h2','',good.name),el('span','price',fmt(good.price)+' 米游币'));head.append(image(good.image,good.name),heading);body.append(head,el('p','detail-info',`可用余额 ${fmt(points)} 枚 · ${good.unlimited?'不限库存':'当前库存 '+fmt(good.stock)+' 件'}\n${nextAt(good)?'下一批 '+time(nextAt(good))+'（北京时间）':''}`),el('div','detail-description',good.description||'兑换条件以米游社官方商城商品说明为准。'))
 const label=el('label','target-label',isAccount?'接收奖励的米游社账号':good.type===1?'选择收货地址':'选择接收奖励的游戏角色'),select=el('select');select.id='target';const targets=isAccount?[{label:state.accounts.find(a=>a.id===state.detail.account)?.label||'当前米游社账号'}]:good.type===1?addresses:roles;if(!isAccount)select.append(new Option('请选择',''));select.disabled=isAccount;for(let i=0;i<targets.length;i++){const t=targets[i];select.append(new Option(isAccount||good.type===1?t.label:`${t.nickname||'角色'} · ${t.regionName||t.region} · ${t.uid}`,String(i)))}label.append(select);body.append(label);if(isAccount)body.append(el('p','detail-info','兑换后发放至当前米游社账号，无需绑定游戏角色。'));if(!targets.length)body.append(el('p','message',good.type===1?'请先在米游社官方商城添加收货地址，再刷新。':'当前账号没有对应游戏角色，请先确认官方绑定。'))
 const consent=el('label','consent'),checkbox=el('input');checkbox.type='checkbox';checkbox.id='consent';consent.append(checkbox,el('span','',`我确认使用当前账号的 ${fmt(good.price)} 米游币兑换 1 件此商品。预约不预扣，成功时由官方扣除。`));body.append(consent)
 const actions=el('div','detail-actions'),immediate=el('button','primary','立即兑换'),reserve=el('button','secondary','预约下一批');const can=()=>checkbox.checked&&select.value!==''&&points>=good.price;const update=()=>{immediate.disabled=!can()||!available(good);reserve.disabled=!can()||!nextAt(good)};checkbox.addEventListener('change',update);select.addEventListener('change',update);update();immediate.addEventListener('click',()=>submit('now'));reserve.addEventListener('click',()=>submit('next'));actions.append(immediate,reserve);body.append(actions,el('p','detail-hint','预约到点后会有限次数尝试。遇到验证码、请求限制或提交结果不明会停止；可在“我的预约”查看结果。'))
 async function submit(mode){const snapshot=state.detail;if(!snapshot||snapshot.account!==state.account)return;const selected=targets[Number(select.value)];if(!selected||!checkbox.checked)return;actions.classList.add('busy');try{await api('plans',{body:{requestId:snapshot.requests[mode],accountId:snapshot.account,goodsId:good.id,price:good.price,mode,confirm:true,...(isAccount?{}:good.type===1?{addressId:selected.id}:{role:selected})}});$('detail').close();toast(mode==='now'?'已提交兑换准备，请查看记录。':'已预约，到点后小火花会尝试兑换。');state.planView='active';setView('plans');await loadPlans()}catch(e){toast(e.message);actions.classList.remove('busy')}}}
function setView(view){state.view=view;$('goods-section').hidden=view!=='goods';$('plans-section').hidden=view!=='plans';$('goods-tab').classList.toggle('selected',view==='goods');$('plans-tab').classList.toggle('selected',view==='plans');if(view==='plans')void loadPlans()}
$('copy-confirm').onclick=async()=>{
  const command=$('confirm-command')
  try{
    await navigator.clipboard.writeText(command.textContent)
    toast('已复制，请回到原群发送')
  }catch{
    const range=document.createRange(),selection=window.getSelection()
    range.selectNodeContents(command);selection.removeAllRanges();selection.addRange(range)
    let copied=false
    try{copied=document.execCommand?.('copy')}catch{}
    toast(copied?'已复制，请回到原群发送':'请手动复制选中的指令')
  }
}
async function confirmInGroup(ticket){
  let checking=false
  try{
    while(true){
      const result=await api('group',{body:{ticket,checking}})
      if(!result.code)return
      $('confirm-command').textContent='#商城确认 '+result.code
      $('group-login').hidden=false
      checking=true
      await new Promise(resolve=>setTimeout(resolve,2000))
      if(document.hidden)await new Promise(resolve=>document.addEventListener('visibilitychange',resolve,{once:true}))
    }
  }finally{$('group-login').hidden=true}
}
// 聊天客户端复用同一网页时，仅片段变化不会重新初始化页面。
window.addEventListener('hashchange',()=>{
  const hash=new URLSearchParams(location.hash.slice(1))
  if(hash.has('group')||hash.has('ticket'))location.reload()
})
function accountOptionLabel(account){const names={gs:'原神',sr:'星铁',zzz:'绝区零'};const uids=(Array.isArray(account.uids)?account.uids:[]).map(({game,uid})=>`${names[game]||game||'游戏'} UID ${uid}`).join(' / ');return account.label+(uids?' · '+uids:'')}
async function boot(){try{
  const hash=new URLSearchParams(location.hash.slice(1)),ticket=hash.get('ticket'),group=hash.get('group')
  if(group){
    await confirmInGroup(group)
    history.replaceState(null,'',location.pathname)
  }else if(ticket){
    history.replaceState(null,'',location.pathname)
    await api('login',{body:{ticket}})
  }
  const me=await api('me');state.csrf=me.csrf;state.accounts=me.accounts;state.plans=me.plans;state.account=me.accounts[0]?.id||'';if(!state.account){$('login-needed').hidden=false;throw new Error('未找到当前绑定的完整 CK，请 #扫码登录 后重新打开。')}$('account').replaceChildren(...me.accounts.map(a=>new Option(accountOptionLabel(a),a.id)));$('content').hidden=false;$('logout').hidden=false;await Promise.all([loadGoods(),balance(),loadPlans()])}catch(e){$('login-needed').hidden=false;error(e.message)}}
for(const view of ['active','succeeded','history'])$('plans-'+view).addEventListener('click',()=>setPlanView(view));
$('account').addEventListener('change',()=>{state.account=$('account').value;state.page=1;state.game='';$('detail').close();state.detail=null;Promise.all([loadGoods(),balance(),loadPlans()])});$('goods-tab').onclick=()=>setView('goods');$('plans-tab').onclick=()=>setView('plans');$('refresh').onclick=()=>Promise.all([loadGoods(),balance()]);$('refresh-plans').onclick=loadPlans;$('previous').onclick=()=>{if(state.page>1){state.page--;loadGoods()}};$('next').onclick=()=>{state.page++;loadGoods()};$('close-detail').onclick=()=>$('detail').close();$('logout').onclick=async()=>{try{await api('logout',{body:{}});location.reload()}catch(e){toast(e.message)}};setInterval(()=>{if(state.account&&state.view==='plans'&&!document.hidden)void loadPlans()},5000);void boot()
