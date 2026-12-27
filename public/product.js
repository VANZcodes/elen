const SZ={shoes:['39','40','41','42','43','44'],accessories:['One size']},CL=['XS','S','M','L','XL','XXL'];
const uid=()=>Math.random().toString(36).slice(2,8);
function norm(p){if(p.colours)return p;const sizes=SZ[p.cat]||CL;
p.sizes=[...sizes];p.status='active';p.updated=Date.now();
p.desc='An easy everyday piece with a considered fit.';p.details='Regular fit. Sample text, edit in admin.';p.care='Cold wash with similar colours. Dry in shade.';p.shipping='Delivery and return terms go here.';
p.colours=[['Black','#171717'],['Stone Grey','#A5A5A0']].map(([name,hex],i)=>({id:'c'+i,name,hex,images:i===0&&p.img?[{id:'i0',src:p.img,x:50,y:50,z:1}]:[],stock:Object.fromEntries(sizes.map((s,n)=>[s,n===sizes.length-1&&sizes.length>1?0:n===0?3:8]))}));return p}
products.forEach(norm);
const ph=(hex,n)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="${hex}"/><rect x="40" y="40" width="720" height="920" fill="#f1f1ef" opacity=".82"/><circle cx="${250+n*150}" cy="420" r="150" fill="${hex}"/><text x="400" y="780" font-family="serif" font-size="44" text-anchor="middle" fill="#242424">View ${n+1}</text></svg>`);
const gallery=c=>c.images.length?c.images:[0,1,2].map(n=>({src:ph(c.hex,n),x:50,y:50,z:1}));
const crop=i=>`object-position:${i.x}% ${i.y}%;transform-origin:${i.x}% ${i.y}%;--z:${i.z}`;
const cover=p=>{const a=p.colours.flatMap(c=>c.images);return a.find(i=>i.id===p.coverId)||a[0]};
const qty=p=>p.colours.reduce((t,c)=>t+p.sizes.reduce((u,s)=>u+(+c.stock[s]||0),0),0);
let V={},F={cat:'',stock:'',status:'',sort:'date',page:0},E=null,tab=0,colour=0,shot=0,sure=false;
const opts=(list,v)=>list.map(([k,n])=>`<option value="${k}"${k===v?' selected':''}>${n}</option>`).join('');
function detail(p){const c=p.colours.find(c=>c.id===V.c)||p.colours[0];V.c=c.id;const g=gallery(c);V.i=(V.i+g.length)%g.length;
const left=V.s?+c.stock[V.s]||0:0,wish=load('wish',[]).includes(p.id),open=[...document.querySelectorAll('.pd details')].map(d=>d.open);
$('main').innerHTML=`<div class="wrap pd"><div><a class="eyebrow" href="#${p.cat}">${CATS[p.cat][0]} / ${esc(p.sub)}</a><h1>${esc(p.name)}</h1><p class="price">${tk(cost(p))}${p.off?`<s>${tk(p.price)}</s>`:''}</p><p>${esc(p.desc)}</p>
<span class="eyebrow">Colour: ${esc(c.name)}</span><div class="opt">${p.colours.map(x=>`<button class="sw ${x===c?'on':''}" style="background:${esc(x.hex)}" data-p="c" data-v="${x.id}" aria-label="${esc(x.name)}" aria-pressed="${x===c}"></button>`).join('')}</div>
<span class="eyebrow">Size</span><div class="opt">${p.sizes.map(s=>`<button class="btn ${s===V.s?'on':''}" data-p="s" data-v="${esc(s)}" ${+c.stock[s]?'':'disabled title="Sold out"'}>${esc(s)}</button>`).join('')}</div>
<p>${!p.sizes.some(s=>+c.stock[s])?'Sold out in this colour.':!V.s?'Select a size.':left<=5?`Only ${left} left.`:'In stock.'}</p>
<div class="opt"><button class="btn" data-p="q" data-v="-1" aria-label="Fewer">−</button><b>${V.q}</b><button class="btn" data-p="q" data-v="1" aria-label="More">+</button><button class="btn go" data-p="add">Add to bag</button><button class="btn" data-p="w" aria-pressed="${wish}" aria-label="Wishlist">${wish?'♥':'♡'}</button></div>
${[['Product details',p.details],['Materials & care',p.care],['Shipping & returns',p.shipping]].map(([t,x],i)=>`<details${open[i]?' open':''}><summary>${t}</summary><p>${esc(x)}</p></details>`).join('')}</div>
<div class="gal"><div class="stage" data-p="z"><img src="${esc(g[V.i].src)}" alt="${esc(p.name+', '+c.name)}" style="${crop(g[V.i])}"><button class="arrow" style="left:10px" data-p="i" data-v="${V.i-1}" aria-label="Previous image">←</button><button class="arrow" style="right:10px" data-p="i" data-v="${V.i+1}" aria-label="Next image">→</button></div><div class="thumbs">${g.map((im,n)=>`<button class="${n===V.i?'on':''}" data-p="i" data-v="${n}" aria-label="Image ${n+1}"><img src="${esc(im.src)}" alt=""></button>`).join('')}</div></div></div>`}
function dash(){let l=products.filter(p=>(!F.cat||p.cat===F.cat)&&(!F.status||p.status===F.status)&&(!F.stock||(F.stock==='out'?!qty(p):F.stock==='low'?qty(p)>0&&qty(p)<=10:qty(p)>10)));
l.sort({name:(a,b)=>a.name.localeCompare(b.name),price:(a,b)=>cost(a)-cost(b),date:(a,b)=>b.updated-a.updated,stock:(a,b)=>qty(a)-qty(b)}[F.sort]);
const pages=Math.max(1,Math.ceil(l.length/20));F.page=Math.min(F.page,pages-1);const sel=(k,list)=>`<select data-f="${k}" aria-label="${k}">${opts(list,F[k])}</select>`;
$('main').innerHTML=`<div class="wrap"><h2>Products</h2><div class="row"><button class="btn go" data-m="new">New product</button><a class="btn" href="#admin-store">Orders, photos & payment</a></div>
<div class="stats">${[['Total',products.length],['Active',products.filter(p=>p.status==='active').length],['Draft',products.filter(p=>p.status==='draft').length],['Out of stock',products.filter(p=>!qty(p)).length]].map(([n,v])=>`<div><b>${v}</b>${n}</div>`).join('')}<div>Recently updated<br>${[...products].sort((a,b)=>b.updated-a.updated).slice(0,3).map(p=>`<a href="#admin-edit-${p.id}">${esc(p.name)}</a>`).join('<br>')}</div></div>
<div class="filters">${sel('cat',[['','All categories'],...Object.entries(CATS).map(([k,v])=>[k,v[0]])])}${sel('stock',[['','All stock'],['ok','In stock'],['low','Low (10 or fewer)'],['out','Out of stock']])}${sel('status',[['','All statuses'],['active','Active'],['draft','Draft']])}${sel('sort',[['date','Newest update'],['name','Name'],['price','Price'],['stock','Stock']])}</div>
<div class="tw"><table><thead><tr>${['','Name','Category','Price','Colours','Stock','Status','Updated'].map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${l.slice(F.page*20,F.page*20+20).map(p=>`<tr data-m="open" data-v="${p.id}"><td><img src="${esc(cover(p)?.src||ph(p.colours[0]?.hex||'#A5A5A0',0))}" alt=""></td><td><a href="#admin-edit-${p.id}">${esc(p.name)}</a></td><td>${CATS[p.cat][0]}</td><td>${tk(cost(p))}</td><td>${p.colours.map(c=>`<i class="sw dot" style="background:${esc(c.hex)}" title="${esc(c.name)}"></i>`).join(' ')}</td><td>${qty(p)?`${qty(p)<=10?'Low':'In stock'} (${qty(p)})`:'<span style="color:var(--sale)">Sold out</span>'}</td><td>${p.status==='draft'?'Draft':'Active'}</td><td>${new Date(p.updated).toLocaleDateString('en-GB')}</td></tr>`).join('')}</tbody></table></div>
<div class="opt"><button class="btn" data-m="page" data-v="-1" ${F.page?'':'disabled'}>Previous</button>Page ${F.page+1} of ${pages}<button class="btn" data-m="page" data-v="1" ${F.page<pages-1?'':'disabled'}>Next</button></div></div>`}
const inp=(k,l,v,t='text')=>`<label>${l}<input data-e="${k}" type="${t}" value="${esc(v??'')}"></label>`;
function editor(){const c=E.colours[colour]||E.colours[0],im=c.images[shot],chips=`<div class="opt">${E.colours.map((x,i)=>`<button class="btn ${x===c?'on':''}" data-m="col" data-v="${i}">${esc(x.name)}</button>`).join('')}</div>`;
const panes=[()=>inp('name','Name',E.name)+`<label>Category and style<select data-e="cs">${opts(Object.entries(CATS).flatMap(([k,v])=>v[1].map(s=>[k+'|'+s,v[0]+': '+s])),E.cat+'|'+E.sub)}</select></label><label>Publication<select data-e="status">${opts([['active','Active'],['draft','Draft']],E.status)}</select></label>`,
()=>chips+`<label class="btn">Upload images<input type="file" accept="image/*" multiple hidden data-up></label><div class="thumbs">${c.images.map((x,i)=>`<button class="${i===shot?'on':''}" data-m="shot" data-v="${i}"><img src="${esc(x.src)}" alt="Image ${i+1}"></button>`).join('')}</div>`+(im?`<div class="opt"><button class="btn" data-m="mv" data-v="-1">Move left</button><button class="btn" data-m="mv" data-v="1">Move right</button><button class="btn" data-m="cover">${E.coverId===im.id?'Cover image ✓':'Set as cover'}</button><button class="btn" data-m="rmimg">Delete</button></div><p>Storefront preview. Drag to position.</p><div class="pv"><img src="${esc(im.src)}" style="${crop(im)}" alt="Preview" draggable="false"></div><label>Zoom<input type="range" min="1" max="3" step=".05" value="${im.z}" data-z></label>`:'<p>No photos for this colour yet. Placeholders are shown.</p>'),
()=>E.colours.map((x,i)=>`<div class="opt"><i class="sw" style="background:${esc(x.hex)}"></i><input style="width:180px" data-c="${i}.name" value="${esc(x.name)}" aria-label="Colour name"><input type="color" style="width:60px;height:44px" data-c="${i}.hex" value="${esc(x.hex)}" aria-label="Colour value"><input style="width:110px" data-hex="${i}" value="${esc(x.hex)}" maxlength="7" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="HEX code"><button class="btn" data-m="gal" data-v="${i}">Gallery</button><button class="btn" data-m="rmcol" data-v="${i}" ${E.colours.length>1?'':'disabled'}>Remove</button></div>`).join('')+'<button class="btn" data-m="addcol">Add colour</button>',
()=>`<p>Choose the sizes this product comes in.</p><div class="opt">${[...new Set([...(SZ[E.cat]||CL),...E.sizes])].map(s=>`<button class="btn ${E.sizes.includes(s)?'on':''}" data-m="size" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>`,
()=>inp('price','Price (৳)',E.price,'number')+inp('sale','Price after discount (৳)',E.sale,'number')+`<p>Stock per colour and size. 0 means sold out.</p><div class="tw"><table><tr><th>Colour</th>${E.sizes.map(s=>`<th>${esc(s)}</th>`).join('')}</tr>${E.colours.map((x,i)=>`<tr><td>${esc(x.name)}</td>${E.sizes.map(s=>`<td><input type="number" min="0" data-s="${i}" data-size="${esc(s)}" value="${+x.stock[s]||0}" aria-label="${esc(x.name+' '+s)}"></td>`).join('')}</tr>`).join('')}</table></div>`,
()=>[['desc','Short description'],['details','Product details'],['care','Materials & care'],['shipping','Shipping & returns']].map(([k,n])=>`<label>${n}<textarea data-e="${k}">${esc(E[k]||'')}</textarea></label>`).join('')];
$('main').innerHTML=`<div class="wrap ed"><a href="#admin">← All products</a><h2>${esc(E.name||'New product')}</h2><div class="tabs">${['General','Images & gallery','Colours','Sizes','Pricing & inventory','Description'].map((n,i)=>`<button class="${i===tab?'on':''}" data-m="tab" data-v="${i}">${n}</button>`).join('')}</div>${panes[tab]()}<div class="opt" style="margin-top:32px"><button class="btn go" data-m="save">Save product</button><button class="btn" data-m="del">${sure?'Press again to delete':'Delete product'}</button></div></div>`}
const baseRender=render;
render=function(){const r=page(),all=products;all.forEach(norm);if(!r.startsWith('admin'))products=all.filter(p=>p.status!=='draft');
baseRender();
if(r.startsWith('p-')){const p=products.find(p=>p.id===r.slice(2));if(p){if(V.id!==p.id)V={id:p.id,i:0,q:1};detail(p)}}
products=all;
if(admin&&r==='admin')dash();
if(admin&&r.startsWith('admin-edit-')){const p=products.find(p=>p.id===r.slice(11));if(E&&E.id===r.slice(11))editor();else if(p){E=structuredClone(p);E.sale=cost(p);tab=colour=shot=0;sure=false;editor()}}
if(r==='admin-store'){$('prod')?.previousElementSibling.remove();$('prod')?.remove();document.querySelectorAll('[data-edit]').forEach(f=>{if(f.previousElementSibling?.tagName==='H2')f.previousElementSibling.remove();f.remove()});$('main').insertAdjacentHTML('afterbegin','<div class="wrap" style="padding-bottom:0"><a href="#admin">← Products</a></div>')}
document.querySelectorAll('.item').forEach(el=>{const id=el.querySelector('[data-id]')?.dataset.id,p=id&&find(id);if(!p)return;const h=el.querySelector('h3');h.innerHTML=`<a href="#p-${id}">${h.innerHTML}</a>`;const i=cover(p),img=el.querySelector('.pic img');if(i&&img)img.style.cssText=crop(i)})};
document.addEventListener('click',e=>{const b=e.target.closest('.item [data-a="add"],.item [data-a="buy"]');if(b){e.stopPropagation();location.hash='p-'+b.dataset.id;toast('Choose your colour and size');return}
const item=e.target.closest('.item');if(item&&!e.target.closest('a,button'))location.hash='p-'+item.querySelector('[data-id]').dataset.id},true);
document.addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(!b)return;const p=find(V.id),{p:a,v}=b.dataset,c=p.colours.find(c=>c.id===V.c);
if(a==='z'){b.classList.toggle('zoom');return}
if(a==='c'){V.c=v;V.i=0;V.s='';V.q=1}if(a==='s'){V.s=v;V.q=1}if(a==='i')V.i=+v;
if(a==='q')V.q=Math.max(1,Math.min(V.q+ +v,+c.stock[V.s]||1));
if(a==='w'){const w=load('wish',[]);save('wish',w.includes(p.id)?w.filter(x=>x!==p.id):[...w,p.id])}
if(a==='add'){if(!V.s)return toast('Choose a size first');const k=`${p.id}~${c.id}~${V.s}`,n=(cart[k]||0)+V.q;if(n>(+c.stock[V.s]||0))return toast('Not enough stock in that size');cart[k]=n;save('cart',cart);drawCart();$('cw').classList.add('open');return}
detail(p)});
document.addEventListener('mousemove',e=>{const s=e.target.closest('.stage.zoom');if(!s)return;const r=s.getBoundingClientRect();s.querySelector('img').style.transformOrigin=`${(e.clientX-r.left)/r.width*100}% ${(e.clientY-r.top)/r.height*100}%`});
document.addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(!b||!admin)return;const{m,v}=b.dataset;
if(m==='open'){location.hash='admin-edit-'+v;return}if(m==='page'){F.page+=+v;return render()}
if(m==='new'){const p=norm({id:'p'+uid(),cat:'shirts',sub:CATS.shirts[1][0],name:'Untitled product',price:1000,off:0,img:''});p.status='draft';products.unshift(p);location.hash='admin-edit-'+p.id;return}
const c=E.colours[colour]||E.colours[0];
if(m==='tab')tab=+v;if(m==='col'){colour=+v;shot=0}if(m==='gal'){colour=+v;shot=0;tab=1}if(m==='shot')shot=+v;
if(m==='mv'){const j=shot+ +v;if(c.images[j]){[c.images[shot],c.images[j]]=[c.images[j],c.images[shot]];shot=j}}
if(m==='cover')E.coverId=c.images[shot].id;if(m==='rmimg'){c.images.splice(shot,1);shot=0}
if(m==='addcol')E.colours.push({id:uid(),name:'Porcelain',hex:'#eae7df',images:[],stock:{}});
if(m==='rmcol'){E.colours.splice(+v,1);colour=shot=0}
if(m==='size')E.sizes=E.sizes.includes(v)?E.sizes.filter(s=>s!==v):[...E.sizes,v];
if(m==='del'){if(!sure){sure=true;return editor()}products=products.filter(p=>p.id!==E.id);save('products',products);E=null;location.hash='admin';return}
if(m==='save'){const price=+E.price,sale=+E.sale||price;if(!E.name.trim()||!(price>0)||!(sale>0)||sale>price)return toast('Check the name and prices');
const{sale:_,...p}=E;Object.assign(p,{price,off:(1-sale/price)*100,updated:Date.now(),img:cover(E)?.src||''});products[products.findIndex(x=>x.id===p.id)]=p;toast(save('products',products)?'Saved':'Storage is full. Use smaller or fewer photos.');return}
editor()});
document.addEventListener('input',e=>{const t=e.target,d=t.dataset;if(!E)return;
if(d.e==='cs')[E.cat,E.sub]=t.value.split('|');else if(d.e)E[d.e]=t.value;
if(d.c){const[i,k]=d.c.split('.');E.colours[i][k]=t.value;if(k==='hex'){const row=t.closest('.opt');row.querySelector('[data-hex]').value=t.value;row.querySelector('.sw').style.background=t.value}}
if(d.hex!==undefined&&/^#?[0-9a-f]{6}$/i.test(t.value.trim())){const h='#'+t.value.trim().replace('#','').toLowerCase(),row=t.closest('.opt');E.colours[d.hex].hex=h;row.querySelector('[type=color]').value=h;row.querySelector('.sw').style.background=h}
if(d.s)E.colours[d.s].stock[d.size]=Math.max(0,Math.floor(+t.value||0));
if('z'in d){const i=E.colours[colour].images[shot];i.z=+t.value;document.querySelector('.pv img').style.cssText=crop(i)}});
document.addEventListener('change',async e=>{const t=e.target;if(t.dataset.f){F[t.dataset.f]=t.value;F.page=0;return render()}
if(t.dataset.hex!==undefined){const x=E.colours[t.dataset.hex],s=t.value.trim().replace('#','');if(/^[0-9a-f]{3}$/i.test(s)){x.hex='#'+[...s.toLowerCase()].map(c=>c+c).join('');return editor()}if(!/^[0-9a-f]{6}$/i.test(s))toast('Use a HEX code like #202B40');t.value=x.hex;return}
if(!('up'in t.dataset))return;const c=E.colours[colour];
for(const f of t.files){try{const im=await createImageBitmap(f),k=Math.min(1,900/Math.max(im.width,im.height)),cv=document.createElement('canvas');cv.width=im.width*k;cv.height=im.height*k;cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);c.images.push({id:uid(),src:cv.toDataURL('image/jpeg',.8),x:50,y:50,z:1})}catch(x){toast('Could not read '+f.name)}}editor()});
document.addEventListener('pointerdown',e=>{const f=e.target.closest('.pv');if(f)f.setPointerCapture(e.pointerId)});
document.addEventListener('pointermove',e=>{const f=e.target.closest('.pv');if(!f||!f.hasPointerCapture(e.pointerId))return;const i=E.colours[colour].images[shot],cl=n=>Math.min(100,Math.max(0,n));i.x=cl(i.x-e.movementX/2.4);i.y=cl(i.y-e.movementY/3);f.firstChild.style.cssText=crop(i)});
addEventListener('hashchange',()=>{if(!page().startsWith('admin-edit-'))E=null});
render();
