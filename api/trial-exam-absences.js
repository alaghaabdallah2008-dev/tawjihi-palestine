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
    // Wait one minute after closing so in-flight automatic submissions can finish before absences are recorded.
    const cutoff=new Date(Date.now()-60*1000).toISOString();
    const exams=await h.db("exams?program_code=eq.trial2026_1&is_published=eq.true&closes_at=lte."+encodeURIComponent(cutoff)+"&program_slot=lte.6&select=id,title,questions,closes_at,program_slot");
    if(!exams?.length)return h.json(res,200,{ok:true,processed:0,absences:0});
    const users=await listAuthUsers();
    const activeUsers=users.filter(u=>u.id&&!u.banned_until);
    let inserted=0;
    for(const exam of exams){
      const existing=await h.db('exam_results?exam_id=eq.'+encodeURIComponent(exam.id)+'&select=student_id');
      const submitted=new Set((existing||[]).map(r=>r.student_id));
      const absentRows=await h.db('trial_exam_absences?exam_id=eq.'+encodeURIComponent(exam.id)+'&select=student_id');
      const recorded=new Set((absentRows||[]).map(r=>r.student_id));
      const rows=activeUsers.filter(u=>!submitted.has(u.id)&&!recorded.has(u.id)).map(u=>({
        exam_id:exam.id,student_id:u.id,
        student_name:u.user_metadata?.full_name||u.user_metadata?.name||u.email||'طالب',
        student_email:u.email||'',score:0,total_questions:(exam.questions||[]).length,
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
    return h.json(res,200,{ok:true,processed:exams.length,absences:inserted});
  }catch(e){return h.json(res,500,{error:e.message||'تعذر إكمال تسجيل حالات الغياب.'});}
};
