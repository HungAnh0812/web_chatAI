(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  let csrf='';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function note(id,msg,isError=false){el(id).textContent=msg;el(id).className='notice '+(isError?'error':'success')}
  async function api(url, opts={}){
    const headers={...(opts.headers||{})};
    if(opts.method && opts.method.toUpperCase()!=='GET')headers['X-CSRF-Token']=csrf;
    const response=await fetch(url,{...opts,headers,credentials:'same-origin'});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||`HTTP ${response.status}`);
    return data;
  }
  async function refresh(){
    const data=await api('/api/admin/documents');
    el('dashboard').hidden=false;
    el('total-count').textContent=data.documents.length;
    el('public-count').textContent=data.documents.filter(x=>x.public).length;
    el('chunk-count').textContent=data.documents.reduce((n,x)=>n+x.chunks_count,0);
    const target=el('documents');target.innerHTML='';
    if(!data.documents.length){target.innerHTML='<p>Kho còn trống. Hãy tải file ở bảng bên trên để bắt đầu.</p>';return}
    for(const doc of data.documents){
      const item=document.createElement('div');item.className='document-item';
      const date=String(doc.uploaded_at||'').replace('T',' ').slice(0,16)+' UTC';
      item.innerHTML=`<div class="doc-left"><span class="file-badge">${esc(doc.extension.replace('.','').toUpperCase())}</span><div><strong>${esc(doc.filename)}</strong><small>${doc.chunks_count} đoạn • ${(doc.file_size/1024).toFixed(1)} KB • ${esc(date)}</small></div></div><div class="doc-actions"><span class="state ${doc.public?'on':'off'}">${doc.public?'CÔNG KHAI':'RIÊNG TƯ'}</span><button class="secondary" data-action="preview" type="button">Xem</button><button class="secondary" data-action="toggle" type="button">${doc.public?'Đặt riêng tư':'Cho AI dùng'}</button><button class="danger" data-action="remove" type="button">Xóa</button></div>`;
      item.querySelector('[data-action=toggle]').addEventListener('click',async()=>{
        try{await api('/api/admin/documents/'+encodeURIComponent(doc.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({public:!doc.public})});await refresh()}
        catch(err){alert(err.message)}
      });
      item.querySelector('[data-action=remove]').addEventListener('click',async()=>{
        if(!confirm('Xóa hẳn tài liệu '+doc.filename+' khỏi kho?'))return;
        try{await api('/api/admin/documents/'+encodeURIComponent(doc.id),{method:'DELETE'});await refresh()}
        catch(err){alert(err.message)}
      });
      item.querySelector('[data-action=preview]').addEventListener('click',async()=>{
        const existing=item.querySelector('.preview');if(existing){existing.remove();return}
        try{
          const detail=await api('/api/admin/documents/'+encodeURIComponent(doc.id)+'/preview');
          const box=document.createElement('div');box.className='preview';
          box.textContent=detail.parts.map(p=>p.location+'\n'+p.content).join('\n\n');
          item.after(box);
        }catch(err){alert(err.message)}
      });
      target.append(item);
    }
  }
  async function login(){
    try{await refresh();el('login-panel').hidden=true;el('dashboard').hidden=false;el('admin-password').value='';}
    catch(e){el('dashboard').hidden=true;el('login-panel').hidden=false;note('login-note',e.message,true);}
  }
  el('login-form').addEventListener('submit',async e=>{
    e.preventDefault();
    try{
      const response=await fetch('/api/admin/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:el('admin-password').value})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||'Không thể đăng nhập');
      csrf=data.csrf;
      await login();
    }catch(err){note('login-note',err.message,true)}
  });
  el('doc-file').addEventListener('change',()=>el('selected-file').textContent=el('doc-file').files?.[0]?.name||'Chưa chọn tệp');
  el('upload-form').addEventListener('submit',async e=>{
    e.preventDefault();const file=el('doc-file').files?.[0];if(!file)return;
    const data=new FormData();data.append('file',file);data.append('public',el('file-public').checked?'true':'false');
    const btn=el('upload-button');btn.disabled=true;btn.textContent='Đang đọc và tạo các đoạn...';
    try{const response=await api('/api/admin/documents',{method:'POST',body:data});note('upload-note','Đã thêm: '+response.document.filename+' ('+response.document.chunks_count+' đoạn).');el('upload-form').reset();el('selected-file').textContent='Chưa chọn tệp';await refresh()}
    catch(err){note('upload-note',err.message,true)}finally{btn.disabled=false;btn.textContent='+ Thêm vào kho tài liệu'}
  });
  el('refresh').addEventListener('click',()=>refresh().catch(e=>alert(e.message)));
  el('logout').addEventListener('click',async()=>{
    try{await api('/api/admin/logout',{method:'POST'})}catch{}
    csrf='';el('dashboard').hidden=true;el('login-panel').hidden=false;
    note('login-note','Đã đăng xuất.');
  });
  fetch('/api/admin/session',{credentials:'same-origin'})
    .then(r=>r.json()).then(data=>{if(data.authenticated){csrf=data.csrf;login()}})
    .catch(()=>{});
})();
