# Fase 04 · Hasil pengerjaan dan gerbang verifikasi

## Keputusan

- **OD01 disetujui melalui instruksi Fase 04.** Bukti tercabut menghalangi penetapan mutu/otorisasi baru dan kirim dengan rilis yang ditopangnya. Asesmen dengan bukti tercabut keluar dari C sejak keadaan efektif tersebut dapat terlihat pada cutoff. D memakai putusan historis terakhir. Riwayat, pemakaian yang sudah sah serta jalur terima/pakai atas kiriman lama tetap tunduk pada B06. Pencabutan katalog tidak membuat kontrol keselamatan.
- **OD02.** Repositori terpisah, PostgreSQL 17 sebagai satu-satunya backend yang dikonfigurasi, bind loopback, DB live dan history berbeda. Tidak ada layanan remote. Instalasi dan persiapan basis data belum selesai.
- **OD03.** Implementasi server memberi 30 menit idle, maksimum delapan jam, satu peran per akun, revokasi logout/nonaktif, serta dua akun VER. Belum diuji pada sesi Django.
- Laporan mengambil pagar eksklusif transaksi selama pembacaan seluruh proyeksi. Mutasi bisnis dan perubahan katalog mengambil pagar yang sama secara bersama atau eksklusif sesuai kebutuhan. Beberapa pembacaan SQL dapat berjalan di bawah pagar yang sama tanpa komit bisnis yang relevan menyelip di antaranya. Jalur baca khusus dashboard menghasilkan laporan dan rekap dalam satu respons. Uji PostgreSQL untuk membuktikan perilaku masih terbuka.

## Milestone

| Milestone | Artefak dan keadaan nyata |
|---|---|
| Fondasi | Git dan venv Python 3.12.14 dibuat. Custom account, pengaturan Django, migrasi skema dan penjaga histori, CSRF/sesi, konfigurasi DB, perintah seed dan penyajian bukti ada di source. Instalasi paket dan DB terblokir. |
| Hulu | Service TER dan OLH untuk bahan, induk, penimbangan, alokasi, proses dan rekonsiliasi. Terhubung melalui API dan form. |
| Mutu dan rilis | Profil demo, asesmen, pelepasan efektif, bukti dicabut, hold dan recall. Aturan state dan audit berada di service dan proyeksi server. |
| Hilir | Pengiriman, terima parsial, selisih terminal, klaim independen, reservasi dan dua jenis koreksi. Alur terhubung melalui API. |
| Laporan | Proyeksi data PostgreSQL bagi A–H, cutoff, basis per kohor, rekap, audit dan timeline. Oracle disiapkan sebagai uji integrasi. |
| Integrasi | Layout Fase 03 dan modul JavaScript memanggil endpoint Django. Fixture bukan state frontend. Runtime dan browser belum memverifikasi perilaku atau persistensi. |

## Matriks kesiapan

| Persyaratan | Implementasi / uji tertulis | Klasifikasi |
|---|---|---|
| MR01 | Akun privat dan sesi · AC01, OD03 | Implemented but not tested |
| MR02 | Draf/posting bahan, kelas, asal dan FK induk · AC02–03 | Implemented but not tested |
| MR03 | Banyak alokasi, saldo, transaksi dan lock · AC04–05 | Implemented but not tested |
| MR04 | Hasil kerja, neraca bertanda dan immutability · AC06–07 | Implemented but not tested |
| MR05 | Profil, bukti mutu dan finalisasi manual · AC08–10 | Implemented but not tested |
| MR06 | Pelepasan, alur renewal, tahan/recall · AC09–12, OD01 | Implemented but not tested |
| MR07 | Kirim dengan stok dan idempotensi · AC10–13 | Implemented but not tested |
| MR08 | Terima parsial dan tutup selisih · AC11–14 | Implemented but not tested |
| MR09 | Klaim, bukti unik, dan verifikasi independen · AC15–16 | Implemented but not tested |
| MR10 | Usulan koreksi, keputusan dan histori · AC17–18 | Implemented but not tested |
| MR11 | Timeline dan audit ADM · AC19 | Implemented but not tested |
| MR12 | Dashboard, KPI, filter, snapshot · AC18, AC20–21 | Implemented but not tested |
| MR13 | Katalog tertipe, file privat, bukti tidak aktif · AC22 | Implemented but not tested |
| MR14 | Empat target DB terpisah, seed, reset regresi · AC23 | Blocked |
| MN01 | Paginasi dan pengurutan server · AC24, pembuktian performa belum dilakukan | Implemented but not tested |
| MN02 | CSRF, autentikasi, penguncian login, RBAC, dan otorisasi berkas · AC01, AC19, AC22 | Implemented but not tested |
| MN03 | Layout desktop/mobile, label, status, error dan fokus · AC24. QA visual/keyboarding terbuka | Partially implemented |
| MN04 | Transaksi, lock, idempotensi, versi dan histori · AC05, AC13, AC16, AC18, AC23 | Implemented but not tested |
| MN05 | Fixture fiktif, banner, bukti demo dan batas UI · AC01, AC08, AC22, AC23 | Implemented but not tested |

Klasifikasi mengacu pada keberadaan kode dan cakupan yang dapat diamati di source. Kolom uji menunjukkan ID yang dicakup oleh tes tertulis, bukan kelulusan.

## Bukti eksekusi

| Perintah | Hasil nyata |
|---|---|
| `uv python install 3.12` | Unduhan GitHub gagal pada resolusi DNS. Venv alternatif berhasil dibuat dengan Python 3.12.14 yang sudah tersedia pada runtime lokal. |
| `uv lock --no-python-downloads`, `uv sync --offline --no-python-downloads`, `uv pip sync --require-hashes --only-binary :all: requirements-macos-arm64.lock` | Repositori paket tidak dapat diakses dari terminal dan cache tidak memiliki Django. Lock wheel platform tertentu dibuat memakai hash resmi, pemasangan belum terjadi. |
| `HOMEBREW_NO_AUTO_UPDATE=1 brew install postgresql@17` dan `scripts/init_local_db.sh` | Homebrew gagal membuka lock file di `/opt/homebrew/var/homebrew/locks` dengan “Operation not permitted”. PostgreSQL 17 tidak ditemukan pada PATH, klaster belum dibuat. |
| `.venv/bin/python -m unittest tests.test_values -v` | 3 dijalankan, 3 lulus, 0 gagal, 0 dilewati. Ini mencakup satuan gram, aritmetika oracle dan zona waktu. |
| `.venv/bin/python -m compileall -q config jt tests`, `node --input-type=module --check`, `node --check scripts/browser_qa.cjs`, `bash -n` | Pemeriksaan sintaks lulus untuk file terkait. |
| `.venv/bin/python manage.py check`, `manage.py migrate --plan`, `manage.py test tests` dan `manage.py runserver … --noreload` | Semuanya berhenti pada `ModuleNotFoundError: No module named 'django'`. 28 uji pada suite penerimaan belum dapat dieksekusi. Test runner belum melaporkan pass, fail, atau skip untuk suite tersebut. |
| `curl --noproxy '*' …` loopback port 8017 | Koneksi ditolak. Aplikasi tidak sedang berjalan. |
| Chromium headless dan pengecekan peramban Playwright | Chrome lokal keluar dengan kesalahan Crashpad “Permission denied (1100)”. Binary Playwright Chromium, WebKit dan Firefox tidak tersedia. Skrip potret tersedia, tanpa hasil tangkapan layar aplikasi. |

Massa baseline 415/380/140/90/80/76/60/37 kg dan seri A–G 75,00 / 25,00 / 75,00 / 66,67 / 88,89 / 78,95 / 13,21 persen berasal dari oracle yang ditulis untuk pengujian. H harus menampilkan “Data belum tersedia”. Aritmetika rasio lulus uji unit. Migrasi PostgreSQL, hasil seed, oracle yang benar-benar dihitung dari DB dan persistensi restart belum terverifikasi.

## Urutan setelah blokir teratasi

1. Instal wheel resmi yang dipatok dan pastikan klaster PostgreSQL 17 terisolasi tersedia. Terapkan migrasi kosong dengan role pemilik, cek tidak ada drift model.
2. Seed dan jalankan regresi. Konfirmasi tiga balapan dengan hasil lock wait, OD01, OD03, audit dan unduh bukti dari seluruh peran. Periksa invariant yang berpotensi dipengaruhi beban paralel dan penolakan transaksi melalui API.
3. Jalankan layanan lokal, selesaikan alur persisted melalui seluruh akun, berhentikan/mulai kembali server, jalankan ulang oracle dan varian D11.
4. Uji render 1440/768/360, akses keyboard dan fokus dialog, keadaan 409, 422 dan 401, serta keterbacaan. Skrip browser memotret halaman fixture, dengan walkthrough interaktif terpisah untuk koreksi dan verifikasi. Setelah itu pilih keputusan kesiapan Phase 05.

**Keputusan Fase 04: terblokir pada dependensi dan infrastruktur.** Status FUNCTIONAL MVP IMPLEMENTED menunggu bukti runtime, transaksi dan browser.
