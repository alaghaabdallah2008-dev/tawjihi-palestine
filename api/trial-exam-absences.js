const h = require('./_lib/inquiries');

async function listAuthUsers(){
  const users=[];
  for(let page=1;page<=100;page++){
    const r=await fetch(`${h.SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=1000`,{
      headers:{apikey:h.SERVICE_KEY,Authorization:`Bearer ${h.SERVICE_KEY}`}
    });
    const data=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(data.msg||data.message||'تعذر جلب قائمة الطلاب من Supabase Auth.');
    const batch=Array.isArray(data.users)?data.users:[];
    users.push(...batch);
    if(batch.length<1000)break;
  }
  return users;
}

module.exports=async(req,res)=>{
  if(req.method!=='GET'&&req.method!=='POST')return h.json(res,405,{error:'Method not allowed'});
  try{
    const secret=String(process.env.CRON_SECRET||'');
    const auth=String(req.headers.authorization||'');
    if(!secret||auth!==`Bearer ${secret}`)return h.json(res,401,{error:'Unauthorized'});
    const now=Date.now();
    const cutoff=new Date(now-60*1000).toISOString();
    const exams=await h.db("exams?program_code=eq.trial2026_1&is_published=eq.true&program_slot=lte.6&select=id,title,questions,duration_minutes,closes_at,program_slot");
    if(!exams?.length)return h.json(res,200,{ok:true,processed:0,finalized:0,absences:0});
    const users=await listAuthUsers();
    const usersById=new Map(users.filter(u=>u.id).map(u=>[u.id,u]));
    let finalized=0,inserted=0;
    for(const exam of exams){
      const questions=Array.isArray(exam.questions)?exam.questions:[];
      if(questions.length!==40||questions.some(q=>!String(q?.text||'').trim()||!Array.isArray(q.options)||q.options.length!==4||q.options.some(x=>!String(x||'').trim())||!Number.isInteger(q.correct)||q.correct<0||q.correct>3))continue;
      const sessions=await h.db('exam_sessions?exam_id=eq.'+encodeURIComponent(exam.id)+'&select=student_id,started_at,saved_answers');
      const existing=await h.db('exam_results?exam_id=eq.'+encodeURIComponent(exam.id)+'&select=student_id');
      const submitted=new Set((existing||[]).map(r=>r.student_id));
      const sessionByStudent=new Map((sessions||[]).map(s=>[s.student_id,s]));
      const durationMs=Math.max(1,Number(exam.duration_minutes)||30)*60000;
      const closeMs=Date.parse(exam.closes_at||'');
      const dueSessions=(sessions||[]).filter(s=>{
        if(submitted.has(s.student_id))return false;
        const personalDeadline=new Date(s.started_at).getTime()+durationMs;
        const deadline=Number.isFinite(closeMs)?Math.min(personalDeadline,closeMs):personalDeadline;
        return now>=deadline+15000;
      });
      for(const s of dueSessions){
        const personalDeadline=new Date(s.started_at).getTime()+durationMs;
        const effectiveDeadline=Number.isFinite(closeMs)?Math.min(personalDeadline,closeMs):personalDeadline;
        const saved=s.saved_answers&&typeof s.saved_answers==='object'&&!Array.isArray(s.saved_answers)?s.saved_answers:{};
        const answers={};
        for(const [key,value] of Object.entries(saved)){
          const i=Number(key),v=Number(value);
          if(Number.isInteger(i)&&i>=0&&i<questions.length&&Number.isInteger(v)&&v>=0&&v<4)answers[i]=v;
        }
        let correct=0;
        questions.forEach((q,i)=>{if(Number(answers[i])===Number(q.correct))correct++;});
        const user=usersById.get(s.student_id);
        const row={exam_id:exam.id,student_id:s.student_id,student_name:user?.user_metadata?.full_name||user?.user_metadata?.name||user?.email||'طالب',student_email:user?.email||'',answers,score:questions.length?Math.round(correct/questions.length*10000)/100:0,total_questions:questions.length,correct_count:correct,submitted_at:new Date(effectiveDeadline).toISOString()};
        const created=await h.db('exam_results?on_conflict=exam_id,student_id&select=student_id',{
          method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},
          body:JSON.stringify(row)
        });
        if(created?.length){submitted.add(s.student_id);finalized+=created.length;}
      }
      if(!exam.closes_at||Date.parse(exam.closes_at)>Date.parse(cutoff))continue;
      const absentRows=await h.db('trial_exam_absences?exam_id=eq.'+encodeURIComponent(exam.id)+'&select=student_id');
      const recorded=new Set((absentRows||[]).map(r=>r.student_id));
      const rows=users.filter(u=>u.id&&!u.banned_until&&u.created_at&&Date.parse(u.created_at)<=closeMs&&!submitted.has(u.id)&&!sessionByStudent.has(u.id)&&!recorded.has(u.id)).map(u=>({
        exam_id:exam.id,student_id:u.id,
        student_name:u.user_metadata?.full_name||u.user_metadata?.name||u.email||'طالب',
        student_email:u.email||'',score:0,total_questions:questions.length,
        closed_at:exam.closes_at
      }));
      for(let i=0;i<rows.length;i+=250){
        const batch=rows.slice(i,i+250);
        if(!batch.length)continue;
        const created=await h.db('trial_exam_absences?on_conflict=exam_id,student_id&select=student_id',{
          method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},
          body:JSON.stringify(batch)
        });
        inserted+=created?.length||0;
      }
    }
    return h.json(res,200,{ok:true,processed:exams.length,finalized,absences:inserted});
  }catch(e){return h.json(res,500,{error:e.message||'تعذر إكمال تسجيل حالات الغياب.'});}
};
