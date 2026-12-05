'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={home:'<path d="M3 10l9-7 9 7v11h-6v-7H9v7H3z"/>',events:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 10h18"/>',community:'<path d="M4 4h16v12H9l-5 5z"/>',search:'<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>',profile:'<circle cx="12" cy="7" r="4"/><path d="M4 22c0-12 16-12 16 0"/>'};
const v1={events:'02-events',gallery:'07-gallery',board:'06-community',article:'27-article',profile:'14-profile'};
const icon=(name)=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>';
const asset=n=>'../assets/'+esc(n)+'.jpg';
const dest=t=>t?('#'+encodeURIComponent(t)):'#mock';
function link(t,html,cls=''){return '<a class="'+cls+'" href="'+dest(t)+'">'+html+'</a>'}
const row=r=>link(r.to,(r.img?'<img alt="デザイン用見本" src="'+asset(r.img)+'">':'')+'<div><h3>'+esc(r.title)+'</h3><p>'+esc(r.sub)+'</p>'+(r.tag?'<span class="tag">'+esc(r.tag)+'</span>':'')+'</div><span class="arrow">›</span>','card item');
function block(b,s){switch(b.type){
case'heading':return '<div class="section"><h2>'+esc(b.title)+'</h2>'+(b.link?link(b.to,esc(b.link)):'')+'</div>';
case'hero':return link(b.to,'<div class="hero" style="background-image:linear-gradient(90deg,#071124e8,#07112430),url('+asset(b.img)+')"><span class="tag">'+esc(b.tag)+'</span><h2>'+esc(b.title)+'</h2><p>'+esc(b.sub)+'</p></div>');
case'rows':return b.items.map(row).join('');
case'chips':return '<div class="pills">'+b.items.map((x,i)=>'<button type="button" class="pill '+(i===0?'on':'')+'" aria-pressed="'+(i===0)+'">'+esc(x)+'</button>').join('')+'</div>';
case'grid':return '<div class="grid '+(s.id==='01-home'&&b.items.length>3?'hub':'')+'">'+b.items.map(r=>link(r.to,(s.id==='01-home'&&b.items.length>3?'<div class="hub tile" style="width:100%;height:100%;background-image:linear-gradient(0deg,#071124ef,#07112445),url('+asset(r.img)+')"><strong>'+esc(r.title)+'</strong></div>':'<img alt="デザイン用見本" src="'+asset(r.img)+'"><strong>'+esc(r.title)+'</strong><small>'+esc(r.sub)+'</small>'),'tile')).join('')+'</div>';
case'photo':return '<div class="photo"><img alt="デザイン用見本・原本ではありません" src="'+asset(b.img)+'"><div><h2>'+esc(b.title)+'</h2><p>'+esc(b.sub)+'</p></div></div>';
case'notice':return '<div class="notice '+esc(b.kind)+'"><h3>'+esc(b.title)+'</h3><p>'+esc(b.body)+'</p></div>';
case'text':return '<div class="card"><h3>'+esc(b.title)+'</h3><p>'+esc(b.body)+'</p></div>';
case'kv':return '<div class="kv">'+b.items.map(([a,c])=>'<div class="pair"><span>'+esc(a)+'</span><span>'+esc(c)+'</span></div>').join('')+'</div>';
case'button':return link(b.to,esc(b.title),'action');
case'placeholder':return '<div class="placeholder"><span style="font-size:36px">◇</span><strong>'+esc(b.title)+'</strong>'+esc(b.body)+'</div>';
case'search':return '<input class="search" aria-label="'+esc(b.placeholder)+'" placeholder="'+esc(b.placeholder)+'" value="'+esc(b.value)+'">';
case'toggles':return '<div class="card">'+b.items.map(([a,c,d])=>'<label class="switchrow"><span><strong>'+esc(a)+'</strong><small>'+esc(c)+'</small></span><input type="checkbox" '+(d?'checked':'')+'></label>').join('')+'</div>';
case'choices':return '<div class="card choices">'+b.items.map((x,i)=>'<label><input type="radio" name="frequency" '+(i===0?'checked':'')+'> '+esc(x)+'</label>').join('')+'</div>';
default:throw Error(b.type)}}
const tabs=[['home','ホーム','01-home'],['events','イベント','v1:events'],['community','コミュニティ','v1:board'],['search','検索','19-search'],['profile','マイページ','v1:profile']];
function mobile(s){return '<div class="phone"><div class="status"><span>9:41</span><span><svg viewBox="0 0 40 14" style="width:40px;height:14px" aria-hidden="true"><path d="M2 12V9m4 3V6m4 6V3m4 9V1"/><rect x="21" y="2" width="15" height="10" rx="2"/><path d="M38 5v4"/><rect x="23" y="4" width="11" height="6" fill="currentColor" stroke="none"/></svg></span></div><header class="head">'+link('01-home',s.id==='01-home'?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9l15-7 2 4-15 7zM12 10v5l-7 7m7-7 7 7"/></svg>':'‹')+'<strong>'+esc(s.title)+'</strong>'+link('18-notifications','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16h14l-2-4V8a5 5 0 0 0-10 0v4zM10 20h4"/></svg>')+'</header><section class="content"><p class="mock">DESIGN SAMPLE · 未接続</p>'+s.blocks.map(b=>block(b,s)).join('')+'</section><nav class="bottom" aria-label="下部メニュー">'+tabs.map(([id,t,to])=>link(to,icon(id)+esc(t),s.tab===id?'on':'')).join('')+'</nav></div>'}
function admin(s){return '<div class="admin"><aside><h2>星空ひろば</h2><p class="mock">管理コンソール・見本</p>'+ADMIN.map(x=>link('admin:'+x.id,esc(x.title),x.id===s.id?'on':'')).join('')+'</aside><section class="admin-body"><span class="banner">STAGING · DESIGN ONLY · 全操作未接続</span><h1>'+esc(s.title)+'</h1><p>'+esc(s.sub)+'</p><div class="metrics">'+s.metrics.map(([a,b])=>'<div class="card"><p>'+esc(a)+'</p><strong>'+esc(b)+'</strong><p>見本 / 実測なし</p></div>').join('')+'</div><div class="card"><h2>一覧・審査キュー（見本）</h2><div class="tablewrap"><table><thead><tr>'+s.cols.map(c=>'<th scope="col">'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+s.records.map(r=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></div><div class="card"><h2>詳細・承認条件</h2>'+s.detail.map(([a,b])=>'<div class="pair" style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)"><span>'+esc(a)+'</span><span>'+esc(b)+'</span></div>').join('')+'</div><div class="card"><h2>運用ルール</h2><ul>'+s.notes.map(n=>'<li>'+esc(n)+'</li>').join('')+'</ul></div></section></div>'}
let previous='01-home';
function render(){let id=decodeURIComponent(location.hash.slice(1)||'01-home');if(id==='mock'){location.replace('#'+previous);alert('デザイン見本です。実際の通信・保存・送信は行いません。');return}
const s=MOBILE.find(x=>x.id===id),a=ADMIN.find(x=>'admin:'+x.id===id);
if(s||a){previous=id;$('stage').innerHTML=s?mobile(s):admin(a)}
else if(id.startsWith('v1:')){const key=id.slice(3);$('stage').innerHTML='<div class="phone"><header class="head">'+link(previous,'‹')+'<strong>既存 v1.0 画面</strong><span></span></header><section class="content"><p>v1.0 の承認済み画面へ接続します。既存デザインは変更しません。</p><p>対象: '+esc(v1[key]||key)+'</p><img id="v1preview" style="width:100%;border-radius:12px" alt="既存デザイン" src="../../screens/'+esc(v1[key]||'01-home')+'.png">'+link(previous,'v2へ戻る','action')+'</section></div>';const image=$('v1preview');image.onerror=()=>image.remove()}
else{location.replace('#01-home');return}
$('links').innerHTML='<strong>モバイル</strong>'+MOBILE.map(x=>link(x.id,esc(x.id.slice(0,2)+' '+x.title),x.id===id?'active':'')).join('')+'<strong>管理者</strong>'+ADMIN.map(x=>link('admin:'+x.id,esc(x.id.slice(0,2)+' '+x.title),'admin:'+x.id===id?'active':'')).join('');
}
document.addEventListener('click',e=>{const el=e.target.closest('.pill');if(el){for(const p of el.parentElement.querySelectorAll('.pill')){p.classList.toggle('on',p===el);p.setAttribute('aria-pressed',String(p===el))}}});
window.addEventListener('hashchange',render);render();
