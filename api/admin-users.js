const h = require('./_lib/inquiries');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

const body = h.bodyOf(req);
const adminIdentity = await h.adminIdentity(body.password);
if (!adminIdentity) {
  return h.json(res,401,{error:'كلمة المرور غير صحيحة'});
}

  const supabaseUrl = 'https://pxxdvjpfhhayecpouojz.supabase.co';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!serviceKey) {
    return h.json(res,500,{error:'إعدادات الخادم ناقصة'});
  }

  try {
    const response = await fetch(
      `${supabaseUrl}/auth/v1/admin/users?page=1&per_page=1000`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`
        }
      }
    );

    if (!response.ok) {
      return h.json(res,500,{error:'تعذر جلب بيانات الطلاب'});
    }

    const data = await response.json();

    // Prefer the latest website visit recorded in student_activity.
    const activityResponse = await fetch(
      `${supabaseUrl}/rest/v1/student_activity?select=user_id,last_seen`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`
        }
      }
    );
    const activityRows = activityResponse.ok ? await activityResponse.json() : [];
    const lastSeenByUser = new Map(
      (Array.isArray(activityRows) ? activityRows : []).map(row => [row.user_id, row.last_seen])
    );

 const users = (data.users || []).map(user => ({
  id: user.id,
  name: user.user_metadata?.full_name || user.user_metadata?.name || 'طالب',
  avatar: user.user_metadata?.avatar_url || user.user_metadata?.picture || '',
  email: user.email,
  created_at: user.created_at,
  last_sign_in_at: lastSeenByUser.get(user.id) || user.last_sign_in_at,
  is_online: !!lastSeenByUser.get(user.id) &&
    (Date.now() - new Date(lastSeenByUser.get(user.id)).getTime()) <= 120000
}));
    // Show the most recently active students first; students without a visit go last.
    users.sort((a, b) => {
      const timeA = a.last_sign_in_at ? new Date(a.last_sign_in_at).getTime() : 0;
      const timeB = b.last_sign_in_at ? new Date(b.last_sign_in_at).getTime() : 0;
      return timeB - timeA;
    });
    return h.json(res,200,{count:users.length,users,adminName:adminIdentity.label,permissions:adminIdentity.permissions||[],isPrimary:adminIdentity.isPrimary===true});

  } catch (error) {
    return h.json(res,500,{error:'حدث خطأ في الخادم'});
  }
};
