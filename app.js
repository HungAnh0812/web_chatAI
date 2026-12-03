(function(){
  'use strict';
  const data = window.BAKERY_DATA;
  if (!data || !Array.isArray(data.products)) { document.body.insertAdjacentHTML('afterbegin', '<p style="padding:20px;background:#fce5e5">Không đọc được data.js. Hãy kiểm tra tệp dữ liệu.</p>'); return; }

  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
  const money = n => new Intl.NumberFormat('vi-VN', {style:'currency',currency:'VND',maximumFractionDigits:0}).format(n);
  const normalize = value => String(value??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
  const html = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const findProduct = id => data.products.find(p=>p.id===id);
  const validLink = val => typeof val==='string' && /^https:\/\//i.test(val) ? val : '';
  const cartKey = 'moc-vi-cart-v1';
  const hasPrice = p => typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0;
  const priceLabel = p => hasPrice(p) ? money(p.price) : 'Giá đang cập nhật';
  const loadCart = () => {try {let v=JSON.parse(localStorage.getItem(cartKey)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}};
  let cart = loadCart(), activeCategory='Tất cả', searchTerm='', toastTimer;

  // ---- Thông tin tiệm: tự đồng bộ với dữ liệu chính ----
  if ($('#nav-store-name')) $('#nav-store-name').textContent = data.store.name;
  if ($('#footer-store-name')) $('#footer-store-name').textContent = data.store.name;
  $('#copyright-brand').textContent = data.store.name;
  $('#hero-intro').textContent = data.store.intro;
  const storyParts=String(data.store.storyTitle).split(',');
  $('#story-title').innerHTML=storyParts.length>1?html(storyParts[0])+',<br><em>'+html(storyParts.slice(1).join(',').trim())+'</em>':html(data.store.storyTitle);
  $('#story-paragraph').textContent = data.store.story;
  $('#year').textContent = new Date().getFullYear();
  document.title = data.store.name+' • '+data.store.tagline;
  const contactInfo = $('#contact-info');
  contactInfo.textContent = '';
  const contactLines = [];
  if(data.store.phone)contactLines.push(['SĐT: '+data.store.phone,'tel:'+data.store.phone.replace(/[^\d+]/g,'')]);
  if(data.store.zalo && validLink(data.store.zalo))contactLines.push(['Nhắn Zalo',data.store.zalo]);
  if(data.store.facebook && validLink(data.store.facebook))contactLines.push(['Facebook',data.store.facebook]);
  if(data.store.instagram && validLink(data.store.instagram))contactLines.push(['Instagram',data.store.instagram]);
  if(data.store.address)contactLines.push([data.store.address,null]);
  if(data.store.openingHours)contactLines.push(['Giờ hoạt động: '+data.store.openingHours,null]);
  if(!contactLines.length)contactInfo.textContent='Chưa cập nhật — hãy bổ sung thông tin tiệm trong data.js.';
  for(const [label,href] of contactLines){ const el=document.createElement('div'); if(href){let a=document.createElement('a');a.textContent=label;a.href=href;if(href.startsWith('https://')){a.target='_blank';a.rel='noopener noreferrer'}el.append(a)}else el.textContent=label;contactInfo.append(el) }

  // ---- Sản phẩm / lọc / tìm ----
  const categories = ['Tất cả',...new Set(data.products.map(p=>p.category))];
  function renderFilters(){
    $('#category-filters').innerHTML=categories.map(cat=>`<button class="filter-button ${cat===activeCategory?'active':''}" type="button" data-category="${html(cat)}" aria-pressed="${cat===activeCategory}">${html(cat)}</button>`).join('');
  }
  function renderProducts(){
    const query=normalize(searchTerm);
    const matched=data.products.filter(p=>(activeCategory==='Tất cả'||p.category===activeCategory)&&normalize([p.name,p.category,p.description,...(p.tags||[])].join(' ')).includes(query));
    const el=$('#products-grid');
    if(!matched.length){el.innerHTML='<div class="empty-results"><span style="font-size:35px">🥐</span><strong>Chưa tìm thấy món bánh</strong>Thử đổi tên bánh hoặc chọn danh mục khác nha.</div>';return}
    el.innerHTML=matched.map(p=>`<article class="product-card"><button class="product-image" type="button" data-view="${html(p.id)}" aria-label="Xem chi tiết ${html(p.name)}"><img src="${html(p.image)}" loading="lazy" alt="Hình hộp sản phẩm ${html(p.name)}">${p.ribbon?`<span class="ribbon">✦ ${html(p.ribbon)}</span>`:''}</button><div class="product-body"><span class="product-category">${html(p.category)}</span><h3 class="product-title">${html(p.name)}</h3><span class="product-subtitle">${html(p.subtitle || '')}</span><p class="product-description">${html(p.description)}</p><div class="product-bottom"><div><span class="product-price ${hasPrice(p)?'':'price-pending'}">${priceLabel(p)}</span>${hasPrice(p)?`<span class="product-unit"> / ${html(p.unit)}</span>`:''}</div><button class="add-button" type="button" data-add="${html(p.id)}" aria-label="Thêm ${html(p.name)} vào túi">＋ Chọn bánh</button></div></div></article>`).join('');
  }
  $('#category-filters').addEventListener('click',e=>{const btn=e.target.closest('[data-category]');if(!btn)return;activeCategory=btn.dataset.category;renderFilters();renderProducts()});
  $('#product-search').addEventListener('input',e=>{searchTerm=e.target.value;renderProducts()});
  $('#products-grid').addEventListener('click',e=>{const add=e.target.closest('[data-add]');if(add){addToCart(add.dataset.add);return} const view=e.target.closest('[data-view]');if(view)openProduct(view.dataset.view)});

  // ---- Chi tiết sản phẩm ----
  let dialogProduct=null;
  const dialog=$('#product-dialog');
  function openProduct(id){const p=findProduct(id);if(!p)return;dialogProduct=id;$('#dialog-image').src=p.image;$('#dialog-image').alt='Hình hộp sản phẩm '+p.name;$('#dialog-category').textContent=p.category;$('#dialog-title').textContent=p.name;$('#dialog-description').textContent=p.description;$('#dialog-price').textContent=hasPrice(p)?`${money(p.price)} / ${p.unit}`:'Giá bán đang cập nhật';$('#dialog-ingredients').textContent=p.ingredients||'Đang cập nhật';$('#dialog-storage').textContent=p.storage||'Đang cập nhật';dialog.showModal()}
  $('#close-dialog').addEventListener('click',()=>dialog.close());
  $('#dialog-add').addEventListener('click',()=>{if(dialogProduct){addToCart(dialogProduct);dialog.close()}});
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});

  // ---- Giỏ quan tâm, lưu ngay trên trình duyệt ----
  function saveCart(){try{localStorage.setItem(cartKey,JSON.stringify(cart))}catch{/* trình duyệt chặn lưu, vẫn dùng được trong phiên hiện tại */}}
  function countCart(){return Object.values(cart).reduce((sum,count)=>sum+(Number(count)||0),0)}
  function addToCart(id){if(!findProduct(id))return;cart[id]=Math.min(99,(Number(cart[id])||0)+1);saveCart();renderCart();showToast('Đã thêm bánh vào túi ♡')}
  function changeQty(id,delta){if(!findProduct(id))return;let next=(Number(cart[id])||0)+delta;if(next<=0)delete cart[id];else cart[id]=Math.min(99,next);saveCart();renderCart()}
  function renderCart(){
    // Xóa sản phẩm không còn tồn tại và các số lượng không hợp lệ
    for(const id of Object.keys(cart)){const qty=Number(cart[id]);if(!findProduct(id)||!Number.isInteger(qty)||qty<1)delete cart[id];else cart[id]=Math.min(qty,99)}
    const total=countCart();$('#cart-count').textContent=String(total);$('#cart-count').hidden=total===0;$('#drawer-cart-count').textContent=`(${total})`;
    const selected=data.products.filter(p=>cart[p.id]);
    const pricesKnown=selected.length>0&&selected.every(hasPrice);
    const totalPrice=pricesKnown?selected.reduce((sum,p)=>sum+p.price*cart[p.id],0):null;
    $('#cart-total').textContent=totalPrice!==null?money(totalPrice):'Chưa có báo giá';
    $('#copy-order').disabled=total===0;$('#clear-cart').disabled=total===0;
    $('#cart-items').innerHTML=selected.length?selected.map(p=>`<div class="cart-row"><img src="${html(p.image)}" alt=""><div class="cart-row-info"><strong>${html(p.name)}</strong><span class="small-price">${priceLabel(p)}${hasPrice(p)?' / '+html(p.unit):''}</span><div class="quantity"><button type="button" data-qty="-1" data-id="${html(p.id)}" aria-label="Bớt ${html(p.name)}">−</button><span>${cart[p.id]}</span><button type="button" data-qty="1" data-id="${html(p.id)}" aria-label="Thêm ${html(p.name)}">+</button></div></div><button class="cart-remove" type="button" data-remove="${html(p.id)}" aria-label="Xóa ${html(p.name)}">×</button></div>`).join(''):'<div class="cart-empty"><span class="empty-icon">🥐</span><strong>Túi bánh đang trống</strong>Khám phá món bánh bạn thích rồi bấm “Thêm” nhé!</div>';
    const contact=$('#cart-contact-actions');contact.innerHTML='';
    for(const [label,url] of [['Nhắn Zalo',data.store.zalo],['Facebook',data.store.facebook]])if(validLink(url)){const a=document.createElement('a');a.textContent=label+' ↗';a.href=url;a.target='_blank';a.rel='noopener noreferrer';contact.append(a)}
    if(data.store.phone){const a=document.createElement('a');a.href='tel:'+data.store.phone.replace(/[^\d+]/g,'');a.textContent='Gọi tiệm ↗';contact.append(a)}
  }
  $('#cart-items').addEventListener('click',e=>{const qty=e.target.closest('[data-qty]');if(qty){changeQty(qty.dataset.id,Number(qty.dataset.qty));return}const remove=e.target.closest('[data-remove]');if(remove){delete cart[remove.dataset.remove];saveCart();renderCart()}});
  function openCart(){closeChat();$('#drawer-overlay').hidden=false;$('#cart-drawer').classList.add('open');$('#cart-drawer').setAttribute('aria-hidden','false');document.body.classList.add('no-scroll');$('#close-cart').focus()}
  function closeCart(){$('#cart-drawer').classList.remove('open');$('#cart-drawer').setAttribute('aria-hidden','true');$('#drawer-overlay').hidden=true;document.body.classList.remove('no-scroll')}
  $('#open-cart').addEventListener('click',openCart);$('#contact-cart').addEventListener('click',openCart);$('#close-cart').addEventListener('click',closeCart);$('#drawer-overlay').addEventListener('click',closeCart);
  $('#clear-cart').addEventListener('click',()=>{cart={};saveCart();renderCart();showToast('Đã xóa danh sách bánh')});
  function orderText(){
    const selected=data.products.filter(p=>cart[p.id]);
    const haveAllPrices=selected.length>0&&selected.every(hasPrice);
    const total=haveAllPrices?selected.reduce((sum,p)=>sum+p.price*cart[p.id],0):null;
    return `Xin chào ${data.store.name}! Mình muốn hỏi thông tin và giá các sản phẩm sau:\n\n${selected.map((p,i)=>`${i+1}. ${p.name} (${p.subtitle || 'Biscotti'}): ${cart[p.id]} ${p.unit}${hasPrice(p)?' × '+money(p.price):' (chưa có giá)'}`).join('\n')}\n\n${total===null?'Mong tiệm báo giá và xác nhận tình trạng sản phẩm.':'Tổng dự kiến: '+money(total)}\nMình cũng muốn hỏi về cách nhận hàng và phí giao (nếu có). Cảm ơn tiệm!`;
  }
  async function copyText(text){if(navigator.clipboard&&window.isSecureContext){try{await navigator.clipboard.writeText(text);return true}catch{}}const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.left='-9999px';document.body.append(area);area.select();let ok=false;try{ok=document.execCommand('copy')}catch{}area.remove();return ok}
  $('#copy-order').addEventListener('click',async()=>{if(!countCart())return;const message=orderText();const copied=await copyText(message);if(copied)showToast('Đã sao chép lời nhắn. Bạn có thể gửi cho tiệm!');else{window.prompt('Sao chép nội dung lời nhắn bên dưới:',message)}});

  // ---- FAQ ----
  $('#faq-items').innerHTML=data.faq.map((f,i)=>`<div class="faq-item"><button class="faq-question" type="button" aria-expanded="${i===0}" aria-controls="faq-answer-${i}"><span>${html(f.question)}</span><span class="faq-plus">${i===0?'−':'+'}</span></button><p class="faq-answer" id="faq-answer-${i}" ${i===0?'':'hidden'}>${html(f.answer)}</p></div>`).join('');
  $('#faq-items').addEventListener('click',e=>{const btn=e.target.closest('.faq-question');if(!btn)return;const expanded=btn.getAttribute('aria-expanded')==='true';btn.setAttribute('aria-expanded',String(!expanded));btn.querySelector('.faq-plus').textContent=expanded?'+':'−';document.getElementById(btn.getAttribute('aria-controls')).hidden=expanded});

  // ---- Chatbot khách hàng: duy nhất Gemini + RAG qua backend ----
  const chatPanel=$('#chat-panel');
  let chatStarted=false, chatBusy=false;
  const chatHistory=[];
  function addMessage(message,who='bot') {
    const el=document.createElement('div');el.className='message '+who;
    el.textContent=message;
    $('#chat-messages').append(el);
    $('#chat-messages').scrollTop=$('#chat-messages').scrollHeight;
    return el;
  }
  const suggestions=['Có những vị nào?', 'Bánh nào có hạt sen?', 'Giá Mộc Kỷ Tử?', 'Cách bảo quản bánh?'];
  $('#chat-suggestions').innerHTML=suggestions.map(s=>`<button type="button">${html(s)}</button>`).join('');
  function openChat(){
    closeCart();chatPanel.classList.add('open');chatPanel.setAttribute('aria-hidden','false');
    $('#floating-chat').setAttribute('aria-expanded','true');
    if(!chatStarted){
      addMessage(`Chào bạn! ♡ Mình là trợ lý của ${data.store.name}. Mình có thể giới thiệu các loại bánh và giải đáp thắc mắc của bạn. Bạn muốn tìm hiểu điều gì ạ?`);
      chatStarted=true;
    }
    $('#chat-input').focus();
  }
  function closeChat(){chatPanel.classList.remove('open');chatPanel.setAttribute('aria-hidden','true');$('#floating-chat').setAttribute('aria-expanded','false')}
  for(const id of ['floating-chat','nav-chat','hero-chat','faq-chat'])$('#'+id).addEventListener('click',openChat);
  $('#close-chat').addEventListener('click',closeChat);
  async function askMocVi(message){
    const response=await fetch('/api/chat',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({message,history:chatHistory.slice(-8)})
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||'Không kết nối được trợ lý Mộc Vị.');
    if(typeof result.answer!=='string'||!result.answer.trim())throw new Error('Chưa có câu trả lời.');
    chatHistory.push({role:'user',text:message},{role:'model',text:result.answer});
    if(chatHistory.length>12)chatHistory.splice(0,chatHistory.length-12);
    return result.answer;
  }
  async function sendQuestion(question){
    const clean=String(question||'').trim();if(!clean||chatBusy)return;
    chatBusy=true;$('#chat-input').value='';
    addMessage(clean,'user');
    const bubble=addMessage('Mộc Vị đang trả lời bạn…','bot');
    const submit=$('#chat-form button[type="submit"]');if(submit)submit.disabled=true;
    try{bubble.textContent=await askMocVi(clean)}
    catch(err){
      console.warn('Moc Vi chatbot error:',err);
      bubble.textContent='Xin lỗi bạn, trợ lý đang tạm gián đoạn. Bạn vui lòng thử lại sau hoặc liên hệ trực tiếp với Mộc Vị nhé.';
    }finally{chatBusy=false;if(submit)submit.disabled=false;$('#chat-input').focus()}
  }
  $('#chat-form').addEventListener('submit',e=>{e.preventDefault();sendQuestion($('#chat-input').value)});
  $('#chat-suggestions').addEventListener('click',e=>{if(e.target.matches('button'))sendQuestion(e.target.textContent)});

  // ---- Menu mobile + toast + phím Escape ----
  $('#mobile-menu-btn').addEventListener('click',()=>{const nav=$('#mobile-menu');nav.hidden=!nav.hidden;$('#mobile-menu-btn').setAttribute('aria-expanded',String(!nav.hidden))});
  $$('#mobile-menu a').forEach(link=>link.addEventListener('click',()=>{$('#mobile-menu').hidden=true;$('#mobile-menu-btn').setAttribute('aria-expanded','false')}));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeChat();closeCart()}});
  function showToast(str){const el=$('#toast');el.textContent=str;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2700)}
  renderFilters();renderProducts();renderCart();
})();
