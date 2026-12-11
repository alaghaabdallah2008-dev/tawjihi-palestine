const h = require('./_lib/inquiries');

module.exports = async (req,res) => {
  if (req.method !== 'POST') return h.json(res,405,{error:'Method not allowed'});
  try {
    const body=h.bodyOf(req);
    if (!(await h.adminAllowed(body.password))) return h.json(res,401,{error:'كلمة مرور المشرف غير صحيحة.'});
    const action=String(body.action||'list');
    if (action==='list') {
      const exams=await h.db('exams?program_code=is.null&select=id,title,branch,subject,duration_minutes,questions,is_published,result_mode,results_release_at,results_released,created_at,updated_at&order=created_at.desc');
      return h.json(res,200,{exams:exams||[]});
    }
    if (action==='save') {
      const id=String(body.id||'');
      const title=String(body.title||'').trim();
      const branch=String(body.branch||'').trim();
      const subject=String(body.subject||'').trim();
      const duration=Math.max(1,Math.min(600,Number(body.duration_minutes)||30));
      const questions=Array.isArray(body.questions)?body.questions:[];
      if (!title) return h.json(res,400,{error:'أدخل عنوان الاختبار.'});
      if (!questions.length) return h.json(res,400,{error:'أضف أسئلة الاختبار قبل الحفظ.'});
      if (questions.some(q=>!String(q?.text||'').trim() || !Array.isArray(q.options) || q.options.length!==4 || !Number.isInteger(q.correct) || q.correct<0 || q.correct>3 || q.options.some(x=>!String(x||'').trim()))) return h.json(res,400,{error:'تأكد من أن لكل سؤال نصاً وأربعة خيارات مكتملة وإجابة صحيحة محددة.'});
      const row={title,branch,subject,duration_minutes:duration,questions:questions.map(q=>({text:String(q.text).slice(0,2000),options:q.options.map(x=>String(x).slice(0,500)),correct:q.correct})),updated_at:new Date().toISOString()};
      let result;
      if (id) result=await h.db('exams?id=eq.'+encodeURIComponent(id)+'&program_code=is.null&select=*',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
      else result=await h.db('exams?select=*',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({...row,program_code:null})});
      return h.json(res,200,{exam:result?.[0]||null});
    }
    if (action==='delete') {
      await h.db('exams?id=eq.'+encodeURIComponent(String(body.id||''))+'&program_code=is.null',{method:'DELETE',headers:{Prefer:'return=minimal'}});
      return h.json(res,200,{ok:true});
    }
    if (action==='publish' || action==='release') {
      const id=encodeURIComponent(String(body.id||''));
      const patch=action==='publish'?{is_published:!!body.value,updated_at:new Date().toISOString()}:{result_mode:body.mode||'manual',results_release_at:body.release_at||null,results_released:!!body.released,updated_at:new Date().toISOString()};
      if (action==='release' && !['immediate','scheduled','manual'].includes(patch.result_mode)) return h.json(res,400,{error:'طريقة نشر النتائج غير صحيحة.'});
      if (action==='release' && patch.result_mode==='scheduled' && (!patch.results_release_at || !Number.isFinite(Date.parse(patch.results_release_at)))) return h.json(res,400,{error:'أدخل تاريخ ووقتًا صحيحين لصدور النتائج.'});
      await h.db('exams?id=eq.'+id+'&program_code=is.null',{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(patch)});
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