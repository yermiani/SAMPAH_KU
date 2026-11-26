import { getCurrentUserAndProfile } from "./auth.js";
import { supabase } from "./config.js";

const TABLE_NAME = "pengajuan_petugas";

function showAlert(el, message, type = "info") {
  if (!el) return;
  el.textContent = message;
  el.className =
    "p-3 rounded-2xl text-xs font-semibold leading-relaxed " +
    (type === "success"
      ? "bg-emerald-50 text-brandGreenDark border border-emerald-200"
      : type === "error"
        ? "bg-rose-50 text-rose-700 border border-rose-200"
        : "bg-amber-50 text-amber-900 border border-amber-200");
}

async function fetchLatestSubmission(userId) {
  if (!userId) return null;

  const { data, error } = await supabase
    .from(TABLE_NAME)
    .select("id, status")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) {
    console.warn("Cek status pengajuan:", error.message);
    return null;
  }

  return Array.isArray(data) && data.length > 0 ? data[0] : null;
}

function populateWilayahOptions() {
  const mainSelect = document.getElementById("wilayahSelect");
  const targetSelect = document.getElementById("petugasWilayah");
  if (!mainSelect || !targetSelect) return;

  const options = Array.from(mainSelect.options)
    .map((opt) => opt.textContent?.trim())
    .filter(Boolean);

  if (options.length > 0) {
    targetSelect.innerHTML = options
      .map((w) => `<option value="${w}">${w}</option>`)
      .join("");
  }
}

export function initPengajuanPetugas() {
  const modal = document.getElementById("daftarPetugasModal");
  const alertEl = document.getElementById("petugasAlert");
  const btnSubmit = document.getElementById("btnSubmitPetugas");
  const btnClose = document.getElementById("btnClosePetugasModal");
  const btnBatal = document.getElementById("btnBatalPetugas");

  if (!modal || !btnSubmit) return;

  let currentAccount = null;

  const closeModal = () => {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  };

  const openModal = async () => {
    if (alertEl) {
      alertEl.className = "hidden";
      alertEl.textContent = "";
    }
    btnSubmit.disabled = false;
    btnSubmit.textContent = "Ajukan Sekarang";

    populateWilayahOptions();

    currentAccount = await getCurrentUserAndProfile();
    const namaEl = document.getElementById("reqPetugasNama");
    const hpEl = document.getElementById("reqPetugasHp");
    const emailEl = document.getElementById("reqPetugasEmail");

    if (namaEl) {
      namaEl.textContent =
        currentAccount?.profil?.nama_lengkap || "Warga SampahKu";
    }
    if (hpEl) {
      hpEl.textContent = currentAccount?.profil?.no_hp || "-";
    }
    if (emailEl) {
      emailEl.textContent = currentAccount?.user?.email || "-";
    }

    modal.classList.remove("hidden");
    modal.classList.add("flex");
    if (window.lucide?.createIcons) {
      window.lucide.createIcons();
    }

    const existing = await fetchLatestSubmission(currentAccount?.user?.id);
    if (existing) {
      const statusText = existing.status || "Pending";
      showAlert(
        alertEl,
        `Pengajuan Anda sudah terkirim (Status: ${statusText}). Admin akan meninjau dan mengubah peran akun Anda menjadi Petugas Kebersihan.`,
        "info",
      );
      btnSubmit.disabled = true;
      btnSubmit.textContent = "Sudah Diajukan";
    }
  };

  document.querySelectorAll("[data-open-petugas-modal]").forEach((btn) => {
    btn.addEventListener("click", openModal);
  });

  btnClose?.addEventListener("click", closeModal);
  btnBatal?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  btnSubmit.addEventListener("click", async () => {
    const userId = currentAccount?.user?.id;
    if (!userId) {
      showAlert(
        alertEl,
        "Sesi akun tidak ditemukan. Silakan masuk ulang terlebih dahulu.",
        "error",
      );
      return;
    }

    const wilayah =
      document.getElementById("petugasWilayah")?.value.trim() ||
      "Wilayah Sekitar";

    btnSubmit.disabled = true;
    btnSubmit.textContent = "Mengajukan...";

    try {
      const { error } = await supabase.from(TABLE_NAME).insert({
        user_id: userId,
        nama_lengkap: currentAccount?.profil?.nama_lengkap || "Warga SampahKu",
        no_hp: currentAccount?.profil?.no_hp || "-",
        email: currentAccount?.user?.email || null,
        wilayah_tugas: wilayah,
        status: "Pending",
      });

      if (error) {
        throw new Error(error.message);
      }

      showAlert(
        alertEl,
        "Pengajuan berhasil dikirim! Menunggu persetujuan Admin untuk mengubah akun menjadi Petugas Kebersihan.",
        "success",
      );
      btnSubmit.textContent = "Sudah Diajukan";
    } catch (err) {
      showAlert(
        alertEl,
        err?.message || "Terjadi kesalahan saat mengirim pengajuan.",
        "error",
      );
      btnSubmit.disabled = false;
      btnSubmit.textContent = "Ajukan Sekarang";
    }
  });
}
