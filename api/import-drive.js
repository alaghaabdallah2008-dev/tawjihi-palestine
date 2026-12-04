const h=require('./_lib/inquiries');
const BUCKET='study-files';
const MAX_FILE_SIZE=50*1024*1024;
const FOLDER_ID='1SeZUi_kejP81vLJtsnFfg4dd4LOYt5N8';

function safeName(value){
 return String(value||'file').replace(/[\/\\:*?"<>|]/g,'_').replace(/[\r\n\0]/g,'').slice(0,120)||'file';
}
function filePath(id){
 if(!/^[A-Za-z0-9_-]{10,200}$/.test(String(id||'')))throw new Error('معرّف ملف Google Drive غير صالح.');
 return 'drive/'+id+'.pdf';
}
async function driveRequest(url){
 const response=await fetch(url);
 if(!response.ok){
  let detail='';
  try{
   const data=await response.json();
   detail=data.error?.message||JSON.stringify(data.error||data);
  }catch(_){detail=(await response.text()).slice(0,300);}
  throw new Error('Google Drive API رفض الطلب (HTTP '+response.status+'): '+detail);
 }
 return response;
}
async function listDriveFiles(apiKey,rootFolderId){
 const all=[];
 const pending=[rootFolderId];
 const visited=new Set();
 const seenFiles=new Set();
 // Read several folders in parallel to avoid waiting for every subfolder in sequence.
 while(pending.length){
  const batch=[];
  while(pending.length&&batch.length<5){
   const id=pending.shift();
   if(!visited.has(id)){visited.add(id);batch.push(id);}
  }
  const results=await Promise.all(batch.map(async folderId=>{
   const folderFiles=[];
   let pageToken='';
   do{
    const params=new URLSearchParams({
     q:"'"+folderId.replace(/'/g,"\\'")+"' in parents and trashed=false",
     pageSize:'1000',
     fields:'nextPageToken,files(id,name,mimeType,size,modifiedTime,shortcutDetails(targetId,targetMimeType))',
     key:apiKey,
     supportsAllDrives:'true',
     includeItemsFromAllDrives:'true'
    });
    if(pageToken)params.set('pageToken',pageToken);
    const response=await driveRequest('https://www.googleapis.com/drive/v3/files?'+params.toString());
    const data=await response.json();
    folderFiles.push(...(data.files||[]));
    pageToken=data.nextPageToken||'';
   }while(pageToken);
   return folderFiles;
  }));
  for(const files of results){
   for(const file of files){
    if(file.mimeType==='application/pdf'){
     if(!seenFiles.has(file.id)){all.push(file);seenFiles.add(file.id);}
    }else if(file.mimeType==='application/vnd.google-apps.folder'){
     if(!visited.has(file.id))pending.push(file.id);
    }else if(file.mimeType==='application/vnd.google-apps.shortcut'){
     const targetId=file.shortcutDetails?.targetId;
     const targetMimeType=file.shortcutDetails?.targetMimeType;
     if(targetId&&targetMimeType==='application/pdf'&&!seenFiles.has(targetId)){
      all.push({...file,id:targetId,mimeType:targetMimeType});seenFiles.add(targetId);
     }else if(targetId&&targetMimeType==='application/vnd.google-apps.folder'&&!visited.has(targetId)){
      pending.push(targetId);
     }
    }
   }
  }
 }
 return all;
}
module.exports=async(req,res)=>{
 try{
  if(req.method!=='POST')return h.json(res,405,{error:'Method not allowed'});
  const body=h.bodyOf(req);
  const admin=await h.adminAllowed(body.adminPassword);
  if(!admin)return h.json(res,401,{error:'كلمة مرور المشرف غير صحيحة.'});
  const apiKey=String(process.env.GOOGLE_DRIVE_API_KEY||'').trim();
  if(!apiKey)return h.json(res,500,{error:'متغير GOOGLE_DRIVE_API_KEY غير موجود في إعدادات Vercel.'});
  const folderId=String(body.folderId||FOLDER_ID).trim();
  if(!/^[A-Za-z0-9_-]{10,200}$/.test(folderId))return h.json(res,400,{error:'رابط أو معرّف مجلد Google Drive غير صالح.'});
  if(body.action==='list'){
   const files=await listDriveFiles(apiKey,folderId);
   return h.json(res,200,{files:files.map(f=>({id:f.id,name:f.name,size:Number(f.size||0),modifiedTime:f.modifiedTime||null}))});
  }
  if(body.action==='import'){
   const id=String(body.fileId||'');
   const path=filePath(id);
   const existing=await h.db('study_files?select=id,title,file_name&file_path=eq.'+encodeURIComponent(path));
   if(existing?.length)return h.json(res,200,{ok:true,alreadyImported:true,file:existing[0]});
   const fileResponse=await driveRequest('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media&key='+encodeURIComponent(apiKey));
   const declaredSize=Number(fileResponse.headers.get('content-length')||body.size||0);
   if(declaredSize>MAX_FILE_SIZE)return h.json(res,413,{error:'الملف '+safeName(body.fileName)+' يتجاوز الحد الأقصى 50 ميغابايت.'});
   const buffer=Buffer.from(await fileResponse.arrayBuffer());
   if(!buffer.length||buffer.length>MAX_FILE_SIZE)return h.json(res,413,{error:'حجم الملف فارغ أو يتجاوز 50 ميغابايت.'});
   if(buffer.length<5||buffer.subarray(0,5).toString('ascii')!=='%PDF-')throw new Error('الملف الذي أعاده Google Drive ليس ملف PDF صالحًا أو يتطلب صلاحية إضافية.');
   const filename=safeName(body.fileName||'ملف.pdf');
   const title=filename.replace(/\.pdf$/i,'').slice(0,120)||'ملف PDF';
   const category=String(body.category||'عام').trim().slice(0,60)||'عام';
   await h.storage('object/'+BUCKET+'/'+path.split('/').map(encodeURIComponent).join('/'),{
    method:'POST',
    headers:{'Content-Type':'application/pdf','x-upsert':'false'},
    body:buffer
   });
   try{
    const rows=await h.db('study_files?select=id,title,file_name',{
     method:'POST',
     headers:{Prefer:'return=representation'},
     body:JSON.stringify({title,category,file_name:filename,mime_type:'application/pdf',file_path:path,file_size:buffer.length,created_at:new Date().toISOString()})
    });
    return h.json(res,200,{ok:true,alreadyImported:false,file:rows?.[0]||null});
   }catch(error){
    try{await h.storage('object/'+BUCKET+'/'+path.split('/').map(encodeURIComponent).join('/'),{method:'DELETE'});}catch(_){}
    throw error;
   }
  }
  return h.json(res,400,{error:'الإجراء غير معروف.'});
 }catch(e){
  return h.json(res,500,{error:e.message||'تعذر استيراد ملفات Google Drive.'});
 }
};
