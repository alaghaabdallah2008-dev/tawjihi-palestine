const h = require('./_lib/inquiries');
module.exports = async (req,res) => {
  try {
    const user=await h.studentFromRequest(req);
    if (!user?.id) return h.json(res,401,{error:'سجّل الدخول أولاً.'});
    if (req.method==='GET') {
      const studentFilter=encodeURIComponent(user.id);
      const [exams,done,sessions]=await Promise.all([
        h.db('exams?is_published=eq.true&select=id,title,branch,subject,duration_minutes,questions,created_at,result_mode,results_release_at,results_released,program_code&order=created_at.desc'),
        h.db('exam_results?student_id=eq.'+studentFilter+'&select=exam_id,score,total_questions,correct_count,submitted_at'),
        h.db('exam_sessions?student_id=eq.'+studentFilter+'&select=exam_id,started_at,saved_answers')
      ]);
      const safe=(exams||[]).filter(e=>!e.program_code).map(e=>({id:e.id,title:e.title,branch:e.branch,subject:e.subject,duration_minutes:e.duration_minutes,questions:(e.questions||[]).map(q=>({text:q.text,options:q.options})),result_mode:e.result_mode,results_release_at:e.results_release_at,results_released:e.results_released}));
      const byId=Object.fromEntries((done||[]).map(x=>[x.exam_id,x]));
      const sessionById=Object.fromEntries((sessions||[]).map(x=>[x.exam_id,x]));
      const visibleResults={},attempts={};
      for (const e of safe) {
        const r=byId[e.id]; if (!r) continue;
        const startedAt=sessionById[e.id]?.started_at||null;
        const durationSeconds=startedAt?Math.max(0,Math.floor((new Date(r.submitted_at).getTime()-new Date(startedAt).getTime())/1000)):null;
        attempts[e.id]={started_at:startedAt,submitted_at:r.submitted_at,duration_seconds:durationSeconds};
        const released=e.results_released || e.result_mode==='immediate' || (e.result_mode==='scheduled' && e.results_release_at && new Date(e.results_release_at)<=new Date());
        if (released) visibleResults[e.id]=r;
      }
      return h.json(res,200,{exams:safe,submitted:(done||[]).filter(r=>safe.some(e=>e.id===r.exam_id)).map(x=>x.exam_id),sessions:(sessions||[]).filter(s=>safe.some(e=>e.id===s.exam_id)),results:visibleResults,attempts});
    }
    if (req.method==='POST') {
      const body=h.bodyOf(req);
      const examId=String(body.exam_id||'');
      const exams=await h.db('exams?id=eq.'+encodeURIComponent(examId)+'&is_published=eq.true&select=*');
      const exam=exams?.[0];
      if (!exam || exam.program_code) return h.json(res,404,{error:'الاختبار غير متاح حالياً.'});
      if (body.action==='start') {
        const prior=await h.db('exam_sessions?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id)+'&select=started_at,saved_answers');
        if (prior?.length) {
          const startedAt=new Date(prior[0].started_at).getTime();
          const durationMs=Math.max(1,Number(exam.duration_minutes)||30)*60000;
          return h.json(res,200,{started_at:prior[0].started_at,deadline_at:new Date(startedAt+durationMs).toISOString(),server_now:new Date().toISOString(),saved_answers:prior[0].saved_answers||{}});
        }
        const started=await h.db('exam_sessions?select=started_at,saved_answers',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({exam_id:examId,student_id:user.id,saved_answers:{}})});
        const startedAt=new Date(started?.[0]?.started_at||Date.now()).getTime();
        const durationMs=Math.max(1,Number(exam.duration_minutes)||30)*60000;
        return h.json(res,201,{started_at:started?.[0]?.started_at,deadline_at:new Date(startedAt+durationMs).toISOString(),server_now:new Date().toISOString(),saved_answers:started?.[0]?.saved_answers||{}});
      }
      const sessions=await h.db('exam_sessions?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id)+'&select=started_at,saved_answers');
      if (!sessions?.length) return h.json(res,400,{error:'ابدأ الاختبار أولاً.'});
      const questions=Array.isArray(exam.questions)?exam.questions:[];
      const released=exam.results_released || exam.result_mode==='immediate' || (exam.result_mode==='scheduled' && exam.results_release_at && new Date(exam.results_release_at)<=new Date());
      const existing=await h.db('exam_results?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id)+'&select=id,score,total_questions,correct_count,submitted_at');
      if(existing?.length){
        const prior=existing[0],startedAt=sessions[0].started_at;
        const durationSeconds=Math.max(0,Math.floor((new Date(prior.submitted_at).getTime()-new Date(startedAt).getTime())/1000));
        return h.json(res,200,{submitted:true,result:released?prior:null,attempt:{started_at:startedAt,submitted_at:prior.submitted_at,duration_seconds:durationSeconds}});
      }
      const deadline=new Date(sessions[0].started_at).getTime()+Number(exam.duration_minutes)*60000;
      const deadlinePassed=Date.now()>deadline;
      const validAnswers=(value)=>{
        const out={}; if(!value||typeof value!=='object'||Array.isArray(value))return out;
        for(const [key,val] of Object.entries(value)){const i=Number(key),v=Number(val);if(Number.isInteger(i)&&i>=0&&i<questions.length&&Number.isInteger(v)&&v>=0&&v<4)out[i]=v;}
        return out;
      };
      if(body.action==='save'){
        if(deadlinePassed)return h.json(res,409,{error:'انتهى وقت الإجابة. سيتم اعتماد آخر إجابات محفوظة.'});
        const incoming=validAnswers(body.answers);
        const merged={...(sessions[0].saved_answers||{}),...incoming};
        await h.db('exam_sessions?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({saved_answers:merged})});
        return h.json(res,200,{saved:true,saved_count:Object.keys(merged).length});
      }
      const incoming=validAnswers(body.answers);
      const answers=deadlinePassed?(sessions[0].saved_answers||{}):{...(sessions[0].saved_answers||{}),...incoming};
      if(!deadlinePassed)await h.db('exam_sessions?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({saved_answers:answers})});
      let correct=0;
      questions.forEach((q,i)=>{if(Number(answers[i])===Number(q.correct)) correct++;});
      const score=questions.length?Math.round(correct/questions.length*10000)/100:0;
      const name=user.user_metadata?.full_name||user.user_metadata?.name||'طالب';
      const rows=await h.db('exam_results?on_conflict=exam_id,student_id&select=id,score,total_questions,correct_count,submitted_at',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({exam_id:examId,student_id:user.id,student_name:name,student_email:user.email||'',answers,score,total_questions:questions.length,correct_count:correct})});
      if(!rows?.length){
        const priorRows=await h.db('exam_results?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id)+'&select=id,score,total_questions,correct_count,submitted_at');
        const prior=priorRows?.[0];
        if(!prior)return h.json(res,409,{error:'سبق وقدّمت هذا الاختبار أو تم اعتماد محاولتك تلقائياً.'});
        const startedAt=sessions[0].started_at;
        const durationSeconds=Math.max(0,Math.floor((new Date(prior.submitted_at).getTime()-new Date(startedAt).getTime())/1000));
        return h.json(res,200,{submitted:true,result:released?prior:null,attempt:{started_at:startedAt,submitted_at:prior.submitted_at,duration_seconds:durationSeconds}});
      }
      const submittedAt=rows[0].submitted_at||new Date().toISOString();
      const startedAt=sessions[0].started_at;
      const durationSeconds=Math.max(0,Math.floor((new Date(submittedAt).getTime()-new Date(startedAt).getTime())/1000));
      return h.json(res,201,{submitted:true,result:released?(rows?.[0]||null):null,attempt:{started_at:startedAt,submitted_at:submittedAt,duration_seconds:durationSeconds}});
    }
    return h.json(res,405,{error:'Method not allowed'});
  } catch(e) { return h.json(res,500,{error:e.message||'حدث خطأ في الخادم.'}); }
};