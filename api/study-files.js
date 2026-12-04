const h=require('./_lib/inquiries');
const crypto=require('crypto');
const BUCKET='study-files';
const MAX_FILE_SIZE=50*1024*1024;
const allowed=['application/pdf','image/jpeg','image/png','image/webp','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
function safeName(value){return String(value||'file').replace(/[^\p{L}\p{N}._ -]/gu,'_').slice(0,120)||'file';}
function fileExtension(mime){return ({'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','application/msword':'.doc','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'.docx','application/vnd.ms-powerpoint':'.ppt','application/vnd.openxmlformats-officedocument.presentationml.presentation':'.pptx','application/vnd.ms-excel':'.xls','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'.xlsx'})[mime]||'';}
function safePath(value){const p=String(value||'').split('/');if(p.length!==2||p.some(x=>!x||x==='.'||x==='..'))throw new Error('مسار الملف غير صالح.');return p;}
module.exports=async(req,res)=>{
 try{
  const body=h.bodyOf(req);
  if(req.method!=='POST') return h.json(res,405,{error:'Method not allowed'});
  const action=String(body.action||'list');
  const admin=await h.adminAllowed(body.adminPassword);
  if(['upload-url','complete-upload','delete','rename'].includes(action)){
   if(!admin)return h.json(res,401,{error:'كلمة مرور المشرف غير صحيحة.'});
  }
  if(action==='upload-url'){
   const title=String(body.title||'').trim().slice(0,120);
   const category=String(body.category||'عام').trim().slice(0,60);
   const filename=safeName(body.fileName);
   const mime=String(body.mime||'application/octet-stream');
   const size=Number(body.size);
   if(!title||!allowed.includes(mime))return h.json(res,400,{error:'اسم الملف أو نوعه غير صالح.'});
   if(!Number.isSafeInteger(size)||size<1||size>MAX_FILE_SIZE)return h.json(res,400,{error:'حجم الملف يجب ألا يتجاوز 50 ميغابايت.'});
   const ext=fileExtension(mime)||((filename.match(/\.[A-Za-z0-9]{1,8}$/)||[])[0]||'');
   const path=crypto.randomUUID()+'/'+Date.now()+'-'+crypto.randomBytes(8).toString('hex')+ext;
   const signed=await h.storage('object/upload/sign/'+BUCKET+'/'+path.split('/').map(encodeURIComponent).join('/'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({})});
   const signedPath=signed.url||signed.signedURL||signed.signedUrl;
   const token=signed.token;
   if(!signedPath||!token)throw new Error('تعذر إنشاء رابط رفع آمن.');
   const uploadUrl=signedPath.startsWith('http')?signedPath:(h.SUPABASE_URL+'/storage/v1'+signedPath);
   return h.json(res,200,{path,token,uploadUrl});
  }
  if(action==='complete-upload'){
   const title=String(body.title||'').trim().slice(0,120);
   const category=String(body.category||'عام').trim().slice(0,60);
   const filename=safeName(body.fileName);
   const mime=String(body.mime||'application/octet-stream');
   const size=Number(body.size);
   const parts=safePath(body.path);
   if(!title||!allowed.includes(mime)||!Number.isSafeInteger(size)||size<1||size>MAX_FILE_SIZE)return h.json(res,400,{error:'بيانات الملف غير صالحة.'});
   const rows=await h.db('study_files?select=id',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({title,category,file_name:filename,mime_type:mime,file_path:parts.join('/'),file_size:size,created_at:new Date().toISOString()})});
   return h.json(res,200,{file:rows?.[0]});
  }
  if(action==='rename'){
   const id=String(body.id||'').trim();
   const title=String(body.title||'').trim().slice(0,120);
   if(!id||!title)return h.json(res,400,{error:'اكتب اسمًا صالحًا للملف.'});
   const existing=await h.db('study_files?id=eq.'+encodeURIComponent(id)+'&select=id');
   if(!existing?.length)return h.json(res,404,{error:'الملف غير موجود.'});
   await h.db('study_files?id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({title})});
   return h.json(res,200,{ok:true,title});
  }
  if(action==='delete'){
   const id=String(body.id||'');
   const rows=await h.db('study_files?id=eq.'+encodeURIComponent(id)+'&select=id,file_path');
   if(!rows?.length)return h.json(res,404,{error:'الملف غير موجود.'});
   await h.storage('object/'+BUCKET+'/'+rows[0].file_path.split('/').map(encodeURIComponent).join('/'),{method:'DELETE'});
   await h.db('study_files?id=eq.'+encodeURIComponent(id),{method:'DELETE'});
   return h.json(res,200,{ok:true});
  }
  if(action==='download-url'){
   const id=String(body.id||'').trim();
   if(!id)return h.json(res,400,{error:'معرّف الملف غير صالح.'});
   const rows=await h.db('study_files?id=eq.'+encodeURIComponent(id)+'&select=id,title,file_name,mime_type,file_path');
   if(!rows?.length||!rows[0].file_path)return h.json(res,404,{error:'الملف غير موجود.'});
   const row=rows[0];
   const signed=await h.storage('object/sign/'+BUCKET+'/'+row.file_path.split('/').map(encodeURIComponent).join('/'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:3600})});
   const u=signed.signedURL||signed.signedUrl;
   const signedUrl=u?.startsWith('http')?u:(u?h.SUPABASE_URL+'/storage/v1'+u:null);
   if(!signedUrl)return h.json(res,502,{error:'تعذر إنشاء رابط تحميل الملف.'});
   const damagedName=/^_+(?:\\.[A-Za-z0-9]+)?$/.test(row.file_name||'');
   const fallbackName=safeName(row.title||'ملف')+(fileExtension(row.mime_type)||'');
   const originalName=damagedName?fallbackName:(row.file_name||fallbackName);
   const finalUrl=signedUrl+(signedUrl.includes('?')?'&':'?')+'download='+encodeURIComponent(originalName);
   return h.json(res,200,{url:finalUrl});
  }
  // Load all file links in parallel batches so the page is ready to open files immediately.
  const rows=await h.db('study_files?select=id,title,category,file_name,mime_type,file_size,created_at,file_path&order=created_at.desc');
  const files=[];
  const batchSize=15;
  for(let i=0;i<(rows||[]).length;i+=batchSize){
   const batch=rows.slice(i,i+batchSize);
   const ready=await Promise.all(batch.map(async row=>{
    const damagedName=/^_+(?:\\.[A-Za-z0-9]+)?$/.test(row.file_name||'');
    const fallbackName=safeName(row.title||'ملف')+(fileExtension(row.mime_type)||'');
    const fileName=damagedName?fallbackName:(row.file_name||fallbackName);
    try{
     const signed=await h.storage('object/sign/'+BUCKET+'/'+row.file_path.split('/').map(encodeURIComponent).join('/'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:3600})});
     const u=signed.signedURL||signed.signedUrl;
     const signedUrl=u?.startsWith('http')?u:(u?h.SUPABASE_URL+'/storage/v1'+u:null);
     const url=signedUrl?(signedUrl+(signedUrl.includes('?')?'&':'?')+'download='+encodeURIComponent(fileName)):null;
     return {...row,file_name:fileName,url};
    }catch(_){return {...row,file_name:fileName,url:null};}
   }));
   files.push(...ready);
  }
  return h.json(res,200,{files:files.map(({file_path,...file})=>file)});
 }catch(e){return h.json(res,500,{error:e.message||'تعذر التعامل مع الملفات.'});}
};