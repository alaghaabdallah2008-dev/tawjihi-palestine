const h = require('./_lib/inquiries');

const MENU_KEYS = new Set(['entry','study-files','assistant','about','exams','inquiries']);

module.exports = async (req,res) => {
  if (req.method === 'GET') {
    try {
      const rows = await h.db('home_menu_visibility?select=menu_key,is_visible');
      const visibility = Object.fromEntries((rows || []).map(row => [row.menu_key, row.is_visible === true]));
      return h.json(res,200,{visibility});
    } catch (error) {
      return h.json(res,500,{error:'تعذر تحميل إعدادات ظهور القوائم.'});
    }
  }

  if (req.method !== 'POST') return h.json(res,405,{error:'Method not allowed'});

  try {
    const body = h.bodyOf(req);
    const identity = await h.adminIdentity(body.password);
    if (!identity || identity.isPrimary !== true) {
      return h.json(res,401,{error:'هذا الإعداد متاح لمالك المنصة فقط.'});
    }

    const menuKey = String(body.menuKey || '');
    if (!MENU_KEYS.has(menuKey)) return h.json(res,400,{error:'القائمة المحددة غير صالحة.'});
    if (typeof body.isVisible !== 'boolean') return h.json(res,400,{error:'حالة الظهور غير صالحة.'});

    await h.db('home_menu_visibility?on_conflict=menu_key',{
      method:'POST',
      headers:{Prefer:'resolution=merge-duplicates,return=representation'},
      body:JSON.stringify({menu_key:menuKey,is_visible:body.isVisible,updated_at:new Date().toISOString()})
    });
    return h.json(res,200,{ok:true,menuKey,isVisible:body.isVisible});
  } catch (error) {
    return h.json(res,500,{error:'تعذر حفظ إعداد ظهور القائمة.'});
  }
};
