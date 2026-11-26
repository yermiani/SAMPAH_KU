import { supabase, ROLES } from "./config.js";
import { requireAuth, logoutAdmin, isAdminRole } from "./auth.js";

let activeAdmin = null;
let activeProfil = null;
let semuaLaporan = [];
let semuaRiwayat = [];
let semuaKategori = [];
let semuaWilayah = [];
let semuaUser = [];
let semuaPengajuanPetugas = [];

const TAB_TITLES = {
  ringkasan: "Ringkasan & Monitoring Kebersihan",
  laporan: "Manajemen Laporan Aduan Warga",
  kategori: "Master Kategori Sampah & Tarif",
  wilayah: "Master Wilayah Layanan",
  pengguna: "Master User & Petugas Kebersihan",
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRupiah(amount) {
  return `Rp ${Number(amount || 0).toLocaleString("id-ID")}`;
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

function badgeStatusHtml(status) {
  if (status === "Selesai") {
    return '<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-brandGreen text-[11px] font-extrabold">Selesai</span>';
  }
  if (status === "Diproses") {
    return '<span class="px-2.5 py-1 rounded-full bg-amber-100 text-brandOrangeDark text-[11px] font-extrabold">Diproses</span>';
  }
  return '<span class="px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 text-[11px] font-extrabold">Pending</span>';
}

function badgeStatusPengajuanHtml(status) {
  if (status === "Disetujui") {
    return '<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-brandGreen text-[11px] font-extrabold">Disetujui</span>';
  }
  if (status === "Ditolak") {
    return '<span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 text-[11px] font-extrabold">Ditolak</span>';
  }
  return '<span class="px-2.5 py-1 rounded-full bg-amber-100 text-brandOrangeDark text-[11px] font-extrabold">Pending</span>';
}

function showAdminAlert(msg, type = "success") {
  const el = document.getElementById("admin-alert");
  if (!el) return;
  el.textContent = msg;
  el.className =
    "p-3.5 rounded-2xl text-xs font-bold " +
    (type === "success"
      ? "bg-emerald-50 text-brandGreenDark border border-emerald-200"
      : "bg-rose-50 text-rose-700 border border-rose-200");

  setTimeout(() => {
    el.className = "hidden";
    el.textContent = "";
  }, 4500);
}

export function switchAdminTab(tabName) {
  if (!tabName) return;

  document
    .querySelectorAll(".admin-tab-view")
    .forEach((sec) => sec.classList.add("hidden"));

  document.getElementById(`admin-tab-${tabName}`)?.classList.remove("hidden");

  document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
    const aktif = btn.dataset.adminTab === tabName;
    if (aktif) {
      btn.className =
        "admin-nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-extrabold bg-brandGreen text-white shadow-sm transition";
    } else {
      btn.className =
        "admin-nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold text-emerald-100/85 hover:bg-white/10 transition";
    }
  });

  const titleEl = document.getElementById("pageHeaderTitle");
  if (titleEl && TAB_TITLES[tabName]) {
    titleEl.textContent = TAB_TITLES[tabName];
  }
}

function getPetugasTerakhirByLaporanId(laporanId) {
  const matches = semuaRiwayat.filter(
    (r) => String(r.laporan_id) === String(laporanId),
  );
  if (matches.length === 0) return "-";
  const terakhir = matches[matches.length - 1];
  return terakhir?.petugas_nama || "-";
}

async function muatSemuaDataAdmin() {
  const [
    resLaporan,
    resRiwayat,
    resKategori,
    resWilayah,
    resUser,
    resPengajuan,
  ] = await Promise.all([
    supabase
      .from("laporan_sampah")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase
      .from("riwayat_penanganan")
      .select("id, laporan_id, petugas_nama, status_baru, created_at")
      .order("created_at", { ascending: true }),
    supabase
      .from("kategori_sampah")
      .select("*")
      .order("id", { ascending: true }),
    supabase
      .from("wilayah")
      .select("*")
      .order("nama_wilayah", { ascending: true }),
    supabase
      .from("profil")
      .select("*")
      .order("nama_lengkap", { ascending: true }),
    supabase
      .from("pengajuan_petugas")
      .select("*")
      .order("created_at", { ascending: false }),
  ]);

  if (resLaporan.error) {
    showAdminAlert(
      "Gagal memuat laporan: " + resLaporan.error.message,
      "error",
    );
  }
  if (resPengajuan.error) {
    console.warn("Gagal memuat pengajuan petugas:", resPengajuan.error.message);
  }

  semuaLaporan = resLaporan.data || [];
  semuaRiwayat = resRiwayat.data || [];
  semuaKategori = resKategori.data || [];
  semuaWilayah = resWilayah.data || [];
  semuaUser = resUser.data || [];
  semuaPengajuanPetugas = resPengajuan.data || [];

  renderRingkasan();
  renderFilterWilayah();
  renderTabelManajemenLaporan();
  renderTabelKategori();
  renderTabelWilayah();
  renderTabelPengajuanPetugas();
  renderTabelUser();
  renderDropdownPetugas();
}

function renderRingkasan() {
  const total = semuaLaporan.length;
  const pending = semuaLaporan.filter((i) => i.status === "Pending").length;
  const diproses = semuaLaporan.filter((i) => i.status === "Diproses").length;
  const selesai = semuaLaporan.filter((i) => i.status === "Selesai").length;

  document.getElementById("kpiTotal").textContent = String(total);
  document.getElementById("kpiPending").textContent = String(pending);
  document.getElementById("kpiDiproses").textContent = String(diproses);
  document.getElementById("kpiSelesai").textContent = String(selesai);

  const rekapBox = document.getElementById("rekapWilayahList");
  if (rekapBox) {
    const mapWilayah = {};
    semuaLaporan.forEach((l) => {
      const nama = l.wilayah_nama || "Umum";
      if (!mapWilayah[nama]) {
        mapWilayah[nama] = { total: 0, selesai: 0 };
      }
      mapWilayah[nama].total += 1;
      if (l.status === "Selesai") mapWilayah[nama].selesai += 1;
    });

    const entries = Object.entries(mapWilayah);
    if (entries.length === 0) {
      rekapBox.innerHTML =
        '<p class="text-xs text-slate-400">Belum ada data laporan wilayah.</p>';
    } else {
      rekapBox.innerHTML = entries
        .map(([nama, stat]) => {
          const persen =
            stat.total > 0 ? Math.round((stat.selesai / stat.total) * 100) : 0;
          return `
            <div class="space-y-1">
              <div class="flex justify-between text-xs">
                <span class="font-bold text-brandCharcoal">${escapeHtml(nama)}</span>
                <span class="text-slate-500 font-semibold">${stat.selesai}/${stat.total} tuntas (${persen}%)</span>
              </div>
              <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div class="h-full bg-brandGreenMid rounded-full" style="width: ${persen}%"></div>
              </div>
            </div>`;
        })
        .join("");
    }
  }

  const tbodyTerbaru = document.getElementById("tbodyLaporanTerbaru");
  if (tbodyTerbaru) {
    const terbaru = semuaLaporan.slice(0, 5);
    if (terbaru.length === 0) {
      tbodyTerbaru.innerHTML =
        '<tr><td colspan="6" class="py-4 text-center text-slate-400">Belum ada laporan masuk.</td></tr>';
    } else {
      tbodyTerbaru.innerHTML = terbaru
        .map((l) => {
          const namaPetugas = getPetugasTerakhirByLaporanId(l.id);
          return `
          <tr class="hover:bg-slate-50/80">
            <td class="py-3 pr-3 font-extrabold text-brandGreen whitespace-nowrap">${escapeHtml(l.nomor_tiket)}</td>
            <td class="py-3 px-3">
              <p class="font-bold text-brandCharcoal">${escapeHtml(l.nama_pelapor)}</p>
              <p class="text-[11px] text-slate-400">${escapeHtml(l.wilayah_nama)}</p>
            </td>
            <td class="py-3 px-3">
              <p class="font-semibold text-slate-700">${escapeHtml(l.jenis_layanan)}</p>
              <p class="text-[11px] text-slate-400">${escapeHtml(l.kategori_nama)}</p>
            </td>
            <td class="py-3 px-3 text-slate-700 font-semibold">${escapeHtml(namaPetugas)}</td>
            <td class="py-3 px-3">${badgeStatusHtml(l.status)}</td>
            <td class="py-3 pl-3 text-right">
              <button
                type="button"
                data-open-detail="${escapeHtml(l.id)}"
                class="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-brandGreen font-bold text-[11px]"
              >
                Detail
              </button>
            </td>
          </tr>`;
        })
        .join("");
    }
  }
}

function renderFilterWilayah() {
  const select = document.getElementById("filterWilayahLaporan");
  if (!select) return;
  const currentVal = select.value;
  select.innerHTML =
    '<option value="">Semua Wilayah</option>' +
    semuaWilayah
      .map(
        (w) =>
          `<option value="${escapeHtml(w.nama_wilayah)}">${escapeHtml(w.nama_wilayah)}</option>`,
      )
      .join("");
  select.value = currentVal;
}

function getFilteredLaporan() {
  const q = (document.getElementById("filterSearchLaporan")?.value || "")
    .trim()
    .toLowerCase();
  const status = document.getElementById("filterStatusLaporan")?.value || "";
  const wilayah = document.getElementById("filterWilayahLaporan")?.value || "";
  const layanan = document.getElementById("filterLayananLaporan")?.value || "";

  return semuaLaporan.filter((item) => {
    const namaPetugas = getPetugasTerakhirByLaporanId(item.id).toLowerCase();
    const matchStatus = !status || item.status === status;
    const matchWilayah = !wilayah || item.wilayah_nama === wilayah;
    const matchLayanan = !layanan || item.jenis_layanan === layanan;
    const matchQuery =
      !q ||
      String(item.nomor_tiket || "")
        .toLowerCase()
        .includes(q) ||
      String(item.nama_pelapor || "")
        .toLowerCase()
        .includes(q) ||
      String(item.alamat_lokasi || "")
        .toLowerCase()
        .includes(q) ||
      String(item.kategori_nama || "")
        .toLowerCase()
        .includes(q) ||
      namaPetugas.includes(q);
    return matchStatus && matchWilayah && matchLayanan && matchQuery;
  });
}

function renderTabelManajemenLaporan() {
  const tbody = document.getElementById("tbodyManajemenLaporan");
  if (!tbody) return;

  const filtered = getFilteredLaporan();
  if (filtered.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="8" class="py-6 text-center text-slate-400">Tidak ada data laporan yang sesuai filter.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((l) => {
      const namaPetugas = getPetugasTerakhirByLaporanId(l.id);
      const jadwalMatch = String(l.catatan || "").match(
        /\[Jadwal Jemput:[^\]]+\]/i,
      );
      const jadwalBadge = jadwalMatch
        ? `<span class="inline-block mt-1 px-2 py-0.5 rounded bg-emerald-50 text-brandGreen text-[10px] font-bold">${escapeHtml(jadwalMatch[0])}</span>`
        : "";

      return `
      <tr class="hover:bg-slate-50/80">
        <td class="py-3 px-3 font-extrabold text-brandGreen whitespace-nowrap">${escapeHtml(l.nomor_tiket)}</td>
        <td class="py-3 px-3 text-slate-500 whitespace-nowrap">${formatTanggal(l.created_at)}</td>
        <td class="py-3 px-3">
          <p class="font-bold text-brandCharcoal">${escapeHtml(l.nama_pelapor)}</p>
          <p class="text-[11px] text-slate-400">${escapeHtml(l.no_hp_pelapor)}</p>
        </td>
        <td class="py-3 px-3 max-w-[220px]">
          <p class="font-bold text-slate-700">${escapeHtml(l.wilayah_nama)}</p>
          <p class="text-[11px] text-slate-500 truncate">${escapeHtml(l.alamat_lokasi)}</p>
          ${jadwalBadge}
        </td>
        <td class="py-3 px-3">
          <p class="font-bold text-slate-700">${escapeHtml(l.jenis_layanan)}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(l.kategori_nama)}</p>
        </td>
        <td class="py-3 px-3 font-semibold text-slate-700">${escapeHtml(namaPetugas)}</td>
        <td class="py-3 px-3">${badgeStatusHtml(l.status)}</td>
        <td class="py-3 px-3 text-right no-print">
          <button
            type="button"
            data-open-detail="${escapeHtml(l.id)}"
            class="px-3 py-1.5 rounded-lg bg-brandGreen text-white font-bold text-[11px] hover:bg-brandGreenDark transition"
          >
            Proses / Detail
          </button>
        </td>
      </tr>`;
    })
    .join("");
}

function renderDropdownPetugas() {
  const select = document.getElementById("detPetugasSelect");
  if (!select) return;

  const petugasList = semuaUser.filter(
    (u) => u.peran === ROLES.PETUGAS || u.peran === "petugas",
  );

  select.innerHTML =
    '<option value="">-- Pilih Petugas Kebersihan --</option>' +
    petugasList
      .map((p) => {
        const wilInfo = p.wilayah_tugas ? ` • ${p.wilayah_tugas}` : "";
        return `<option value="${escapeHtml(p.nama_lengkap)}">${escapeHtml(p.nama_lengkap)}${escapeHtml(wilInfo)}</option>`;
      })
      .join("");
}

async function bukaModalDetailLaporan(laporanId) {
  const laporan = semuaLaporan.find((i) => String(i.id) === String(laporanId));
  if (!laporan) return;

  document.getElementById("detLaporanId").value = laporan.id;
  document.getElementById("detNomorTiket").textContent = laporan.nomor_tiket;
  document.getElementById("detTanggal").textContent = formatTanggal(
    laporan.created_at,
  );
  document.getElementById("detPelapor").textContent = laporan.nama_pelapor;
  document.getElementById("detHp").textContent = laporan.no_hp_pelapor;
  document.getElementById("detWilayah").textContent = laporan.wilayah_nama;
  document.getElementById("detLayanan").textContent = laporan.jenis_layanan;
  document.getElementById("detKategori").textContent = laporan.kategori_nama;
  document.getElementById("detLokasi").textContent = laporan.alamat_lokasi;
  document.getElementById("detCatatan").textContent = laporan.catatan || "-";
  document.getElementById("detStatusSelect").value = laporan.status;
  document.getElementById("detCatatanTindakan").value = "";

  const fotoEl = document.getElementById("detFoto");
  if (fotoEl) {
    fotoEl.src =
      laporan.foto_url ||
      "https://placehold.co/600x400?text=Tidak+Ada+Foto+Bukti";
  }

  const riwayatEl = document.getElementById("detRiwayatList");
  if (riwayatEl) {
    riwayatEl.innerHTML = "<li>Memuat riwayat penanganan...</li>";
    const { data: riwayatList } = await supabase
      .from("riwayat_penanganan")
      .select("*")
      .eq("laporan_id", laporan.id)
      .order("created_at", { ascending: true });

    if (!riwayatList || riwayatList.length === 0) {
      riwayatEl.innerHTML = "<li>Belum ada catatan riwayat tindakan.</li>";
    } else {
      riwayatEl.innerHTML = riwayatList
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

  const modal = document.getElementById("modalDetailLaporan");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
}

async function handleSimpanStatusLaporan(e) {
  e.preventDefault();

  const laporanId = document.getElementById("detLaporanId").value;
  const statusBaru = document.getElementById("detStatusSelect").value;
  const petugasDipilih = document.getElementById("detPetugasSelect").value;
  const catatanInput = document
    .getElementById("detCatatanTindakan")
    .value.trim();

  if (!laporanId || !catatanInput) return;

  const btn = document.getElementById("btnSimpanStatusLaporan");
  btn.disabled = true;
  btn.textContent = "Menyimpan...";

  try {
    const namaPenanggungJawab = petugasDipilih
      ? `${petugasDipilih} (via Admin ${activeProfil?.nama_lengkap || "SampahKu"})`
      : `Admin ${activeProfil?.nama_lengkap || "SampahKu"}`;

    const { error: errUpdate } = await supabase
      .from("laporan_sampah")
      .update({ status: statusBaru })
      .eq("id", laporanId);

    if (errUpdate) throw new Error(errUpdate.message);

    const { error: errRiwayat } = await supabase
      .from("riwayat_penanganan")
      .insert({
        laporan_id: Number(laporanId),
        status_baru: statusBaru,
        catatan_tindakan: catatanInput,
        petugas_nama: namaPenanggungJawab,
      });

    if (errRiwayat) throw new Error(errRiwayat.message);

    document.getElementById("modalDetailLaporan")?.classList.add("hidden");
    document.getElementById("modalDetailLaporan")?.classList.remove("flex");

    showAdminAlert(
      `Status laporan berhasil diperbarui menjadi "${statusBaru}".`,
      "success",
    );
    await muatSemuaDataAdmin();
  } catch (err) {
    showAdminAlert("Gagal memperbarui status: " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Simpan Status & Catat Riwayat";
  }
}

function renderTabelKategori() {
  const tbody = document.getElementById("tbodyMasterKategori");
  if (!tbody) return;

  if (semuaKategori.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="py-4 text-center text-slate-400">Belum ada kategori sampah.</td></tr>';
    return;
  }

  tbody.innerHTML = semuaKategori
    .map(
      (k) => `
      <tr class="hover:bg-slate-50/80">
        <td class="py-3 px-3">
          <p class="font-bold text-brandCharcoal">${escapeHtml(k.nama_kategori)}</p>
          <p class="text-[11px] text-slate-400 line-clamp-1">${escapeHtml(k.panduan_pemilahan || "-")}</p>
        </td>
        <td class="py-3 px-3 text-slate-600">${escapeHtml(k.jenis_limbah)}</td>
        <td class="py-3 px-3 font-bold text-brandOrangeDark">${formatRupiah(k.estimasi_tarif_per_kg)} / ${escapeHtml(k.satuan || "kg")}</td>
        <td class="py-3 px-3">
          ${
            k.aktif
              ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-brandGreen text-[10px] font-bold">Aktif</span>'
              : '<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-bold">Nonaktif</span>'
          }
        </td>
        <td class="py-3 px-3 text-right space-x-1 whitespace-nowrap">
          <button type="button" data-edit-kat="${k.id}" class="px-2.5 py-1 rounded-lg bg-amber-50 text-brandOrangeDark font-bold text-[11px]">Edit</button>
          <button type="button" data-toggle-kat="${k.id}" data-aktif="${k.aktif}" class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px]">
            ${k.aktif ? "Nonaktifkan" : "Aktifkan"}
          </button>
        </td>
      </tr>`,
    )
    .join("");
}

async function handleSimpanKategori(e) {
  e.preventDefault();
  const id = document.getElementById("katId").value;
  const payload = {
    nama_kategori: document.getElementById("katNama").value.trim(),
    jenis_limbah: document.getElementById("katJenisLimbah").value.trim(),
    satuan: document.getElementById("katSatuan").value,
    estimasi_tarif_per_kg: Number(
      document.getElementById("katTarif").value || 0,
    ),
    panduan_pemilahan: document.getElementById("katPanduan").value.trim(),
    aktif: true,
  };

  if (!payload.nama_kategori || !payload.jenis_limbah) return;

  const query = id
    ? supabase.from("kategori_sampah").update(payload).eq("id", Number(id))
    : supabase.from("kategori_sampah").insert(payload);

  const { error } = await query;
  if (error) {
    showAdminAlert("Gagal menyimpan kategori: " + error.message, "error");
    return;
  }

  resetFormKategori();
  showAdminAlert("Data kategori sampah berhasil disimpan.", "success");
  await muatSemuaDataAdmin();
}

function resetFormKategori() {
  document.getElementById("formKategoriSampah")?.reset();
  document.getElementById("katId").value = "";
  document.getElementById("formKategoriTitle").textContent =
    "Tambah Kategori Sampah";
}

function resetFormWilayah() {
  document.getElementById("formWilayah")?.reset();
  document.getElementById("wilId").value = "";
  document.getElementById("formWilayahTitle").textContent =
    "Tambah Wilayah Layanan";
}

function renderTabelWilayah() {
  const tbody = document.getElementById("tbodyMasterWilayah");
  if (!tbody) return;

  if (semuaWilayah.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="4" class="py-4 text-center text-slate-400">Belum ada wilayah terdaftar.</td></tr>';
    return;
  }

  tbody.innerHTML = semuaWilayah
    .map(
      (w) => `
      <tr class="hover:bg-slate-50/80">
        <td class="py-3 px-3 font-bold text-brandCharcoal">${escapeHtml(w.nama_wilayah)}</td>
        <td class="py-3 px-3 text-slate-600">${escapeHtml(w.kecamatan || "-")}</td>
        <td class="py-3 px-3">
          ${
            w.aktif
              ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-brandGreen text-[10px] font-bold">Aktif</span>'
              : '<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-bold">Nonaktif</span>'
          }
        </td>
        <td class="py-3 px-3 text-right space-x-1 whitespace-nowrap">
          <button type="button" data-edit-wil="${w.id}" class="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-brandOrangeDark font-bold text-[11px]">Edit</button>
          <button type="button" data-toggle-wil="${w.id}" data-aktif="${w.aktif}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px]">
            ${w.aktif ? "Nonaktifkan" : "Aktifkan"}
          </button>
          <button type="button" data-hapus-wil="${w.id}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]">Hapus</button>
        </td>
      </tr>`,
    )
    .join("");
}

async function handleSimpanWilayah(e) {
  e.preventDefault();
  const id = document.getElementById("wilId").value;
  const nama_wilayah = document.getElementById("wilNama").value.trim();
  const kecamatan = document.getElementById("wilKecamatan").value.trim();
  if (!nama_wilayah || !kecamatan) return;

  const query = id
    ? supabase
        .from("wilayah")
        .update({ nama_wilayah, kecamatan })
        .eq("id", Number(id))
    : supabase.from("wilayah").insert({
        nama_wilayah,
        kecamatan,
        aktif: true,
      });

  const { error } = await query;
  if (error) {
    showAdminAlert("Gagal menyimpan wilayah: " + error.message, "error");
    return;
  }

  resetFormWilayah();
  showAdminAlert(
    id ? "Wilayah berhasil diperbarui." : "Wilayah baru berhasil ditambahkan.",
    "success",
  );
  await muatSemuaDataAdmin();
}

function renderTabelPengajuanPetugas() {
  const tbody = document.getElementById("tbodyPengajuanPetugas");
  const badge = document.getElementById("badgeJumlahPengajuanPetugas");
  if (!tbody) return;

  const pendingCount = semuaPengajuanPetugas.filter(
    (p) => (p.status || "Pending") === "Pending",
  ).length;

  if (badge) {
    badge.textContent = `${pendingCount} Pending (${semuaPengajuanPetugas.length} Total)`;
  }

  if (semuaPengajuanPetugas.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="py-5 text-center text-slate-400">Belum ada pengajuan menjadi petugas kebersihan.</td></tr>';
    return;
  }

  tbody.innerHTML = semuaPengajuanPetugas
    .map((p) => {
      const status = p.status || "Pending";
      const isPending = status === "Pending";

      return `
      <tr class="hover:bg-slate-50/80">
        <td class="py-3 px-3">
          <p class="font-bold text-brandCharcoal">${escapeHtml(p.nama_lengkap || "-")}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(p.no_hp || "-")} &bull; ${escapeHtml(p.email || "-")}</p>
        </td>
        <td class="py-3 px-3 font-semibold text-slate-700">${escapeHtml(p.wilayah_tugas || "Wilayah Sekitar")}</td>
        <td class="py-3 px-3 text-slate-500 whitespace-nowrap">${formatTanggal(p.created_at)}</td>
        <td class="py-3 px-3">${badgeStatusPengajuanHtml(status)}</td>
        <td class="py-3 px-3 text-right whitespace-nowrap space-x-1.5">
          ${
            isPending
              ? `
                <button
                  type="button"
                  data-proses-pengajuan="${escapeHtml(p.id)}"
                  data-keputusan="Disetujui"
                  class="px-3 py-1.5 rounded-lg bg-brandGreen hover:bg-brandGreenDark text-white font-bold text-[11px] transition"
                >
                  Setujui Petugas
                </button>
                <button
                  type="button"
                  data-proses-pengajuan="${escapeHtml(p.id)}"
                  data-keputusan="Ditolak"
                  class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[11px] transition"
                >
                  Tolak
                </button>
              `
              : '<span class="text-[11px] font-semibold text-slate-400">Sudah diproses</span>'
          }
        </td>
      </tr>`;
    })
    .join("");
}

async function handleProsesPengajuanPetugas(pengajuanId, keputusan, btnEl) {
  const item = semuaPengajuanPetugas.find(
    (p) => String(p.id) === String(pengajuanId),
  );
  if (!item || !keputusan) return;

  if (btnEl) btnEl.disabled = true;

  try {
    const { error: errReq } = await supabase
      .from("pengajuan_petugas")
      .update({ status: keputusan })
      .eq("id", item.id);

    if (errReq) throw new Error(errReq.message);

    if (keputusan === "Disetujui" && item.user_id) {
      const peranPetugas = ROLES?.PETUGAS || "petugas";
      const updatePayload = { peran: peranPetugas };
      if (item.wilayah_tugas && item.wilayah_tugas !== "Wilayah Sekitar") {
        updatePayload.wilayah_tugas = item.wilayah_tugas;
      }

      const { error: errProfil } = await supabase
        .from("profil")
        .update(updatePayload)
        .eq("id", item.user_id);

      if (errProfil) {
        // Fallback jika hanya kolom peran yang perlu diupdate
        const { error: errFallback } = await supabase
          .from("profil")
          .update({ peran: peranPetugas })
          .eq("id", item.user_id);

        if (errFallback) throw new Error(errFallback.message);
      }
    }

    showAdminAlert(
      keputusan === "Disetujui"
        ? `Pengajuan ${item.nama_lengkap} disetujui. Akun kini berperan sebagai Petugas Kebersihan.`
        : `Pengajuan ${item.nama_lengkap} telah ditolak.`,
      "success",
    );
    await muatSemuaDataAdmin();
  } catch (err) {
    showAdminAlert(
      "Gagal memproses pengajuan: " + (err?.message || "Terjadi kesalahan"),
      "error",
    );
    if (btnEl) btnEl.disabled = false;
  }
}

function renderTabelUser() {
  const tbodyPetugas = document.getElementById("tbodyMasterPetugas");
  const tbodyWarga = document.getElementById("tbodyMasterWarga");
  const badgePetugas = document.getElementById("badgeJumlahPetugas");
  const badgeWarga = document.getElementById("badgeJumlahWarga");

  const petugasList = semuaUser.filter(
    (u) => u.peran === ROLES.PETUGAS || u.peran === "petugas",
  );
  const wargaList = semuaUser.filter(
    (u) => !u.peran || u.peran === ROLES.WARGA || u.peran === "warga",
  );

  if (badgePetugas) {
    badgePetugas.textContent = `${petugasList.length} Petugas`;
  }
  if (badgeWarga) {
    badgeWarga.textContent = `${wargaList.length} Warga`;
  }

  const opsiWilayah = [
    '<option value="">Semua Wilayah</option>',
    ...semuaWilayah.map(
      (w) =>
        `<option value="${escapeHtml(w.nama_wilayah)}">${escapeHtml(w.nama_wilayah)}</option>`,
    ),
  ].join("");

  if (tbodyPetugas) {
    if (petugasList.length === 0) {
      tbodyPetugas.innerHTML =
        '<tr><td colspan="5" class="py-5 text-center text-slate-400">Belum ada akun Petugas Kebersihan. Setujui pengajuan di atas atau ubah peran warga di tabel bawah.</td></tr>';
    } else {
      tbodyPetugas.innerHTML = petugasList
        .map(
          (p) => `
          <tr class="hover:bg-slate-50/80">
            <td class="py-3 px-3 font-bold text-brandCharcoal">${escapeHtml(p.nama_lengkap || "-")}</td>
            <td class="py-3 px-3 text-slate-600">${escapeHtml(p.no_hp || "-")}</td>
            <td class="py-3 px-3">
              <span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-brandOrangeDark text-[11px] font-extrabold uppercase">
                Petugas Kebersihan
              </span>
            </td>
            <td class="py-3 px-3">
              <div class="flex items-center gap-1.5">
                <select data-wilayah-petugas="${escapeHtml(p.id)}" class="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold">
                  ${opsiWilayah}
                </select>
                <button type="button" data-simpan-wilayah-petugas="${escapeHtml(p.id)}" class="px-2.5 py-1.5 rounded-lg bg-brandGreen hover:bg-brandGreenDark text-white text-[11px] font-bold">
                  Simpan
                </button>
              </div>
            </td>
            <td class="py-3 px-3 text-right">
              <select
                data-change-role="${escapeHtml(p.id)}"
                class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
              >
                <option value="${ROLES.PETUGAS}" selected>Petugas Kebersihan</option>
                <option value="${ROLES.WARGA}">Warga</option>
                <option value="${ROLES.ADMIN}">Admin</option>
              </select>
            </td>
          </tr>`,
        )
        .join("");

      petugasList.forEach((p) => {
        const sel = tbodyPetugas.querySelector(
          `[data-wilayah-petugas="${p.id}"]`,
        );
        if (sel) sel.value = p.wilayah_tugas || "";
      });
    }
  }

  if (tbodyWarga) {
    if (wargaList.length === 0) {
      tbodyWarga.innerHTML =
        '<tr><td colspan="4" class="py-5 text-center text-slate-400">Belum ada akun Warga terdaftar.</td></tr>';
    } else {
      tbodyWarga.innerHTML = wargaList
        .map(
          (w) => `
          <tr class="hover:bg-slate-50/80">
            <td class="py-3 px-3 font-bold text-brandCharcoal">${escapeHtml(w.nama_lengkap || "-")}</td>
            <td class="py-3 px-3 text-slate-600">${escapeHtml(w.no_hp || "-")}</td>
            <td class="py-3 px-3">
              <span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-brandGreen text-[11px] font-extrabold uppercase">
                Warga
              </span>
            </td>
            <td class="py-3 px-3 text-right">
              <select
                data-change-role="${escapeHtml(w.id)}"
                class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
              >
                <option value="${ROLES.WARGA}" selected>Warga</option>
                <option value="${ROLES.PETUGAS}">Petugas Kebersihan</option>
                <option value="${ROLES.ADMIN}">Admin</option>
              </select>
            </td>
          </tr>`,
        )
        .join("");
    }
  }
}

function exportLaporanCsv() {
  const rows = getFilteredLaporan();
  if (rows.length === 0) {
    showAdminAlert("Tidak ada data laporan untuk diekspor.", "error");
    return;
  }

  const headers = [
    "Nomor Tiket",
    "Tanggal",
    "Pelapor",
    "No HP",
    "Wilayah",
    "Jenis Layanan",
    "Kategori",
    "Alamat Lokasi",
    "Nama Petugas",
    "Status",
  ];

  const csvLines = [
    headers.join(","),
    ...rows.map((r) =>
      [
        r.nomor_tiket,
        formatTanggal(r.created_at),
        r.nama_pelapor,
        r.no_hp_pelapor,
        r.wilayah_nama,
        r.jenis_layanan,
        r.kategori_nama,
        r.alamat_lokasi,
        getPetugasTerakhirByLaporanId(r.id),
        r.status,
      ]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
        .join(","),
    ),
  ];

  const blob = new Blob(["\uFEFF" + csvLines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Laporan-SampahKu-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function bindAdminEvents() {
  document
    .getElementById("btnLogoutAdmin")
    ?.addEventListener("click", () => logoutAdmin(true));

  document
    .getElementById("btnRefreshAdmin")
    ?.addEventListener("click", muatSemuaDataAdmin);

  document
    .getElementById("btnExportCsv")
    ?.addEventListener("click", exportLaporanCsv);

  document
    .getElementById("btnPrintPdf")
    ?.addEventListener("click", () => window.print());

  document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchAdminTab(btn.dataset.adminTab));
  });

  document.querySelectorAll("[data-go-admin-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchAdminTab(btn.dataset.goAdminTab));
  });

  document
    .getElementById("filterSearchLaporan")
    ?.addEventListener("input", renderTabelManajemenLaporan);
  document
    .getElementById("filterStatusLaporan")
    ?.addEventListener("change", renderTabelManajemenLaporan);
  document
    .getElementById("filterWilayahLaporan")
    ?.addEventListener("change", renderTabelManajemenLaporan);
  document
    .getElementById("filterLayananLaporan")
    ?.addEventListener("change", renderTabelManajemenLaporan);

  document
    .getElementById("btnCloseDetailModal")
    ?.addEventListener("click", () => {
      document.getElementById("modalDetailLaporan")?.classList.add("hidden");
      document.getElementById("modalDetailLaporan")?.classList.remove("flex");
    });

  document
    .getElementById("formUpdateStatusLaporan")
    ?.addEventListener("submit", handleSimpanStatusLaporan);

  document
    .getElementById("formKategoriSampah")
    ?.addEventListener("submit", handleSimpanKategori);

  document
    .getElementById("btnResetKategori")
    ?.addEventListener("click", resetFormKategori);

  document
    .getElementById("formWilayah")
    ?.addEventListener("submit", handleSimpanWilayah);

  document
    .getElementById("btnResetWilayah")
    ?.addEventListener("click", resetFormWilayah);

  document.addEventListener("click", async (e) => {
    const prosesPengajuanBtn = e.target.closest("[data-proses-pengajuan]");
    if (prosesPengajuanBtn) {
      await handleProsesPengajuanPetugas(
        prosesPengajuanBtn.dataset.prosesPengajuan,
        prosesPengajuanBtn.dataset.keputusan,
        prosesPengajuanBtn,
      );
      return;
    }

    const detailBtn = e.target.closest("[data-open-detail]");
    if (detailBtn) {
      await bukaModalDetailLaporan(detailBtn.dataset.openDetail);
      return;
    }

    const editKatBtn = e.target.closest("[data-edit-kat]");
    if (editKatBtn) {
      const kat = semuaKategori.find(
        (k) => String(k.id) === String(editKatBtn.dataset.editKat),
      );
      if (kat) {
        document.getElementById("katId").value = kat.id;
        document.getElementById("katNama").value = kat.nama_kategori;
        document.getElementById("katJenisLimbah").value = kat.jenis_limbah;
        document.getElementById("katSatuan").value = kat.satuan || "kg";
        document.getElementById("katTarif").value =
          kat.estimasi_tarif_per_kg || 0;
        document.getElementById("katPanduan").value =
          kat.panduan_pemilahan || "";
        document.getElementById("formKategoriTitle").textContent =
          "Edit Kategori Sampah";
      }
      return;
    }

    const toggleKatBtn = e.target.closest("[data-toggle-kat]");
    if (toggleKatBtn) {
      const id = Number(toggleKatBtn.dataset.toggleKat);
      const aktifSaatIni = toggleKatBtn.dataset.aktif === "true";
      await supabase
        .from("kategori_sampah")
        .update({ aktif: !aktifSaatIni })
        .eq("id", id);
      await muatSemuaDataAdmin();
      return;
    }

    const editWilBtn = e.target.closest("[data-edit-wil]");
    if (editWilBtn) {
      const wil = semuaWilayah.find(
        (w) => String(w.id) === String(editWilBtn.dataset.editWil),
      );
      if (wil) {
        document.getElementById("wilId").value = wil.id;
        document.getElementById("wilNama").value = wil.nama_wilayah || "";
        document.getElementById("wilKecamatan").value = wil.kecamatan || "";
        document.getElementById("formWilayahTitle").textContent =
          "Edit Wilayah Layanan";
      }
      return;
    }

    const toggleWilBtn = e.target.closest("[data-toggle-wil]");
    if (toggleWilBtn) {
      const id = Number(toggleWilBtn.dataset.toggleWil);
      const aktifSaatIni = toggleWilBtn.dataset.aktif === "true";
      await supabase
        .from("wilayah")
        .update({ aktif: !aktifSaatIni })
        .eq("id", id);
      await muatSemuaDataAdmin();
      return;
    }

    const hapusWilBtn = e.target.closest("[data-hapus-wil]");
    if (hapusWilBtn) {
      const id = Number(hapusWilBtn.dataset.hapusWil);
      const wil = semuaWilayah.find((w) => Number(w.id) === id);
      const yakin = window.confirm(
        `Hapus wilayah "${wil?.nama_wilayah || id}"? Tindakan ini tidak bisa dibatalkan.`,
      );
      if (!yakin) return;

      const { error } = await supabase.from("wilayah").delete().eq("id", id);
      if (error) {
        showAdminAlert("Gagal menghapus wilayah: " + error.message, "error");
        return;
      }
      if (document.getElementById("wilId")?.value === String(id)) {
        resetFormWilayah();
      }
      showAdminAlert("Wilayah berhasil dihapus.", "success");
      await muatSemuaDataAdmin();
      return;
    }

    const simpanWilPetugasBtn = e.target.closest(
      "[data-simpan-wilayah-petugas]",
    );
    if (simpanWilPetugasBtn) {
      const userId = simpanWilPetugasBtn.dataset.simpanWilayahPetugas;
      const selectWil = document.querySelector(
        `[data-wilayah-petugas="${userId}"]`,
      );
      const wilayahTugasBaru = selectWil?.value || null;

      const { error } = await supabase
        .from("profil")
        .update({ wilayah_tugas: wilayahTugasBaru })
        .eq("id", userId);

      if (error) {
        showAdminAlert(
          "Gagal menyimpan wilayah tugas petugas: " + error.message,
          "error",
        );
      } else {
        showAdminAlert("Wilayah tugas petugas berhasil disimpan.", "success");
        await muatSemuaDataAdmin();
      }
    }
  });

  document.addEventListener("change", async (e) => {
    const roleSelect = e.target.closest("[data-change-role]");
    if (roleSelect) {
      const userId = roleSelect.dataset.changeRole;
      const peranBaru = roleSelect.value;
      const { error } = await supabase
        .from("profil")
        .update({ peran: peranBaru })
        .eq("id", userId);

      if (error) {
        showAdminAlert("Gagal mengubah peran user: " + error.message, "error");
      } else {
        showAdminAlert("Peran pengguna berhasil diperbarui.", "success");
        await muatSemuaDataAdmin();
      }
    }
  });
}

export async function initDashboardAdmin() {
  const authInfo = await requireAuth({
    allowedRoles: [ROLES.ADMIN, ROLES.SUPER_ADMIN],
    fromSubfolder: true,
    loginPath: "./login.html",
  });
  if (!authInfo) return;

  if (!isAdminRole(authInfo.peran)) {
    window.location.replace("./login.html");
    return;
  }

  activeAdmin = authInfo.user;
  activeProfil = authInfo.profil;

  const headerName = document.getElementById("adminHeaderName");
  if (headerName) {
    headerName.textContent = activeProfil?.nama_lengkap || "Administrator";
  }

  await muatSemuaDataAdmin();
  bindAdminEvents();
}
