import { supabase, ROLES } from "./config.js";

function showAlert(message, type = "error") {
  const el = document.getElementById("admin-login-alert");
  if (!el) return;
  el.textContent = message;
  el.className =
    "p-3.5 rounded-2xl text-xs font-bold " +
    (type === "success"
      ? "bg-emerald-50 text-brandGreenDark border border-emerald-200"
      : "bg-rose-50 text-rose-700 border border-rose-200");
}

function clearAlert() {
  const el = document.getElementById("admin-login-alert");
  if (!el) return;
  el.className = "hidden";
  el.textContent = "";
}

async function cekPeranDanArahkan(userId) {
  const { data: profil, error } = await supabase
    .from("profil")
    .select("peran, nama_lengkap")
    .eq("id", userId)
    .maybeSingle();

  if (error || !profil) {
    await supabase.auth.signOut();
    showAlert("Profil akun tidak ditemukan di database.");
    return false;
  }

  if (profil.peran !== ROLES.ADMIN && profil.peran !== "admin") {
    await supabase.auth.signOut();
    showAlert(
      "Akun ini bukan administrator. Silakan gunakan halaman login warga atau petugas.",
    );
    return false;
  }

  window.location.replace("./index.html");
  return true;
}

export async function initAdminLogin() {
  const { data } = await supabase.auth.getSession();
  if (data?.session?.user) {
    await cekPeranDanArahkan(data.session.user.id);
  }

  const form = document.getElementById("formAdminLogin");
  const btn = document.getElementById("btnSubmitAdminLogin");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert();

    const email = document.getElementById("adminEmail")?.value.trim() || "";
    const password = document.getElementById("adminPassword")?.value || "";

    if (!email || !password) {
      showAlert("Email dan kata sandi wajib diisi.");
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.querySelector("span").textContent = "Memverifikasi...";
    }

    try {
      const { data: authData, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        showAlert("Login gagal: " + error.message);
        return;
      }

      if (authData?.user?.id) {
        await cekPeranDanArahkan(authData.user.id);
      }
    } catch (err) {
      showAlert("Terjadi kesalahan saat login: " + err.message);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.querySelector("span").textContent = "Masuk ke Dashboard Admin";
      }
    }
  });
}
