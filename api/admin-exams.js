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
    if (action==='program-results') {
      const exams=await h.db("exams?program_code=eq.trial2026_1&select=id,title,program_slot,opens_at,closes_at,is_published,result_mode,results_release_at,results_released&order=program_slot.asc");
      const users=[];
      for(let page=1;page<=100;page++){
        const r=await fetch(`${h.SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=1000`,{headers:{apikey:h.SERVICE_KEY,Authorization:`Bearer ${h.SERVICE_KEY}`}});
        const data=await r.json().catch(()=>({}));
        if(!r.ok)throw new Error(data.msg||data.message||'تعذر جلب قائمة الطلاب.');
        const batch=Array.isArray(data.users)?data.users:[];
        users.push(...batch);
        if(batch.length<1000)break;
      }
      const byStudent=new Map(users.filter(u=>u.id).map(u=>[u.id,{
        student_id:u.id,
        name:u.user_metadata?.full_name||u.user_metadata?.name||u.email||'طالب',
        email:u.email||'',
        scores:{}
      }]));
      for(const e of exams||[]){
        const [rows,absences]=await Promise.all([
          h.db('exam_results?exam_id=eq.'+encodeURIComponent(e.id)+'&select=student_id,student_name,student_email,score,submitted_at'),
          h.db('trial_exam_absences?exam_id=eq.'+encodeURIComponent(e.id)+'&select=student_id,student_name,student_email,score,closed_at')
        ]);
        for(const r of [...(rows||[]),...(absences||[])]){
          if(!byStudent.has(r.student_id))byStudent.set(r.student_id,{student_id:r.student_id,name:r.student_name||'طالب',email:r.student_email||'',scores:{}});
          byStudent.get(r.student_id).scores[e.program_slot]=Number(r.score)||0;
        }
      }
      const now=Date.now();
      const allClosed=(exams||[]).length===7&&(exams||[]).every(e=>e.closes_at&&Date.now()>=Date.parse(e.closes_at));
      const allReleased=(exams||[]).length===7&&(exams||[]).every(e=>e.results_released||e.result_mode==='immediate'||(e.result_mode==='scheduled'&&e.results_release_at&&Date.parse(e.results_release_at)<=now));
      const students=[...byStudent.values()].map(s=>{
        const count=Object.keys(s.scores).length;
        const total=(exams||[]).length===7?Array.from({length:7},(_,i)=>s.scores[i+1]).filter(v=>v!==undefined).length:count;
        const average=allClosed&&allReleased&&total===7?Math.round(Array.from({length:7},(_,i)=>Number(s.scores[i+1]||0)).reduce((a,b)=>a+b,0)/7*100)/100:null;
        return {...s,completed_count:count,average,certificate_ready:average!==null};
      }).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ar'));
      return h.json(res,200,{exams:exams||[],students,all_closed:allClosed,all_released:allReleased});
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
