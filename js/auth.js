import { supabase, ROLES } from "./config.js";

export function normalisasiPeran(peranRaw) {
  const p = String(peranRaw || ROLES.WARGA)
    .trim()
    .toLowerCase();
  if (p === "super_admin") return ROLES.SUPER_ADMIN;
  if (p === "admin") return ROLES.ADMIN;
  if (p === "petugas") return ROLES.PETUGAS;
  return ROLES.WARGA;
}

export function isAdminRole(peranRaw) {
  const peran = normalisasiPeran(peranRaw);
  return peran === ROLES.ADMIN || peran === ROLES.SUPER_ADMIN;
}

export function getRedirectPathByRole(peranRaw, fromSubfolder = false) {
  const peran = normalisasiPeran(peranRaw);
  const prefix = fromSubfolder ? "../" : "";

  if (isAdminRole(peran)) {
    return `${prefix}dashboard_admin/dashboard.html`;
  }
  if (peran === ROLES.PETUGAS) {
    return `${prefix}dashboard_admin/petugas.html`;
  }
  return `${prefix}dashboard_warga/dashboard.html`;
}

export async function getCurrentUserAndProfile() {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError || !sessionData?.session?.user) {
    return { user: null, profil: null, peran: null };
  }

  const user = sessionData.session.user;
  const { data: profil } = await supabase
    .from("profil")
    .select("id, nama_lengkap, peran, wilayah_tugas, no_hp")
    .eq("id", user.id)
    .maybeSingle();

  const peran = normalisasiPeran(profil?.peran || user.user_metadata?.peran);

  return {
    user,
    profil: profil || {
      id: user.id,
      nama_lengkap:
        user.user_metadata?.nama_lengkap ||
        user.email?.split("@")[0] ||
        "Pengguna",
      peran,
      wilayah_tugas: user.user_metadata?.wilayah_tugas || null,
      no_hp: user.user_metadata?.no_hp || null,
    },
    peran,
  };
}

export async function requireAuth({
  allowedRoles = [],
  fromSubfolder = false,
  loginPath = null,
} = {}) {
  const authInfo = await getCurrentUserAndProfile();
  const defaultLogin = fromSubfolder ? "../login.html" : "login.html";
  const targetLogin = loginPath || defaultLogin;

  if (!authInfo.user) {
    window.location.href = targetLogin;
    return null;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(authInfo.peran)) {
    window.location.href = getRedirectPathByRole(authInfo.peran, fromSubfolder);
    return null;
  }

  return authInfo;
}

export async function loginWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(email || "").trim(),
    password,
  });

  if (error) {
    return { ok: false, message: error.message, peran: null };
  }

  const uid = data?.user?.id;
  const { data: profil } = await supabase
    .from("profil")
    .select("peran, nama_lengkap, wilayah_tugas, no_hp")
    .eq("id", uid)
    .maybeSingle();

  const peran = normalisasiPeran(
    profil?.peran || data?.user?.user_metadata?.peran,
  );

  return {
    ok: true,
    user: data.user,
    profil,
    peran,
  };
}

export async function loginAdminWithEmail(email, password) {
  const res = await loginWithEmail(email, password);
  if (!res.ok) {
    return res;
  }

  if (!isAdminRole(res.peran)) {
    await supabase.auth.signOut();
    return {
      ok: false,
      message:
        "Akun ini tidak memiliki hak akses Admin. Gunakan halaman login sesuai peran Anda.",
      peran: res.peran,
    };
  }

  return res;
}

export async function registerWarga({ nama_lengkap, no_hp, email, password }) {
  const cleanNama = String(nama_lengkap || "").trim();
  const cleanHp = String(no_hp || "").trim();
  const cleanEmail = String(email || "").trim();

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: {
        nama_lengkap: cleanNama,
        no_hp: cleanHp,
        peran: ROLES.WARGA,
      },
    },
  });

  if (error) {
    return { ok: false, message: error.message, hasSession: false };
  }

  if (data?.user?.id && data?.session) {
    await supabase.from("profil").upsert(
      {
        id: data.user.id,
        nama_lengkap: cleanNama,
        no_hp: cleanHp || null,
        peran: ROLES.WARGA,
      },
      { onConflict: "id" },
    );
  }

  return {
    ok: true,
    hasSession: Boolean(data?.session),
    user: data?.user || null,
  };
}

export async function logoutUser(fromSubfolder = false, redirectTo = null) {
  await supabase.auth.signOut();
  if (redirectTo) {
    window.location.href = redirectTo;
    return;
  }
  window.location.href = fromSubfolder ? "../login.html" : "login.html";
}

export async function logoutAdmin(fromSubfolder = true) {
  const target = fromSubfolder ? "./login.html" : "dashboard_admin/login.html";
  await logoutUser(fromSubfolder, target);
}
