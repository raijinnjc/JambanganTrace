# Jambangan Trace

Demonstrator privat ketertelusuran kompos dengan data sintetis. Alur menghubungkan material, lot, mutu, pelepasan, kirim, terima, klaim pakai dan verifikasi akun lain.

Buka [Jambangan Trace · Simulasi interaktif](demo/Jambangan%20Trace%20-%20Interactive%20Demo.html) untuk demonstrasi offline. Gunakan **Masuk simulasi** untuk memilih alias latihan, lalu jalankan alur TER → OLH → MUT → LEP → DIS → VER A → VER B. Rekaman latihan offline hidup di memori halaman. Ringkasan offline menampilkan kohor historis sintetis.

Aplikasi Django menggunakan akun dan transaksi PostgreSQL dengan URL ruang kerja `/ringkasan/`, `/material/`, `/lot/` dan `/distribusi/`. Peran menentukan ruang kerja dan tindakan yang tersedia. `/masuk/` menangani sesi aplikasi. Bukti katalog berada di luar direktori statis.

## Jelajahi produk

Buka `/` untuk pengantar, `/explore/` untuk pemeriksaan lot baca saja, `/explore/journey/` untuk tur L01, atau `/explore/map/` untuk jejak spasial. Data publik berasal dari fixture terpisah yang hanya memuat catatan sintetis. Ruang kerja memerlukan akun pada `/masuk/` dan proyeksi lokasi per lot menggunakan peran serta batas waktu pelaporan.

Peta dapat digunakan luring. Batas Kota Surabaya diambil dari [snapshot geoBoundaries ADM2](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/IDN/ADM2/geoBoundaries-IDN-ADM2_simplified.geojson), tahun data 2020, bersumber dari BPS, WFP, dan OCHA ROAP dengan lisensi [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). Geometri disalin dari fitur Kota Surabaya dengan ID `22746128B68603538827891`. Label Jambangan memakai [titik referensi OpenStreetMap](https://www.openstreetmap.org/node/5565100279). Titik operasi berasal dari alias demonstrasi yang diberi posisi fiktif. Lokasi lain dapat diperiksa melalui daftar. Riwayat tanggal pada demo publik berasal dari fixture Januari 2026. Peta ruang kerja mengikuti batas data dan peran yang dipakai pada laporan.

Gunakan `node scripts/browser_experience.cjs` untuk uji perjalanan pengunjung. Set `JT_QA_LOCAL_BASE` untuk menyertakan halaman Django dan `JT_PLAYWRIGHT_MODULE` bila Playwright dipasang di luar repositori. Tangkapan layar dibuat di `.runtime/experience-qa/`.

## Menjalankan secara lokal setelah prasyarat tersedia

1. Gunakan CPython 3.12 di virtual environment proyek. Instal wheel sesuai lockfile macOS arm64. Sediakan PostgreSQL 17 melalui instalasi lokal yang berwenang. Versi yang dipatok meliputi Django 5.2.20, DRF 3.17.1 dan psycopg 3.3.9. [Django LTS](https://www.djangoproject.com/download/) · [PostgreSQL 17 untuk Homebrew](https://formulae.brew.sh/formula/postgresql@17)
2. Inisialisasi klaster khusus proyek dan migrasikan basis data yang akan digunakan. Skrip memakai loopback dan port PostgreSQL 55417. Konfigurasi rahasia ditulis di `.runtime/` dengan izin lokal. Role migrasi dan runtime dipisah.
3. Muat skenario sintetis. Operator memasukkan kata sandi unik minimal 16 karakter untuk setiap alias melalui prompt tersembunyi. Kredensial dapat juga disediakan lewat `JT_PASSWORD_ADM`, `JT_PASSWORD_TER`, `JT_PASSWORD_OLH`, `JT_PASSWORD_MUT`, `JT_PASSWORD_LEP`, `JT_PASSWORD_DIS`, `JT_PASSWORD_VER_A` dan `JT_PASSWORD_VER_B` melalui konfigurasi privat.

```bash
uv venv --python 3.12
uv pip sync --require-hashes --only-binary :all: requirements-macos-arm64.lock
scripts/init_local_db.sh
set -a
source .runtime/live.owner.env
set +a
.venv/bin/python manage.py migrate
.venv/bin/python manage.py seed_demo live
scripts/run_local.sh live
```

`scripts/run_local.sh` menggunakan role runtime dan hanya bind ke loopback port 8017. Stop dengan Ctrl+C. Untuk menghentikan PostgreSQL proyek setelah server ditutup, gunakan `pg_ctl -D .runtime/postgres17 -m fast stop` dari root repo, dengan PostgreSQL 17 pada PATH. Nilai `JT_PG_BIN` bisa menunjuk direktori bin pilihan. Jangan menjalankan skrip pada klaster atau basis data di luar proyek.

## Skenario historis dan pemulihan

Proses yang sama dapat dijalankan dengan `history.owner.env`, `seed_demo history` dan `run_local.sh history`. Kohor tetap 1 Januari hingga 1 Februari 2026 WIB. Untuk varian D11, gunakan konteks `history_receipt` atau `history_usage` dan jalankan `seed_demo history --variant receipt` atau `--variant usage`, masing-masing pada DB yang namanya cocok. Set cutoff 3 Februari untuk varian dan 1 Februari untuk baseline. Skenario live memiliki masa berlaku berdasarkan waktu server saat seed, sedangkan data sejarah tetap memakai periode PRD. Pada Ringkasan live, pilih kohor yang mencakup tanggal transaksi latihan.

Seed menolak database yang sudah terisi. Pemulihan fixture regresi tersedia melalui `scripts/reset_history.sh history jambangan_history` atau pilihan varian dengan nama eksplisit yang sesuai. Perintah ini menghapus basis data regresi yang dikonfirmasi dan membuat ulang fixture. Hentikan app terlebih dahulu. Skrip tidak memaksa penutupan koneksi dan hanya menerima tiga nama regresi. Jangan jalankan reset jika ada catatan latihan yang perlu disimpan. Katalog dedikasi tiap konteks berada di luar static. Skrip pencabutan bukti untuk latihan live menggunakan operator `manage.py revoke_demo_evidence <kode-aktivitas>` dan tidak menyentuh rekaman historis.

## Pengujian dan troubleshooting

```bash
.venv/bin/python -m unittest tests.test_values -v
set -a
source .runtime/test.env
set +a
.venv/bin/python manage.py check
.venv/bin/python manage.py makemigrations --check --dry-run
.venv/bin/python manage.py test tests -v 2
```

- Uji PostgreSQL membutuhkan klaster khusus milik proyek. Role `jt_test` membuat DB tes Django yang terisolasi. Suite mencakup cek PostgreSQL `pg_stat_activity` untuk membuktikan sesi kedua menunggu lock.
- Untuk visual, jalankan app berfixture historis di loopback, sediakan Node dan Playwright beserta peramban, lalu jalankan `node scripts/browser_qa.cjs` dengan `JT_QA_LOCAL_BASE`, variabel kata sandi akun yang relevan dan `JT_PLAYWRIGHT_MODULE` bila memakai Playwright dari lokasi nonstandar. Hasil potret masuk ke `.runtime/screenshots/`. Pemeriksaan keyboard, zoom, validasi form dan fokus dialog dilengkapi secara interaktif saat browser tersedia.
- Jika PyPI tidak terjangkau, gunakan wheelhouse resmi dan terverifikasi dengan `uv pip sync --no-index --find-links <direktori-wheel> --require-hashes --only-binary :all: requirements-macos-arm64.lock`. Lockfile dirakit dari hash wheel PyPI.
- Jika koneksi PostgreSQL gagal, periksa port 55417, skrip inisialisasi, role dan status klaster di `.runtime/`. Jika kueri API gagal dengan tabel hilang, pastikan migrasi dijalankan pada basis data yang sama dengan konfigurasi aplikasi.
- Jika akses bukti gagal, periksa izin peran, relasi objek, hash dan path pada konfigurasi konteks. Referensi ID bukti saja tidak memberikan akses.
- Jika server tidak start, jalankan `manage.py check` dan pastikan `JT_SECRET_KEY` berasal dari konfigurasi privat. Aplikasi memerlukan PostgreSQL sejak autentikasi.

## Rujukan

PRD v1.0, Log Audit Fase 01.5, Blueprint Fase 02 dan paket UI/UX Fase 03 tersimpan di vault riset. Aplikasi berada di repositori terpisah. Token dan tata visual diambil dari aset Fase 03. Penggunaan nyata pada fasilitas publik dan hasil lingkungan tidak diklaim.

## Verifikasi Concept A

```bash
mkdir -p .runtime
python3 scripts/export_demo.py .runtime/approved.html
python3 scripts/export_interactive.py 'demo/Jambangan Trace - Interactive Demo.html'
node scripts/test_concept_a.cjs .runtime/approved.html
node scripts/test_interactive.cjs 'demo/Jambangan Trace - Interactive Demo.html'
node scripts/browser_interactive.cjs
```

Skrip browser memerlukan Playwright dan Chromium. Atur `JT_PLAYWRIGHT_MODULE` untuk instalasi Playwright di luar repo dan `JT_CHROME_BINARY` untuk Chromium lokal. Bukti tangkapan layar tersimpan di `.runtime/`. Gunakan `scripts/browser_qa.cjs` untuk layar Django berfixture sejarah. Semua kata sandi browser QA harus diambil dari konfigurasi privat yang sama dengan seed. Workflow GitHub menguji PostgreSQL 17 serta kedua rangkaian browser di runner terisolasi.
