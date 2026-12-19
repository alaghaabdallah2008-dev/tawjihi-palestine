const h = require('./_lib/inquiries');

module.exports = async (req,res) => {
  if (req.method !== 'POST') return h.json(res,405,{error:'Method not allowed'});
  try {
    const body=h.bodyOf(req);
    if (!h.ownerAllowed(body.ownerPassword)) return h.json(res,401,{error:'كلمة مرور المالك غير صحيحة.'});
    const action=String(body.action||'list');

    if (action==='list') {
      const rows=await h.db('admin_passwords?select=id,label,created_at,updated_at,is_active,permissions&order=created_at.asc');
      return h.json(res,200,{admins:rows||[]});
    }

    if (action==='add' || action==='update') {
      const password=String(body.newPassword||'').trim();
      const label=String(body.label||'').trim().slice(0,60);
      if (!password || password.length>128) return h.json(res,400,{error:'أدخل كلمة مرور لا تتجاوز 128 حرفًا.'});
      const id=action==='update'?String(body.id||''):'';
      if (action==='update' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return h.json(res,400,{error:'المشرف المحدد غير صالح.'});
      const rows=await h.db('admin_passwords?select=id,password_hash');
      if ((rows||[]).some(row=>row.id!==id && h.passwordMatches(password,row.password_hash))) return h.json(res,409,{error:'هذه كلمة المرور مستخدمة لمشرف آخر. اختر كلمة مختلفة.'});
      const hash=h.passwordHash(password);
      if (action==='add') {
        const created=await h.db('admin_passwords?select=id,label,created_at,updated_at,is_active,permissions',{
          method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({password_hash:hash,label:label||'مشرف جديد',is_active:true,permissions:(Array.isArray(body.permissions)?[...new Set(body.permissions.filter(value=>typeof value==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(value)))]:['inquiries','students','files','exams','passwords'])})
        });
        return h.json(res,200,{admin:created?.[0]||null});
      }
      const updated=await h.db('admin_passwords?id=eq.'+encodeURIComponent(id)+'&select=id,created_at,updated_at,is_active,permissions',{
        method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({password_hash:hash,updated_at:new Date().toISOString(),is_active:true})
      });
      if (!updated?.length) return h.json(res,404,{error:'لم يتم العثور على المشرف.'});
      return h.json(res,200,{admin:updated[0]});
    }

    if (action==='rename') {
      const id=String(body.id||'');
      const label=String(body.label||'').trim().slice(0,60);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return h.json(res,400,{error:'المشرف المحدد غير صالح.'});
      if (!label) return h.json(res,400,{error:'أدخل اسمًا للمشرف.'});
      const updated=await h.db('admin_passwords?id=eq.'+encodeURIComponent(id)+'&select=id,label,created_at,updated_at,is_active,permissions',{
        method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({label,updated_at:new Date().toISOString()})
      });
      if (!updated?.length) return h.json(res,404,{error:'لم يتم العثور على المشرف.'});
      return h.json(res,200,{admin:updated[0]});
    }

    if (action==='toggle') {
      const id=String(body.id||'');
      const isActive=body.isActive===true;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return h.json(res,400,{error:'المشرف المحدد غير صالح.'});
      const updated=await h.db('admin_passwords?id=eq.'+encodeURIComponent(id)+'&select=id,label,created_at,updated_at,is_active,permissions',{
        method:'PATCH',headers:{Prefer:'return=representation'},
        body:JSON.stringify({is_active:isActive,updated_at:new Date().toISOString()})
      });
      if (!updated?.length) return h.json(res,404,{error:'لم يتم العثور على المشرف.'});
      return h.json(res,200,{admin:updated[0]});
    }


    if (action==='permissions') {
      const id=String(body.id||'');
      const permissions=Array.isArray(body.permissions)?[...new Set(body.permissions.filter(value=>typeof value==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(value)))]:null;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return h.json(res,400,{error:'المشرف المحدد غير صالح.'});
      if (!permissions) return h.json(res,400,{error:'قائمة الأيقونات غير صالحة.'});
      const updated=await h.db('admin_passwords?id=eq.'+encodeURIComponent(id)+'&select=id,label,created_at,updated_at,is_active,permissions',{
        method:'PATCH',headers:{Prefer:'return=representation'},
        body:JSON.stringify({permissions,updated_at:new Date().toISOString()})
      });
      if (!updated?.length) return h.json(res,404,{error:'لم يتم العثور على المشرف.'});
      return h.json(res,200,{admin:updated[0]});
    }

    if (action==='delete') {
      const id=String(body.id||'');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return h.json(res,400,{error:'المشرف المحدد غير صالح.'});
      await h.db('admin_passwords?id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Prefer:'return=minimal'}});
      return h.json(res,200,{ok:true});
    }

    return h.json(res,400,{error:'إجراء غير معروف.'});
  } catch(e) {
    return h.json(res,500,{error:e.message||'حدث خطأ في الخادم.'});
  }
};
