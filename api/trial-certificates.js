const h=require('./_lib/inquiries');
const crypto=require('crypto');
const TRIAL_SUBJECTS=['اللغة العربية','الفيزياء','الكيمياء','الأحياء','الرياضيات','اللغة الإنجليزية'];
function released(e,now){return !!(e.results_released||e.result_mode==='immediate'||(e.result_mode==='scheduled'&&e.results_release_at&&Date.parse(e.results_release_at)<=now));}
module.exports=async(req,res)=>{
 try{
  if(req.method==='GET'){
   const code=String(req.query?.code||'').trim().toUpperCase();
   if(!/^[A-F0-9]{12}$/.test(code))return h.json(res,400,{valid:false,error:'رقم الشهادة غير صالح.'});
   const rows=await h.db('trial_exam_certificates?certificate_code=eq.'+encodeURIComponent(code)+'&select=certificate_code,student_name,program_code,average,subject_scores,issued_at');
   const c=rows?.[0];if(!c)return h.json(res,404,{valid:false,error:'لم يتم العثور على شهادة بهذا الرقم.'});
   return h.json(res,200,{valid:true,certificate:{code:c.certificate_code,name:c.student_name,program:c.program_code,average:Number(c.average),subjects:c.subject_scores||[],issued_at:c.issued_at}});
  }
  if(req.method!=='POST')return h.json(res,405,{error:'Method not allowed'});
  const user=await h.studentFromRequest(req);if(!user?.id)return h.json(res,401,{error:'سجّل الدخول أولاً.'});
  const exams=await h.db("exams?program_code=eq.trial2026_1&is_published=eq.true&select=id,title,subject,program_slot,questions,closes_at,result_mode,results_release_at,results_released&order=program_slot.asc");
  const now=Date.now();
  const slots=(exams||[]).map(e=>Number(e.program_slot));
  if((exams||[]).length!==6||new Set(slots).size!==6||!exams.every(e=>Number(e.program_slot)>=1&&Number(e.program_slot)<=6&&Array.isArray(e.questions)&&e.questions.length===40&&e.closes_at&&Date.parse(e.closes_at)<=now&&released(e,now)))return h.json(res,403,{error:'تصدر الشهادة بعد إغلاق الامتحانات الستة وإعلان نتائجها جميعًا، على أن يحتوي كل امتحان على 40 سؤالاً.'});
  const examIds=exams.map(e=>e.id);
  const examFilter='in.('+examIds.map(id=>encodeURIComponent(id)).join(',')+')';
  const [results,absences]=await Promise.all([
   h.db('exam_results?student_id=eq.'+encodeURIComponent(user.id)+'&exam_id='+examFilter+'&select=exam_id,score,total_questions'),
   h.db('trial_exam_absences?student_id=eq.'+encodeURIComponent(user.id)+'&exam_id='+examFilter+'&select=exam_id,score,total_questions')
  ]);
  const records=[...(results||[]),...(absences||[])];
  const scores=new Map();for(const r of records){if(Number(r.total_questions)!==40)return h.json(res,409,{error:'تعذر إصدار الشهادة لأن إحدى نتائج البرنامج لا تتضمن 40 سؤالاً معتمداً.'});scores.set(r.exam_id,Number(r.score)||0);}
  if(!exams.every(e=>scores.has(e.id)))return h.json(res,403,{error:'لم تكتمل نتائجك الستة بعد. انتظر تسجيل الغياب تلقائيًا إذا تغيبت عن امتحان.'});
  const subjects=exams.map(e=>{
   const slot=Number(e.program_slot),score=Number(scores.get(e.id));
   if(!Number.isFinite(score)||score<0||score>100)throw new Error('إحدى علامات المواد خارج النطاق الصحيح من 100.');
   return {slot,subject:TRIAL_SUBJECTS[slot-1],score:Math.round(score*100)/100};
  }).sort((a,b)=>a.slot-b.slot);
  const total=subjects.reduce((sum,x)=>sum+x.score,0);
  const average=Math.round(total/6*100)/100;
  const profiles=await h.db('trial_exam_student_profiles?student_id=eq.'+encodeURIComponent(user.id)+'&select=full_name');
  const name=String(profiles?.[0]?.full_name||'').trim();
  if(!name)return h.json(res,403,{error:'أكمل تسجيل اسمك الرباعي من قائمة الامتحانات أولاً.'});
  const existing=await h.db('trial_exam_certificates?student_id=eq.'+encodeURIComponent(user.id)+'&program_code=eq.trial2026_1&select=certificate_code');
  const certificateData={student_name:name,student_email:user.email||'',average,subject_scores:subjects};
  if(existing?.[0]?.certificate_code){
   await h.db('trial_exam_certificates?student_id=eq.'+encodeURIComponent(user.id)+'&program_code=eq.trial2026_1',{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(certificateData)});
  }else{
   const code=crypto.randomBytes(6).toString('hex').toUpperCase();
   await h.db('trial_exam_certificates',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({student_id:user.id,program_code:'trial2026_1',certificate_code:code,...certificateData})});
  }
  const rows=await h.db('trial_exam_certificates?student_id=eq.'+encodeURIComponent(user.id)+'&program_code=eq.trial2026_1&select=certificate_code,student_name,average,subject_scores,issued_at');
  const c=rows?.[0];if(!c)throw new Error('تعذر إصدار الشهادة. حاول مرة أخرى.');
  return h.json(res,200,{certificate:{code:c.certificate_code,name:c.student_name,average:Number(c.average),subjects:c.subject_scores||[],issued_at:c.issued_at}});
 }catch(e){return h.json(res,500,{error:e.message||'تعذر إصدار الشهادة.'});}
};