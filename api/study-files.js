const h=require('./_lib/inquiries');
const crypto=require('crypto');
const BUCKET='study-files';
module.exports=async(req,res)=>{
 try{
  const body=h.bodyOf(req);
  if(req.method!=='POST') return h.json(res,405,{error:'Method not allowed'});
  const action=String(body.action||'list');
  const admin=await h.adminAllowed(body.adminPassword);
  if(action==='upload'||action==='delete'){
   if(!admin)return h.json(res,401,{error:'كلمة مرور المشرف غير صحيحة.'});
  }
  if(action==='upload'){
   const title=String(body.title||'').trim().slice(0,120);
   const category=String(body.category||'عام').trim().slice(0,60);
   const filename=String(body.fileName||'file').replace(/[^\p{L}\p{N}._ -]/gu,'_').slice(0,120);
   const mime=String(body.mime||'application/octet-stream');
   const allowed=['application/pdf','image/jpeg','image/png','image/webp','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
   if(!title||!allowed.includes(mime))return h.json(res,400,{error:'اسم الملف أو نوعه غير صالح.'});
   const bytes=Buffer.from(String(body.base64||''),'base64');
   if(!bytes.length||bytes.length>4*1024*1024)return h.json(res,400,{error:'حجم الملف يجب ألا يتجاوز 4 ميغابايت.'});
   const path=crypto.randomUUID()+'/'+Date.now()+'-'+filename;
   await h.storage('object/'+BUCKET+'/'+path.split('/').map(encodeURIComponent).join('/'),{method:'POST',headers:{'Content-Type':mime,'x-upsert':'false'},body:bytes});
   const rows=await h.db('study_files?select=*',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({title,category,file_name:filename,mime_type:mime,file_path:path,file_size:bytes.length,created_at:new Date().toISOString()})});
   return h.json(res,200,{file:rows?.[0]});
  }
  if(action==='delete'){
   const id=String(body.id||'');
   const rows=await h.db('study_files?id=eq.'+encodeURIComponent(id)+'&select=id,file_path');
   if(!rows?.length)return h.json(res,404,{error:'الملف غير موجود.'});
   await h.storage('object/'+BUCKET+'/'+rows[0].file_path.split('/').map(encodeURIComponent).join('/'),{method:'DELETE'});
   await h.db('study_files?id=eq.'+encodeURIComponent(id),{method:'DELETE'});
   return h.json(res,200,{ok:true});
  }
  const rows=await h.db('study_files?select=id,title,category,file_name,mime_type,file_size,created_at&order=created_at.desc');
  const files=[];
  for(const row of rows||[]){
   const full=await h.db('study_files?id=eq.'+encodeURIComponent(row.id)+'&select=file_path');
   if(!full?.[0])continue;
   const signed=await h.storage('object/sign/'+BUCKET+'/'+full[0].file_path.split('/').map(encodeURIComponent).join('/'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:3600})});
   const u=signed.signedURL||signed.signedUrl;
   files.push({...row,url:u?.startsWith('http')?u:(u? h.SUPABASE_URL+'/storage/v1'+u:null)});
  }
  return h.json(res,200,{files});
 }catch(e){return h.json(res,500,{error:e.message||'تعذر التعامل مع الملفات.'});}
};