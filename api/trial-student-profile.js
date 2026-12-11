const h=require('./_lib/inquiries');

function cleanName(value){
  return String(value||'').trim().replace(/\s+/g,' ');
}
function validFourPartName(value){
  const parts=value.trim().split(/\s+/u).filter(Boolean);
  // Accept Arabic and other valid personal-name spellings; only enforce four non-empty parts.
  return parts.length===4 && parts.every(part=>/[\p{L}\p{N}]/u.test(part));
}

module.exports=async(req,res)=>{
  try{
    const user=await h.studentFromRequest(req);
    if(!user?.id)return h.json(res,401,{error:'سجّل الدخول أولاً.'});
    if(req.method==='GET'){
      const rows=await h.db('trial_exam_student_profiles?student_id=eq.'+encodeURIComponent(user.id)+'&select=full_name');
      return h.json(res,200,{profile:rows?.[0]?{full_name:rows[0].full_name}:null});
    }
    if(req.method!=='POST')return h.json(res,405,{error:'Method not allowed'});
    const name=cleanName(h.bodyOf(req).full_name);
    if(!validFourPartName(name))return h.json(res,400,{error:'يرجى كتابة الاسم الرباعي كاملًا، مكوّنًا من أربعة أسماء.'});
    const existing=await h.db('trial_exam_student_profiles?student_id=eq.'+encodeURIComponent(user.id)+'&select=full_name');
    if(existing?.[0])return h.json(res,200,{profile:{full_name:existing[0].full_name},already_saved:true});
    await h.db('trial_exam_student_profiles?on_conflict=student_id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({student_id:user.id,full_name:name})});
    const saved=await h.db('trial_exam_student_profiles?student_id=eq.'+encodeURIComponent(user.id)+'&select=full_name');
    if(!saved?.[0])throw new Error('تعذر حفظ الاسم. حاول مرة أخرى.');
    return h.json(res,200,{profile:{full_name:saved[0].full_name}});
  }catch(e){return h.json(res,500,{error:e.message||'تعذر حفظ الاسم الرباعي.'});}
};
