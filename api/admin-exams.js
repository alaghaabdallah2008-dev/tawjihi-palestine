const h = require('./_lib/inquiries');
module.exports = async (req,res) => {
  if (req.method !== 'POST') return h.json(res,405,{error:'Method not allowed'});
  try {
    const body=h.bodyOf(req);
    if (!(await h.adminAllowed(body.password))) return h.json(res,401,{error:'كلمة مرور المشرف غير صحيحة.'});
    const action=String(body.action||'list');
    if (action==='list') {
      const exams=await h.db('exams?select=id,title,branch,subject,duration_minutes,questions,is_published,result_mode,results_release_at,results_released,program_code,program_slot,opens_at,closes_at,created_at,updated_at&order=created_at.desc');
      return h.json(res,200,{exams:exams||[]});
    }
    if (action==='save') {
      const id=String(body.id||'');
      const title=String(body.title||'').trim();
      const branch=String(body.branch||'').trim();
      const subject=String(body.subject||'').trim();
      const duration=Math.max(1,Math.min(600,Number(body.duration_minutes)||30));
      const questions=Array.isArray(body.questions)?body.questions:[];
      if (!title || !questions.length) return h.json(res,400,{error:'أدخل عنوان الاختبار وأضف سؤالاً واحداً على الأقل.'});
      if (questions.some(q=>!q.text || !Array.isArray(q.options) || q.options.length!==4 || !Number.isInteger(q.correct) || q.correct<0 || q.correct>3 || q.options.some(x=>!String(x||'').trim()))) return h.json(res,400,{error:'تأكد من أن لكل سؤال أربعة خيارات وإجابة صحيحة.'});
      const programCode=String(body.program_code||'').trim();
      const programSlot=programCode==='trial2026_1'?Number(body.program_slot):null;
      const opensAt=body.opens_at?new Date(body.opens_at):null;
      const closesAt=body.closes_at?new Date(body.closes_at):null;
      if(programCode && programCode!=='trial2026_1') return h.json(res,400,{error:'رمز البرنامج غير صالح.'});
      if(programCode==='trial2026_1' && (!Number.isInteger(programSlot)||programSlot<1||programSlot>7||!opensAt||!closesAt||!Number.isFinite(opensAt.getTime())||!Number.isFinite(closesAt.getTime())||closesAt<=opensAt)) return h.json(res,400,{error:'حدد رقم الامتحان من 1 إلى 7 وموعد فتح وإغلاق صحيحين.'});
      const row={title,branch,subject,duration_minutes:duration,questions:questions.map(q=>({text:String(q.text).slice(0,2000),options:q.options.map(x=>String(x).slice(0,500)),correct:q.correct})),...(programCode?{program_code:programCode,program_slot:programSlot,opens_at:opensAt.toISOString(),closes_at:closesAt.toISOString()}:{program_code:null,program_slot:null,opens_at:null,closes_at:null}),updated_at:new Date().toISOString()};
      let result;
      if (id) result=await h.db('exams?id=eq.'+encodeURIComponent(id)+'&select=*',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
      else result=await h.db('exams?select=*',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
      return h.json(res,200,{exam:result?.[0]||null});
    }
    if (action==='delete') {
      await h.db('exams?id=eq.'+encodeURIComponent(String(body.id||'')),{method:'DELETE',headers:{Prefer:'return=minimal'}});
      return h.json(res,200,{ok:true});
    }
    if (action==='publish' || action==='release') {
      const id=encodeURIComponent(String(body.id||''));
      const current=await h.db('exams?id=eq.'+id+'&select=program_code,opens_at,closes_at');
      if(action==='publish' && body.value && current?.[0]?.program_code==='trial2026_1' && (!current[0].opens_at || !current[0].closes_at || new Date(current[0].closes_at)<=new Date(current[0].opens_at))) return h.json(res,400,{error:'يجب تحديد موعد فتح وإغلاق صالح قبل نشر الامتحان.'});
      const patch=action==='publish'?{is_published:!!body.value,updated_at:new Date().toISOString()}:{result_mode:body.mode||'manual',results_release_at:body.release_at||null,results_released:!!body.released,updated_at:new Date().toISOString()};
      if (action==='release' && !['immediate','scheduled','manual'].includes(patch.result_mode)) return h.json(res,400,{error:'طريقة نشر النتائج غير صحيحة.'});
      if (action==='release' && patch.result_mode==='scheduled' && (!patch.results_release_at || !Number.isFinite(Date.parse(patch.results_release_at)))) return h.json(res,400,{error:'أدخل تاريخ ووقتًا صحيحين لصدور النتائج.'});
      await h.db('exams?id=eq.'+id,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(patch)});
      return h.json(res,200,{ok:true});
    }
    if (action==='results') {
      const id=encodeURIComponent(String(body.id||''));
      const rows=await h.db('exam_results?exam_id=eq.'+id+'&select=id,student_id,student_name,student_email,score,total_questions,correct_count,submitted_at&order=submitted_at.desc');
      const sessions=await h.db('exam_sessions?exam_id=eq.'+id+'&select=student_id,started_at');
      const startByStudent=Object.fromEntries((sessions||[]).map(x=>[x.student_id,x.started_at]));
      const results=(rows||[]).map(r=>{const startedAt=startByStudent[r.student_id]||null;const durationSeconds=startedAt?Math.max(0,Math.floor((new Date(r.submitted_at).getTime()-new Date(startedAt).getTime())/1000)):null;return {...r,started_at:startedAt,duration_seconds:durationSeconds};});
      return h.json(res,200,{results});
    }
    return h.json(res,400,{error:'إجراء غير معروف.'});
  } catch(e) { return h.json(res,500,{error:e.message||'حدث خطأ في الخادم.'}); }
};
