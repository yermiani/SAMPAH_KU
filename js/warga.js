import { supabase, STORAGE_BUCKET_BUKTI, ROLES } from "./config.js";
import { requireAuth, logoutUser } from "./auth.js";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const FALLBACK_LIAR_VALUE = "SAMPAH_LIAR_GRATIS";

let activeUser = null;
let activeProfil = null;
let listWilayah = [];
let listKategori = [];
let daftarLaporanSaya = [];
let tiketTerakhirDibuat = "";
let selectedTarif = 3500;
let selectedSatuan = "kg";
let selectedSkema = "nilai_tukar";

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

function formatSatuanLabel(satuan) {
  return String(satuan || "kg").toLowerCase() === "liter" ? "Liter" : "Kg";
}

function getIconConfigKategori(namaKategori = "", jenisLimbah = "") {
  const text = `${namaKategori} ${jenisLimbah}`.toLowerCase();
  if (/plastik|botol|pet|hdpe/.test(text)) {
    return { icon: "milk", color: "bg-emerald-100 text-brandGreen" };
  }
  if (/kardus|kertas|koran|duplek|dus/.test(text)) {
    return {
      icon: "file-text",
      color: "bg-amber-100 text-brandOrangeDark",
    };
  }
  if (/logam|kaleng|besi|aluminium|tembaga/.test(text)) {
    return { icon: "component", color: "bg-sky-100 text-sky-700" };
  }
  if (/elektronik|e-waste|kabel|baterai|laptop/.test(text)) {
    return { icon: "laptop", color: "bg-purple-100 text-purple-700" };
  }
  if (/minyak|jelantah|oli|cair/.test(text)) {
    return { icon: "droplet", color: "bg-teal-100 text-teal-700" };
  }
  if (/kaca|beling|gelas/.test(text)) {
    return { icon: "glass-water", color: "bg-indigo-100 text-indigo-700" };
  }
  if (/liar|campuran|residu/.test(text)) {
    return { icon: "trash-2", color: "bg-rose-100 text-rose-700" };
  }
  return { icon: "recycle", color: "bg-emerald-100 text-brandGreen" };
}

function isKategoriSampahLiar(kat) {
  if (!kat) return false;
  const nama = String(kat.nama_kategori || "").toLowerCase();
  const jenisLimbah = String(kat.jenis_limbah || "").toLowerCase();
  return (
    nama.includes("liar") ||
    nama.includes("campuran") ||
    jenisLimbah.includes("liar")
  );
}

function getSkemaKategori(kat) {
  if (!kat || isKategoriSampahLiar(kat)) return "gratis";
  const nama = String(kat.nama_kategori || "").toLowerCase();
  const jenisLimbah = String(kat.jenis_limbah || "").toLowerCase();
  const panduan = String(kat.panduan_pemilahan || "").toLowerCase();

  const isBiaya =
    jenisLimbah.includes("jasa") ||
    jenisLimbah.includes("residu") ||
    jenisLimbah.includes("layanan") ||
    nama.includes("angkut") ||
    nama.includes("residu") ||
    nama.includes("b3") ||
    panduan.includes("biaya");

  return isBiaya ? "biaya_layanan" : "nilai_tukar";
}

function getTarifEfektif(kat) {
  if (!kat || getSkemaKategori(kat) === "gratis") return 0;
  return Math.max(0, Number(kat.estimasi_tarif_per_kg || 0));
}

function badgeStatusHtml(status) {
  if (status === "Selesai") {
    return '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-brandGreen text-[10px] font-extrabold">Selesai</span>';
  }
  if (status === "Diproses") {
    return '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-brandOrangeDark text-[10px] font-extrabold">Diproses</span>';
  }
  return '<span class="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-extrabold">Pending</span>';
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

function showBanner(msg, type = "error") {
  const el = document.getElementById("warga-alert");
  if (!el) return;
  el.textContent = msg;
  el.className =
    "p-3 rounded-2xl text-xs font-semibold leading-relaxed " +
    (type === "success"
      ? "bg-emerald-50 text-brandGreenDark border border-emerald-200"
      : "bg-rose-50 text-rose-700 border border-rose-200");
}

function clearBanner() {
  const el = document.getElementById("warga-alert");
  if (!el) return;
  el.className = "hidden";
  el.textContent = "";
}

export function switchTab(tabName) {
  if (!tabName) return;

  document
    .querySelectorAll(".tab-view")
    .forEach((sec) => sec.classList.add("hidden"));

  document.getElementById(`tab-${tabName}`)?.classList.remove("hidden");

  document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
    const aktif = btn.dataset.nav === tabName;
    btn.classList.toggle("text-brandGreen", aktif);
    btn.classList.toggle("text-slate-400", !aktif);
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderWilayahSelect() {
  const wilayahSelect = document.getElementById("wilayahSelect");
  if (!wilayahSelect || listWilayah.length === 0) return;

  wilayahSelect.innerHTML = listWilayah
    .map(
      (w) =>
        `<option value="${escapeHtml(w.id)}">${escapeHtml(w.nama_wilayah)}</option>`,
    )
    .join("");
}

function formatOptionKategori(k) {
  const satuan = k.satuan || "kg";
  const tarif = getTarifEfektif(k);
  const skema = getSkemaKategori(k);

  if (skema === "gratis") {
    return `<option value="${escapeHtml(k.id)}">[Gratis] ${escapeHtml(k.nama_kategori)} — Rp 0</option>`;
  }
  if (skema === "biaya_layanan") {
    return `<option value="${escapeHtml(k.id)}">[Biaya Angkut] ${escapeHtml(k.nama_kategori)} — ${formatRupiah(tarif)} / ${escapeHtml(satuan)}</option>`;
  }
  return `<option value="${escapeHtml(k.id)}">[Nilai Tukar] ${escapeHtml(k.nama_kategori)} — ${formatRupiah(tarif)} / ${escapeHtml(satuan)}</option>`;
}

function renderKategoriSelect() {
  const kategoriSelect = document.getElementById("kategoriLaporan");
  if (!kategoriSelect) return;

  const nilaiTukarList = listKategori.filter(
    (k) => getSkemaKategori(k) === "nilai_tukar",
  );
  const biayaLayananList = listKategori.filter(
    (k) => getSkemaKategori(k) === "biaya_layanan",
  );
  const gratisList = listKategori.filter(
    (k) => getSkemaKategori(k) === "gratis",
  );

  let html = `<option value="" disabled selected>Pilih Kategori Sampah</option>`;

  if (nilaiTukarList.length > 0) {
    html += `<optgroup label="Nilai Tukar (Warga Menerima)">${nilaiTukarList.map(formatOptionKategori).join("")}</optgroup>`;
  }
  if (biayaLayananList.length > 0) {
    html += `<optgroup label="Biaya Layanan (Warga Bayar di Tempat)">${biayaLayananList.map(formatOptionKategori).join("")}</optgroup>`;
  }
  if (gratisList.length > 0) {
    html += `<optgroup label="Sampah Liar / Gratis (Rp 0)">${gratisList.map(formatOptionKategori).join("")}</optgroup>`;
  } else {
    html += `<optgroup label="Sampah Liar / Gratis (Rp 0)"><option value="${FALLBACK_LIAR_VALUE}">[Gratis] Sampah Liar / Campuran — Rp 0</option></optgroup>`;
  }

  kategoriSelect.innerHTML = html;
}

function perbaruiRingkasanSkemaForm(katTerpilih) {
  const beratInput = document.getElementById("estimasiBeratJemput");
  const satuanLabel = document.getElementById("labelSatuanJemput");
  const badgeTarif = document.getElementById("badgeTarifKategori");
  const badgeEstimasiBayar = document.getElementById(
    "badgeEstimasiBayarTempat",
  );
  const judulEstimasiEl = document.getElementById("judulEstimasiTransaksi");
  const ketEstimasiEl = document.getElementById("ketEstimasiTransaksi");

  const skema = getSkemaKategori(katTerpilih);
  const satuan = katTerpilih?.satuan || "kg";
  const tarif = katTerpilih ? getTarifEfektif(katTerpilih) : 0;
  const beratVal = Math.max(0, Number(beratInput?.value || 0));
  const totalNominal = formatRupiah(Math.round(tarif * beratVal));

  if (satuanLabel) satuanLabel.textContent = satuan;
  if (badgeTarif) {
    badgeTarif.textContent =
      tarif > 0 ? `${formatRupiah(tarif)} / ${satuan}` : "Rp 0";
  }

  if (skema === "biaya_layanan") {
    if (judulEstimasiEl) {
      judulEstimasiEl.textContent = "Estimasi Biaya Layanan (Bayar di Tempat)";
    }
    if (ketEstimasiEl) {
      ketEstimasiEl.textContent =
        "Dibayarkan warga ke petugas saat penjemputan";
    }
    if (badgeEstimasiBayar) {
      badgeEstimasiBayar.textContent = totalNominal;
      badgeEstimasiBayar.className =
        "text-sm font-extrabold text-brandOrangeDark";
    }
  } else {
    if (judulEstimasiEl) {
      judulEstimasiEl.textContent = "Estimasi Nilai Tukar (Diterima Warga)";
    }
    if (ketEstimasiEl) {
      ketEstimasiEl.textContent =
        "Perkiraan nilai tukar sampah saat penimbangan/penjemputan";
    }
    if (badgeEstimasiBayar) {
      badgeEstimasiBayar.textContent = totalNominal;
      badgeEstimasiBayar.className = "text-sm font-extrabold text-brandGreen";
    }
  }
}

export function sinkronkanKategoriDenganLayanan() {
  const jenisSelect = document.getElementById("jenisLayanan");
  const kategoriSelect = document.getElementById("kategoriLaporan");
  const infoBox = document.getElementById("infoSampahLiar");
  const boxJadwal = document.getElementById("boxJadwalPenjemputan");
  const jadwalTanggal = document.getElementById("jadwalTanggal");
  const beratInput = document.getElementById("estimasiBeratJemput");
  const infoHarga = document.getElementById("infoHargaLayanan");
  const badgeTarif = document.getElementById("badgeTarifKategori");
  const badgeEstimasiBayar = document.getElementById(
    "badgeEstimasiBayarTempat",
  );

  if (!jenisSelect || !kategoriSelect) return;

  const jenis = jenisSelect.value;
  const isLiar = jenis === "Sampah Liar";

  if (isLiar) {
    const katLiar = listKategori.find((k) => isKategoriSampahLiar(k));
    kategoriSelect.value = katLiar ? String(katLiar.id) : FALLBACK_LIAR_VALUE;
    infoBox?.classList.remove("hidden");
    boxJadwal?.classList.add("hidden");
    if (jadwalTanggal) jadwalTanggal.required = false;
    if (beratInput) beratInput.required = false;
    infoHarga?.classList.add("hidden");
    if (badgeTarif) badgeTarif.textContent = "Rp 0 (Gratis)";
    if (badgeEstimasiBayar) badgeEstimasiBayar.textContent = "Rp 0 (Gratis)";
  } else {
    if (kategoriSelect.value === FALLBACK_LIAR_VALUE) {
      kategoriSelect.value = "";
    }
    infoBox?.classList.add("hidden");
    boxJadwal?.classList.remove("hidden");
    if (jadwalTanggal) jadwalTanggal.required = true;
    if (beratInput) beratInput.required = true;
    infoHarga?.classList.remove("hidden");

    const katTerpilih = listKategori.find(
      (k) => String(k.id) === String(kategoriSelect.value),
    );
    perbaruiRingkasanSkemaForm(katTerpilih);
  }
}

function renderEdukasiCards() {
  const edukasiContainer = document.getElementById("edukasiCardsContainer");
  if (!edukasiContainer || listKategori.length === 0) return;

  edukasiContainer.innerHTML = listKategori
    .map((k, idx) => {
      const satuan = k.satuan || "kg";
      const tarif = getTarifEfektif(k);
      const skema = getSkemaKategori(k);

      const skemaLabel =
        skema === "gratis"
          ? "Gratis • Rp 0"
          : skema === "biaya_layanan"
            ? `Biaya Angkut • ${formatRupiah(tarif)}/${escapeHtml(satuan)}`
            : `Nilai Tukar • ${formatRupiah(tarif)}/${escapeHtml(satuan)}`;

      const skemaColor =
        skema === "biaya_layanan" ? "text-brandOrangeDark" : "text-brandGreen";

      return `
        <div class="min-w-[220px] bg-white p-3.5 rounded-2xl border border-emerald-100 shadow-sm space-y-1.5">
          <div class="flex items-center justify-between gap-1">
            <span class="px-2 py-0.5 rounded-full bg-emerald-50 text-brandGreen text-[10px] font-bold">${escapeHtml(k.jenis_limbah)}</span>
            <span class="text-[10px] font-extrabold ${skemaColor}">${skemaLabel}</span>
          </div>
          <p class="text-xs font-extrabold text-brandCharcoal">${idx + 1}. ${escapeHtml(k.nama_kategori)}</p>
          <p class="text-[11px] text-slate-500 leading-relaxed">
            ${escapeHtml(k.panduan_pemilahan || "Pisahkan sampah sesuai jenisnya agar mudah diangkut petugas.")}
          </p>
        </div>`;
    })
    .join("");

  if (typeof window.hiasPanduanSlideshow === "function") {
    window.hiasPanduanSlideshow();
  }
}

function renderKalkulatorKategori() {
  const calcButtons = document.getElementById("calcCategoryButtons");
  if (!calcButtons) return;

  const katTransaksi = listKategori.filter(
    (k) => getSkemaKategori(k) !== "gratis" && getTarifEfektif(k) > 0,
  );
  if (katTransaksi.length === 0) return;

  calcButtons.className = "grid grid-cols-2 gap-2";
  selectedTarif = getTarifEfektif(katTransaksi[0]);
  selectedSatuan = katTransaksi[0].satuan || "kg";
  selectedSkema = getSkemaKategori(katTransaksi[0]);

  calcButtons.innerHTML = katTransaksi
    .map((k, idx) => {
      const aktif = idx === 0;
      const satuan = k.satuan || "kg";
      const tarif = getTarifEfektif(k);
      const skema = getSkemaKategori(k);
      const tagSkema =
        skema === "biaya_layanan" ? "Biaya Angkut" : "Nilai Tukar";
      const iconCfg = getIconConfigKategori(k.nama_kategori, k.jenis_limbah);

      return `
        <button
          type="button"
          data-tarif="${tarif}"
          data-satuan="${escapeHtml(satuan)}"
          data-skema="${escapeHtml(skema)}"
          class="m-cat-btn p-2.5 rounded-2xl text-left transition flex items-start gap-2 ${
            aktif
              ? "border-2 border-brandGreen bg-emerald-50/60"
              : "border border-slate-200 bg-white"
          }"
        >
          <span class="cat-lucide-box w-8 h-8 rounded-xl ${iconCfg.color} flex items-center justify-center shrink-0 mt-0.5">
            <i data-lucide="${iconCfg.icon}" class="w-4 h-4"></i>
          </span>
          <span class="min-w-0 flex-1 block">
            <span class="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-[9px] font-bold text-slate-600 mb-0.5">${tagSkema}</span>
            <span class="block text-[11px] font-extrabold text-brandCharcoal leading-tight truncate">${escapeHtml(k.nama_kategori)}</span>
            <span class="block text-[10px] font-semibold text-brandOrangeDark mt-0.5">${formatRupiah(tarif)} / ${escapeHtml(satuan)}</span>
          </span>
        </button>`;
    })
    .join("");

  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }

  const buttons = calcButtons.querySelectorAll(".m-cat-btn");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedTarif = Number(btn.dataset.tarif || 0);
      selectedSatuan = btn.dataset.satuan || "kg";
      selectedSkema = btn.dataset.skema || "nilai_tukar";

      buttons.forEach((b) => {
        b.classList.remove("border-2", "border-brandGreen", "bg-emerald-50/60");
        b.classList.add("border", "border-slate-200", "bg-white");
      });

      btn.classList.remove("border", "border-slate-200", "bg-white");
      btn.classList.add("border-2", "border-brandGreen", "bg-emerald-50/60");
      updateMobileCalc();
    });
  });

  updateMobileCalc();
}

async function muatMasterData() {
  const [
    { data: wilayahData, error: wilayahErr },
    { data: kategoriData, error: kategoriErr },
  ] = await Promise.all([
    supabase
      .from("wilayah")
      .select("id, nama_wilayah, kecamatan")
      .eq("aktif", true)
      .order("nama_wilayah", { ascending: true }),
    supabase
      .from("kategori_sampah")
      .select(
        "id, nama_kategori, jenis_limbah, estimasi_tarif_per_kg, satuan, panduan_pemilahan",
      )
      .eq("aktif", true)
      .order("id", { ascending: true }),
  ]);

  if (wilayahErr) {
    console.error("Gagal memuat master wilayah:", wilayahErr.message);
  }
  if (kategoriErr) {
    console.error("Gagal memuat master kategori sampah:", kategoriErr.message);
  }

  listWilayah = wilayahData || [];
  listKategori = kategoriData || [];

  renderWilayahSelect();
  renderKategoriSelect();
  renderEdukasiCards();
  renderKalkulatorKategori();
  sinkronkanKategoriDenganLayanan();
}

export function updateMobileCalc() {
  const rangeEl = document.getElementById("mobileWeightRange");
  const jumlah = Math.max(0, Number(rangeEl?.value || 5));
  const weightTextEl = document.getElementById("mobileWeightText");
  const badge = document.getElementById("mobileWeightBadge");
  const res = document.getElementById("mobileEstResult");
  const labelSatuan = formatSatuanLabel(selectedSatuan);
  const teksBerat = `${jumlah} ${labelSatuan}`;

  if (weightTextEl) {
    weightTextEl.textContent = teksBerat;
  } else if (badge) {
    badge.textContent = teksBerat;
  }

  if (res) {
    const nominal = formatRupiah(jumlah * selectedTarif);
    res.textContent =
      selectedSkema === "biaya_layanan"
        ? `${nominal} (Biaya)`
        : `${nominal} (Tukaran)`;
  }
}

async function muatLaporanSaya() {
  if (!activeUser) return;

  const { data, error } = await supabase
    .from("laporan_sampah")
    .select("*")
    .eq("pelapor_id", activeUser.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Gagal memuat laporan warga:", error.message);
    showBanner("Gagal memuat daftar laporan: " + error.message, "error");
    return;
  }

  daftarLaporanSaya = data || [];
  renderStatistikSaya();
  renderDaftarTiketSaya();
}

function renderStatistikSaya() {
  const totalEl = document.getElementById("statTotal");
  const prosesEl = document.getElementById("statProses");
  const selesaiEl = document.getElementById("statSelesai");

  if (totalEl) totalEl.textContent = String(daftarLaporanSaya.length);
  if (prosesEl) {
    prosesEl.textContent = String(
      daftarLaporanSaya.filter((i) => i.status === "Diproses").length,
    );
  }
  if (selesaiEl) {
    selesaiEl.textContent = String(
      daftarLaporanSaya.filter((i) => i.status === "Selesai").length,
    );
  }
}

function renderDaftarTiketSaya() {
  const container = document.getElementById("daftarTiketList");
  if (!container) return;

  if (daftarLaporanSaya.length === 0) {
    container.innerHTML = `
      <div class="bg-white p-4 rounded-2xl border border-slate-200/80 text-center space-y-2">
        <p class="text-xs font-bold text-slate-600">Belum ada laporan sampah yang dikirim.</p>
        <button type="button" id="btn-empty-lapor" class="px-4 py-2 rounded-xl bg-brandGreen text-white text-xs font-bold">
          Buat Laporan Pertama
        </button>
      </div>`;
    document
      .getElementById("btn-empty-lapor")
      ?.addEventListener("click", () => switchTab("lapor"));
    return;
  }

  container.innerHTML = daftarLaporanSaya
    .map(
      (item) => `
      <div data-tiket="${escapeHtml(item.nomor_tiket)}" class="tiket-card-item bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-sm cursor-pointer active:scale-[0.99] transition">
        <div class="flex items-center justify-between mb-1">
          <span class="text-xs font-extrabold text-brandGreen">${escapeHtml(item.nomor_tiket)}</span>
          ${badgeStatusHtml(item.status)}
        </div>
        <p class="text-xs font-bold text-brandCharcoal">${escapeHtml(item.kategori_nama)} &bull; ${escapeHtml(item.wilayah_nama)}</p>
        <p class="text-[11px] text-slate-500 truncate mt-0.5">${escapeHtml(item.alamat_lokasi)}</p>
        <p class="text-[10px] text-slate-400 mt-1">${formatTanggal(item.created_at)}</p>
      </div>`,
    )
    .join("");

  container.querySelectorAll(".tiket-card-item").forEach((card) => {
    card.addEventListener("click", () => {
      const kode = card.dataset.tiket || "";
      const field = document.getElementById("searchTicketField");
      if (field) field.value = kode;
      cariTiketByKode(kode);
    });
  });
}

export async function cariTiketByKode(kodeRaw) {
  const kode = String(
    kodeRaw ?? document.getElementById("searchTicketField")?.value ?? "",
  )
    .trim()
    .toUpperCase();

  const box = document.getElementById("hasilCariTiket");
  if (!box) return;

  if (!kode) {
    box.innerHTML = "";
    return;
  }

  box.innerHTML = `<p class="text-xs text-slate-500 py-2">Mencari tiket ${escapeHtml(kode)}...</p>`;

  const { data: laporan, error } = await supabase
    .from("laporan_sampah")
    .select("*")
    .eq("nomor_tiket", kode)
    .maybeSingle();

  if (error || !laporan) {
    box.innerHTML = `
      <div class="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
        Nomor tiket <strong>${escapeHtml(kode)}</strong> tidak ditemukan.
      </div>`;
    return;
  }

  const { data: riwayatList, error: riwayatErr } = await supabase
    .from("riwayat_penanganan")
    .select("status_baru, catatan_tindakan, petugas_nama, created_at")
    .eq("laporan_id", laporan.id)
    .order("created_at", { ascending: true });

  if (riwayatErr) {
    console.error("Gagal memuat riwayat penanganan:", riwayatErr.message);
  }

  const fotoHtml = laporan.foto_url
    ? `<img src="${escapeHtml(laporan.foto_url)}" alt="Foto bukti sampah" class="w-full h-36 object-cover rounded-xl border border-emerald-200/80 mt-2" />`
    : "";

  const riwayatHtml =
    riwayatList && riwayatList.length > 0
      ? riwayatList
          .map(
            (r) => `
            <li class="leading-relaxed">
              <strong>[${escapeHtml(r.status_baru)}]</strong> ${escapeHtml(r.catatan_tindakan)}
              <span class="block text-[10px] text-slate-400">${escapeHtml(r.petugas_nama)} &bull; ${formatTanggal(r.created_at)}</span>
            </li>`,
          )
          .join("")
      : "<li>Laporan tercatat di sistem.</li>";

  box.innerHTML = `
    <div class="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2 mt-2">
      <div class="flex items-center justify-between">
        <span class="text-xs font-extrabold text-brandCharcoal">${escapeHtml(laporan.nomor_tiket)}</span>
        ${badgeStatusHtml(laporan.status)}
      </div>
      <p class="text-xs text-slate-700"><strong>Pelapor:</strong> ${escapeHtml(laporan.nama_pelapor)} (${escapeHtml(laporan.wilayah_nama)})</p>
      <p class="text-xs text-slate-700"><strong>Kategori:</strong> ${escapeHtml(laporan.kategori_nama)} &bull; ${escapeHtml(laporan.jenis_layanan)}</p>
      <p class="text-xs text-slate-700"><strong>Lokasi:</strong> ${escapeHtml(laporan.alamat_lokasi)}</p>
      ${laporan.catatan ? `<p class="text-xs text-slate-700"><strong>Catatan / Jadwal:</strong> ${escapeHtml(laporan.catatan)}</p>` : ""}
      ${fotoHtml}
      <div class="pt-2 border-t border-emerald-200/70">
        <p class="text-[11px] font-bold text-brandGreen mb-1">Riwayat Penanganan:</p>
        <ul class="space-y-1.5 text-[11px] text-slate-600 list-disc pl-4">
          ${riwayatHtml}
        </ul>
      </div>
    </div>`;
}

async function uploadFotoBukti(file) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error("Format foto harus JPG, PNG, atau WEBP.");
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error("Ukuran foto maksimal 5 MB.");
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const filePath = `${activeUser.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET_BUKTI)
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false,
    });

  if (uploadError) {
    throw new Error("Gagal mengunggah foto bukti: " + uploadError.message);
  }

  const { data: pubData } = supabase.storage
    .from(STORAGE_BUCKET_BUKTI)
    .getPublicUrl(filePath);

  return pubData?.publicUrl || null;
}

function resetFormLaporan() {
  document.getElementById("laporanForm")?.reset();
  const jadwalTanggalEl = document.getElementById("jadwalTanggal");
  if (jadwalTanggalEl) {
    jadwalTanggalEl.value = new Date().toISOString().split("T")[0];
  }
  const beratEl = document.getElementById("estimasiBeratJemput");
  if (beratEl) {
    beratEl.value = "3";
  }
  isiDataProfilKeForm();
  sinkronkanKategoriDenganLayanan();
  document.getElementById("fotoPreview")?.classList.add("hidden");
  const lbl = document.getElementById("fotoLabel");
  if (lbl) lbl.textContent = "Ketuk untuk ambil atau pilih foto bukti";
}

function susunCatatanDenganJadwal(jenisLayanan, catatanRaw, kategoriObj) {
  const cleanCatatan = String(catatanRaw || "").trim();
  if (cleanCatatan.includes("[Jadwal Jemput:")) {
    return cleanCatatan;
  }
  if (jenisLayanan !== "Angkut Terjadwal") {
    return cleanCatatan || null;
  }

  const tgl = document.getElementById("jadwalTanggal")?.value || "";
  const sesi = document.getElementById("jadwalSesi")?.value || "";
  const beratVal = Math.max(
    0,
    Number(document.getElementById("estimasiBeratJemput")?.value || 0),
  );
  const satuan = kategoriObj?.satuan || "kg";
  const tarif = kategoriObj ? getTarifEfektif(kategoriObj) : 0;
  const skema = getSkemaKategori(kategoriObj);
  const totalNominal = formatRupiah(Math.round(tarif * beratVal));

  const labelSkema =
    skema === "biaya_layanan"
      ? `Biaya Layanan (Bayar di Tempat): ${totalNominal}`
      : `Nilai Tukar (Diterima Warga): ${totalNominal}`;

  const ringkasanTag = tgl
    ? `[Jadwal Jemput: ${tgl}${sesi ? ` | ${sesi}` : ""} | Estimasi Berat: ${beratVal} ${satuan} | ${labelSkema}]`
    : "";

  if (!ringkasanTag) return cleanCatatan || null;
  return cleanCatatan ? `${ringkasanTag} ${cleanCatatan}` : ringkasanTag;
}

async function handleSubmitLaporan(e) {
  e.preventDefault();
  clearBanner();

  const btnSubmit = document.getElementById("btnSubmitLaporan");
  const namaPelapor =
    document.getElementById("pelaporNama")?.value.trim() || "";
  const noHpPelapor = document.getElementById("pelaporHp")?.value.trim() || "";
  const wilayahId = Number(
    document.getElementById("wilayahSelect")?.value || 0,
  );
  const kategoriRawVal =
    document.getElementById("kategoriLaporan")?.value || "";
  const kategoriId = Number(kategoriRawVal || 0);
  const isFallbackLiar = kategoriRawVal === FALLBACK_LIAR_VALUE;
  const jenisLayanan =
    document.getElementById("jenisLayanan")?.value || "Angkut Terjadwal";
  const jadwalTanggal =
    document.getElementById("jadwalTanggal")?.value.trim() || "";
  const estimasiBerat = Number(
    document.getElementById("estimasiBeratJemput")?.value || 0,
  );
  const alamatLokasi =
    document.getElementById("alamatLokasi")?.value.trim() || "";
  const catatanRaw = document.getElementById("catatanLaporan")?.value || "";
  const fileInput = document.getElementById("fotoBukti");
  const file = fileInput?.files?.[0];

  if (
    !namaPelapor ||
    !noHpPelapor ||
    (!kategoriId && !isFallbackLiar) ||
    !alamatLokasi ||
    !file
  ) {
    showBanner(
      "Pilih kategori sampah, lengkapi semua kolom wajib, dan unggah foto bukti.",
      "error",
    );
    return;
  }

  if (jenisLayanan === "Angkut Terjadwal" && !jadwalTanggal) {
    showBanner(
      "Tanggal jadwal penjemputan wajib diisi untuk layanan Angkut Terjadwal.",
      "error",
    );
    return;
  }

  if (jenisLayanan === "Angkut Terjadwal" && estimasiBerat <= 0) {
    showBanner(
      "Perkiraan berat/jumlah sampah wajib lebih dari 0 untuk layanan Angkut Terjadwal.",
      "error",
    );
    return;
  }

  const wilayahObj = listWilayah.find((w) => Number(w.id) === wilayahId);
  const kategoriObj = isFallbackLiar
    ? null
    : listKategori.find((k) => Number(k.id) === kategoriId);
  const catatanFinal = susunCatatanDenganJadwal(
    jenisLayanan,
    catatanRaw,
    kategoriObj,
  );

  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.textContent = "Mengunggah & Membuat Tiket...";
  }

  try {
    const fotoUrl = await uploadFotoBukti(file);

    const { data: inserted, error: insertError } = await supabase
      .from("laporan_sampah")
      .insert({
        nomor_tiket: "",
        pelapor_id: activeUser.id,
        nama_pelapor: namaPelapor,
        no_hp_pelapor: noHpPelapor,
        wilayah_id: wilayahObj ? wilayahObj.id : null,
        wilayah_nama: wilayahObj ? wilayahObj.nama_wilayah : "Umum",
        kategori_id: kategoriObj ? kategoriObj.id : null,
        kategori_nama: kategoriObj
          ? kategoriObj.nama_kategori
          : "Sampah Liar / Campuran",
        jenis_layanan: jenisLayanan,
        alamat_lokasi: alamatLokasi,
        catatan: catatanFinal,
        foto_url: fotoUrl,
        status: "Pending",
      })
      .select("nomor_tiket")
      .single();

    if (insertError) {
      throw new Error(insertError.message);
    }

    tiketTerakhirDibuat = inserted?.nomor_tiket || "-";
    resetFormLaporan();
    await muatLaporanSaya();

    const codeEl = document.getElementById("generatedTicketCode");
    if (codeEl) codeEl.textContent = tiketTerakhirDibuat;

    const modal = document.getElementById("ticketSuccessModal");
    modal?.classList.remove("hidden");
    modal?.classList.add("flex");
  } catch (err) {
    showBanner(
      err?.message || "Terjadi kesalahan saat mengirim laporan.",
      "error",
    );
  } finally {
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.textContent = "Kirim Laporan & Buat Tiket";
    }
  }
}

function isiDataProfilKeForm() {
  const namaInput = document.getElementById("pelaporNama");
  const hpInput = document.getElementById("pelaporHp");
  if (namaInput && activeProfil?.nama_lengkap) {
    namaInput.value = activeProfil.nama_lengkap;
  }
  if (hpInput && activeProfil?.no_hp) {
    hpInput.value = activeProfil.no_hp;
  }
}

function bindEvents() {
  document
    .getElementById("btnLogoutWarga")
    ?.addEventListener("click", () => logoutUser(true));

  document
    .getElementById("laporanForm")
    ?.addEventListener("submit", handleSubmitLaporan);

  document
    .getElementById("jenisLayanan")
    ?.addEventListener("change", sinkronkanKategoriDenganLayanan);

  document
    .getElementById("kategoriLaporan")
    ?.addEventListener("change", sinkronkanKategoriDenganLayanan);

  document
    .getElementById("estimasiBeratJemput")
    ?.addEventListener("input", sinkronkanKategoriDenganLayanan);

  document
    .getElementById("mobileWeightRange")
    ?.addEventListener("input", updateMobileCalc);

  document
    .getElementById("headerTrackForm")
    ?.addEventListener("submit", (e) => {
      e.preventDefault();
      const val =
        document.getElementById("headerTicketInput")?.value.trim() || "";
      switchTab("tiket");
      if (val) {
        const field = document.getElementById("searchTicketField");
        if (field) field.value = val;
        cariTiketByKode(val);
      }
    });

  document
    .getElementById("btnCariTiket")
    ?.addEventListener("click", () => cariTiketByKode());

  document
    .getElementById("btnCloseTicketModal")
    ?.addEventListener("click", () => {
      const modal = document.getElementById("ticketSuccessModal");
      modal?.classList.add("hidden");
      modal?.classList.remove("flex");
      switchTab("tiket");
      if (tiketTerakhirDibuat) {
        const field = document.getElementById("searchTicketField");
        if (field) field.value = tiketTerakhirDibuat;
        cariTiketByKode(tiketTerakhirDibuat);
      }
    });

  document.getElementById("fotoBukti")?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    const preview = document.getElementById("fotoPreview");
    const label = document.getElementById("fotoLabel");
    if (!file) return;

    if (file.size > MAX_FILE_SIZE_BYTES) {
      alert("Ukuran foto maksimal 5 MB.");
      event.target.value = "";
      return;
    }

    if (label) label.textContent = file.name;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (preview) {
        preview.src = ev.target?.result || "";
        preview.classList.remove("hidden");
      }
    };
    reader.readAsDataURL(file);
  });

  document.querySelectorAll("[data-go-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.goTab));
  });

  document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.nav));
  });
}

export async function initDashboardWarga() {
  const authInfo = await requireAuth({
    allowedRoles: [ROLES.WARGA],
    fromSubfolder: true,
  });
  if (!authInfo) return;

  activeUser = authInfo.user;
  activeProfil = authInfo.profil;

  const namaHeader = document.getElementById("headerUserName");
  if (namaHeader) {
    namaHeader.textContent = activeProfil?.nama_lengkap || "Warga SampahKu";
  }

  isiDataProfilKeForm();
  await Promise.all([muatMasterData(), muatLaporanSaya()]);
  bindEvents();
}

if (typeof window !== "undefined") {
  window.SampahKuWarga = {
    switchTab,
    updateMobileCalc,
    cariTiketByKode,
    sinkronkanKategoriDenganLayanan,
  };
}
