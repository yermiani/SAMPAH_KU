import { supabase, ROLES } from "./config.js";
import { requireAuth, logoutUser } from "./auth.js";

let activePetugas = null;
let activeProfil = null;
let daftarLaporan = [];
let filterStatusAktif = "aktif";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTanggal(isoStr) {
  if (!isoStr) return "-";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function badgeStatus(status) {
  if (status === "Selesai") {
    return '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-brandGreen text-[10px] font-extrabold">Selesai</span>';
  }
  if (status === "Diproses") {
    return '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-brandOrangeDark text-[10px] font-extrabold">Diproses</span>';
  }
  return '<span class="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-extrabold">Pending</span>';
}

function showAlert(msg, type = "success") {
  const el = document.getElementById("petugas-alert");
  if (!el) return;
  el.textContent = msg;
  el.className =
    "p-3 rounded-2xl text-xs font-bold " +
    (type === "success"
      ? "bg-emerald-50 text-brandGreenDark border border-emerald-200"
      : "bg-rose-50 text-rose-700 border border-rose-200");

  setTimeout(() => {
    el.className = "hidden";
    el.textContent = "";
  }, 4000);
}

export function switchPetugasTab(tabName) {
  document
    .querySelectorAll(".petugas-tab-view")
    .forEach((sec) => sec.classList.add("hidden"));

  document.getElementById(`petugas-tab-${tabName}`)?.classList.remove("hidden");

  document.querySelectorAll(".petugas-nav-btn").forEach((btn) => {
    const aktif = btn.dataset.petugasNav === tabName;
    btn.className = aktif
      ? "petugas-nav-btn flex flex-col items-center gap-1 py-1 px-4 rounded-xl text-brandGreen font-extrabold text-[11px]"
      : "petugas-nav-btn flex flex-col items-center gap-1 py-1 px-4 rounded-xl text-slate-400 font-semibold text-[11px]";
  });
}

async function muatTugasPetugas() {
  let query = supabase
    .from("laporan_sampah")
    .select("*")
    .order("created_at", { ascending: false });

  if (activeProfil?.wilayah_tugas) {
    query = query.eq("wilayah_nama", activeProfil.wilayah_tugas);
  }

  const { data, error } = await query;
  if (error) {
    showAlert("Gagal memuat daftar tugas: " + error.message, "error");
    return;
  }

  daftarLaporan = data || [];
  renderStatistikPetugas();
  renderDaftarTugas();
  renderDaftarRiwayatSelesai();
}

function renderStatistikPetugas() {
  const pending = daftarLaporan.filter((l) => l.status === "Pending").length;
  const diproses = daftarLaporan.filter((l) => l.status === "Diproses").length;
  const selesai = daftarLaporan.filter((l) => l.status === "Selesai").length;

  document.getElementById("statPetugasPending").textContent = String(pending);
  document.getElementById("statPetugasDiproses").textContent = String(diproses);
  document.getElementById("statPetugasSelesai").textContent = String(selesai);
}

function kartuLaporanHtml(item, showAction = true) {
  return `
    <article class="bg-white rounded-2xl p-4 shadow-sm border border-slate-200/70 space-y-2.5">
      <div class="flex items-start justify-between gap-2">
        <div>
          <span class="text-xs font-extrabold text-brandGreen">${escapeHtml(item.nomor_tiket)}</span>
          <p class="text-[10px] text-slate-400">${formatTanggal(item.created_at)}</p>
        </div>
        ${badgeStatus(item.status)}
      </div>

      <div class="space-y-1 text-xs">
        <p class="font-extrabold text-brandCharcoal">${escapeHtml(item.jenis_layanan)} &bull; ${escapeHtml(item.kategori_nama)}</p>
        <p class="text-slate-600 flex items-start gap-1.5">
          <span class="font-bold text-slate-700 shrink-0">${escapeHtml(item.wilayah_nama)}:</span>
          <span>${escapeHtml(item.alamat_lokasi)}</span>
        </p>
        ${
          item.catatan
            ? `<p class="text-[11px] text-slate-500 bg-slate-50 p-2 rounded-xl">"${escapeHtml(item.catatan)}"</p>`
            : ""
        }
      </div>

      ${
        showAction
          ? `<button
              type="button"
              data-buka-tugas="${escapeHtml(item.id)}"
              class="w-full py-2.5 rounded-xl bg-brandGreen hover:bg-brandGreenDark text-white text-xs font-extrabold transition"
            >
              Perbarui Status Lapangan
            </button>`
          : ""
      }
    </article>`;
}

function renderDaftarTugas() {
  const container = document.getElementById("daftarTugasPetugas");
  if (!container) return;

  const q = (document.getElementById("cariTugasPetugas")?.value || "")
    .trim()
    .toLowerCase();

  const filtered = daftarLaporan.filter((item) => {
    const matchStatus =
      filterStatusAktif === "aktif"
        ? item.status === "Pending" || item.status === "Diproses"
        : filterStatusAktif === "semua"
          ? true
          : item.status === filterStatusAktif;

    const matchCari =
      !q ||
      String(item.nomor_tiket || "")
        .toLowerCase()
        .includes(q) ||
      String(item.alamat_lokasi || "")
        .toLowerCase()
        .includes(q) ||
      String(item.wilayah_nama || "")
        .toLowerCase()
        .includes(q) ||
      String(item.kategori_nama || "")
        .toLowerCase()
        .includes(q);

    return matchStatus && matchCari;
  });

  if (filtered.length === 0) {
    container.innerHTML =
      '<div class="bg-white rounded-2xl p-6 text-center text-xs text-slate-400">Tidak ada tugas laporan yang cocok.</div>';
    return;
  }

  container.innerHTML = filtered.map((i) => kartuLaporanHtml(i, true)).join("");
}

function renderDaftarRiwayatSelesai() {
  const container = document.getElementById("daftarRiwayatPetugas");
  if (!container) return;

  const selesaiList = daftarLaporan.filter((i) => i.status === "Selesai");
  if (selesaiList.length === 0) {
    container.innerHTML =
      '<div class="bg-white rounded-2xl p-6 text-center text-xs text-slate-400">Belum ada laporan yang selesai ditangani.</div>';
    return;
  }

  container.innerHTML = selesaiList
    .map((i) => kartuLaporanHtml(i, false))
    .join("");
}

async function bukaModalUpdateTugas(laporanId) {
  const item = daftarLaporan.find((l) => String(l.id) === String(laporanId));
  if (!item) return;

  document.getElementById("ptLaporanId").value = item.id;
  document.getElementById("ptTiket").textContent = item.nomor_tiket;
  document.getElementById("ptWilayahLokasi").textContent =
    `${item.wilayah_nama} — ${item.alamat_lokasi}`;
  document.getElementById("ptLayanan").textContent = item.jenis_layanan;
  document.getElementById("ptKategori").textContent = item.kategori_nama;
  document.getElementById("ptPelapor").textContent = item.nama_pelapor;
  document.getElementById("ptHp").textContent = item.no_hp_pelapor;
  document.getElementById("ptCatatan").textContent = item.catatan || "-";
  document.getElementById("ptStatusSelect").value =
    item.status === "Selesai" ? "Selesai" : "Diproses";
  document.getElementById("ptCatatanTindakan").value = "";

  const fotoEl = document.getElementById("ptFoto");
  if (fotoEl) {
    fotoEl.src =
      item.foto_url || "https://placehold.co/600x400?text=Tidak+Ada+Foto+Bukti";
  }

  const riwayatEl = document.getElementById("ptRiwayatList");
  if (riwayatEl) {
    riwayatEl.innerHTML = "<li>Memuat histori...</li>";
    const { data: riwayat } = await supabase
      .from("riwayat_penanganan")
      .select("*")
      .eq("laporan_id", item.id)
      .order("created_at", { ascending: true });

    if (!riwayat || riwayat.length === 0) {
      riwayatEl.innerHTML = "<li>Belum ada histori tindakan.</li>";
    } else {
      riwayatEl.innerHTML = riwayat
        .map(
          (r) => `
          <li>
            <strong>[${escapeHtml(r.status_baru)}]</strong> ${escapeHtml(r.catatan_tindakan)}
            <span class="block text-[10px] text-slate-400">${escapeHtml(r.petugas_nama)} &bull; ${formatTanggal(r.created_at)}</span>
          </li>`,
        )
        .join("");
    }
  }

  const modal = document.getElementById("modalUpdateTugas");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
}

async function handleSubmitUpdateTugas(e) {
  e.preventDefault();

  const laporanId = document.getElementById("ptLaporanId").value;
  const statusBaru = document.getElementById("ptStatusSelect").value;
  const catatanTindakan = document
    .getElementById("ptCatatanTindakan")
    .value.trim();

  if (!laporanId || !catatanTindakan) return;

  const btn = document.getElementById("btnSimpanTugasPetugas");
  btn.disabled = true;
  btn.textContent = "Menyimpan...";

  try {
    const { error: errUpd } = await supabase
      .from("laporan_sampah")
      .update({ status: statusBaru })
      .eq("id", laporanId);

    if (errUpd) throw new Error(errUpd.message);

    const namaPetugas =
      activeProfil?.nama_lengkap ||
      activePetugas?.user_metadata?.nama_lengkap ||
      "Petugas Kebersihan";

    const { error: errHis } = await supabase.from("riwayat_penanganan").insert({
      laporan_id: Number(laporanId),
      status_baru: statusBaru,
      catatan_tindakan: catatanTindakan,
      petugas_nama: `Petugas ${namaPetugas}`,
    });

    if (errHis) throw new Error(errHis.message);

    document.getElementById("modalUpdateTugas")?.classList.add("hidden");
    document.getElementById("modalUpdateTugas")?.classList.remove("flex");

    showAlert(`Tugas diperbarui menjadi "${statusBaru}".`, "success");
    await muatTugasPetugas();
  } catch (err) {
    showAlert("Gagal menyimpan progres: " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Simpan Progres Lapangan";
  }
}

function bindPetugasEvents() {
  document.querySelectorAll(".petugas-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () =>
      switchPetugasTab(btn.dataset.petugasNav),
    );
  });

  document
    .getElementById("btnRefreshPetugas")
    ?.addEventListener("click", muatTugasPetugas);

  document
    .getElementById("cariTugasPetugas")
    ?.addEventListener("input", renderDaftarTugas);

  document.querySelectorAll(".tugas-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      filterStatusAktif = btn.dataset.filterTugas;
      document.querySelectorAll(".tugas-filter-btn").forEach((b) => {
        const aktif = b.dataset.filterTugas === filterStatusAktif;
        b.className = aktif
          ? "tugas-filter-btn px-3 py-1.5 rounded-full text-[11px] font-extrabold bg-brandGreen text-white whitespace-nowrap"
          : "tugas-filter-btn px-3 py-1.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 whitespace-nowrap";
      });
      renderDaftarTugas();
    });
  });

  document
    .getElementById("btnCloseModalPetugas")
    ?.addEventListener("click", () => {
      document.getElementById("modalUpdateTugas")?.classList.add("hidden");
      document.getElementById("modalUpdateTugas")?.classList.remove("flex");
    });

  document
    .getElementById("formUpdateTugasPetugas")
    ?.addEventListener("submit", handleSubmitUpdateTugas);

  document
    .getElementById("btnLogoutPetugas")
    ?.addEventListener("click", () => logoutUser(true));

  document.addEventListener("click", async (e) => {
    const bukaBtn = e.target.closest("[data-buka-tugas]");
    if (bukaBtn) {
      await bukaModalUpdateTugas(bukaBtn.dataset.bukaTugas);
    }
  });
}

export async function initDashboardPetugas() {
  const authInfo = await requireAuth({
    allowedRoles: [ROLES.PETUGAS],
    fromSubfolder: true,
  });
  if (!authInfo) return;

  activePetugas = authInfo.user;
  activeProfil = authInfo.profil;

  const nama = activeProfil?.nama_lengkap || "Petugas Kebersihan";
  const wilayah = activeProfil?.wilayah_tugas || "Semua Wilayah";

  document.getElementById("petugasHeaderName").textContent = nama;
  document.getElementById("petugasWilayahBadge").textContent =
    `Wilayah Tugas: ${wilayah}`;
  document.getElementById("profilPetugasNama").textContent = nama;
  document.getElementById("profilPetugasHp").textContent =
    activeProfil?.no_hp || "-";
  document.getElementById("profilPetugasWilayah").textContent = wilayah;

  await muatTugasPetugas();
  bindPetugasEvents();
}
