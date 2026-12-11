const h = require('./_lib/inquiries');
module.exports = async (req,res) => {
  try {
    const user=await h.studentFromRequest(req);
    if (!user?.id) return h.json(res,401,{error:'سجّل الدخول أولاً.'});
    if (req.method==='GET') {
      const studentFilter=encodeURIComponent(user.id);
      const [exams,done,absences,sessions,profiles]=await Promise.all([
        h.db('exams?is_published=eq.true&select=id,title,branch,subject,duration_minutes,questions,created_at,result_mode,results_release_at,results_released,program_code,program_slot,opens_at,closes_at&order=created_at.desc'),
        h.db('exam_results?student_id=eq.'+studentFilter+'&select=exam_id,score,total_questions,correct_count,submitted_at'),
        h.db('trial_exam_absences?student_id=eq.'+studentFilter+'&select=exam_id,score,total_questions,closed_at'),
        h.db('exam_sessions?student_id=eq.'+studentFilter+'&select=exam_id,started_at,saved_answers'),
        h.db('trial_exam_student_profiles?student_id=eq.'+studentFilter+'&select=full_name')
      ]);
      const safe=(exams||[]).filter(e=>e.program_code!=='trial2026_1'||(Number(e.program_slot)>=1&&Number(e.program_slot)<=6)).map(e=>({id:e.id,title:e.title,branch:e.branch,subject:e.subject,duration_minutes:e.duration_minutes,questions:(e.questions||[]).map(q=>({text:q.text,options:q.options})),result_mode:e.result_mode,results_release_at:e.results_release_at,results_released:e.results_released,program_code:e.program_code||null,program_slot:e.program_slot||null,opens_at:e.opens_at||null,closes_at:e.closes_at||null}));
      const absenceResults=(absences||[]).map(x=>({exam_id:x.exam_id,score:0,total_questions:x.total_questions,correct_count:0,submitted_at:x.closed_at,absence:true}));
      const allDone=[...(done||[]),...absenceResults];

      const byId=Object.fromEntries(allDone.map(x=>[x.exam_id,x]));
      const sessionById=Object.fromEntries((sessions||[]).map(x=>[x.exam_id,x]));
      const visibleResults={},attempts={};
      for (const e of exams||[]) {
        const r=byId[e.id]; if (!r) continue;
        const startedAt=sessionById[e.id]?.started_at||null;
        const durationSeconds=startedAt?Math.max(0,Math.floor((new Date(r.submitted_at).getTime()-new Date(startedAt).getTime())/1000)):null;
        attempts[e.id]={started_at:startedAt,submitted_at:r.submitted_at,duration_seconds:durationSeconds,absence:!!r.absence};
        const released=e.results_released || e.result_mode==='immediate' || (e.result_mode==='scheduled' && e.results_release_at && new Date(e.results_release_at)<=new Date());
        if (released) visibleResults[e.id]=r;
      }
      const programExams=(exams||[]).filter(e=>e.program_code==='trial2026_1'&&Number(e.program_slot)>=1&&Number(e.program_slot)<=6);
      const validProgram=programExams.length===6&&new Set(programExams.map(e=>Number(e.program_slot))).size===6&&programExams.every(e=>Array.isArray(e.questions)&&e.questions.length===40);
      const programClosed=validProgram&&programExams.every(e=>e.closes_at&&Date.now()>=Date.parse(e.closes_at));
      const programReleased=validProgram&&programExams.every(e=>e.results_released||e.result_mode==='immediate'||(e.result_mode==='scheduled'&&e.results_release_at&&Date.parse(e.results_release_at)<=Date.now()));
      const programComplete=programClosed&&programReleased&&programExams.every(e=>byId[e.id]);
      return h.json(res,200,{exams:safe,profile:profiles?.[0]?{full_name:profiles[0].full_name}:null,submitted:allDone.map(x=>x.exam_id),sessions:sessions||[],results:visibleResults,attempts,certificate_ready:programComplete});
    }
    if (req.method==='POST') {
      const body=h.bodyOf(req);
      const examId=String(body.exam_id||'');
      const exams=await h.db('exams?id=eq.'+encodeURIComponent(examId)+'&is_published=eq.true&select=*');
      const exam=exams?.[0];
      if (!exam) return h.json(res,404,{error:'الاختبار غير متاح حالياً.'});
      if(exam.program_code==='trial2026_1'){
        const qs=Array.isArray(exam.questions)?exam.questions:[];
        if(qs.length!==40||qs.some(q=>!String(q?.text||'').trim()||!Array.isArray(q.options)||q.options.length!==4||q.options.some(x=>!String(x||'').trim())||!Number.isInteger(q.correct)||q.correct<0||q.correct>3))return h.json(res,409,{error:'هذا الامتحان غير مكتمل الإعداد. يرجى مراجعة إدارة المنصة.'});
        const profile=await h.db('trial_exam_student_profiles?student_id=eq.'+encodeURIComponent(user.id)+'&select=full_name');
        if(!profile?.[0]?.full_name)return h.json(res,403,{error:'أكمل تسجيل اسمك الرباعي أولاً من قائمة الامتحانات.'});
      }
      if(exam.program_code==='trial2026_1'){
        const now=Date.now(),opens=Date.parse(exam.opens_at||''),closes=Date.parse(exam.closes_at||'');
        if(!Number.isFinite(opens)||!Number.isFinite(closes)||now<opens) return h.json(res,403,{error:'لم يحن موعد فتح هذا الامتحان بعد.'});
        if(body.action==='start'&&now>=closes){
          const resumable=await h.db('exam_sessions?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id)+'&select=started_at');
          if(!resumable?.length)return h.json(res,403,{error:'انتهى موعد الامتحان وتم إغلاقه.'});
        }
      }
      if (body.action==='start') {
        const prior=await h.db('exam_sessions?exam_id=eq.'+encodeURIComponent(examId)+'&student_id=eq.'+encodeURIComponent(user.id)+'&select=started_at,saved_answers');
        if (prior?.length) return h.json(res,200,{started_at:prior[0].started_at,saved_answers:prior[0].saved_answers||{}});
        const started=await h.db('exam_sessions?select=started_at,saved_answers',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({exam_id:examId,student_id:user.id,saved_answers:{}})});
        return h.json(res,201,{started_at:started?.[0]?.started_at,saved_answers:started?.[0]?.saved_answers||{}});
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
      const submitReceivedAt=Date.now();
      const networkGraceMs=15000;
      const hardDeadline=exam.program_code==='trial2026_1'&&exam.closes_at?Math.min(deadline,new Date(exam.closes_at).getTime()):deadline;
      const deadlinePassed=submitReceivedAt>hardDeadline;
      const timeExpired=submitReceivedAt>hardDeadline+networkGraceMs;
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
