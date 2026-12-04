# Fase 04.5 · Jambangan Trace

## Dasar desain dan batas observasi

Inflight dipakai sebagai rujukan hierarki editorial, presentasi produk dalam konteks, dan ritme bento. Saaspo mendokumentasikan penggunaan Inter Variable dan mengategorikan presentasinya sebagai bento, interaktif, dan memakai animasi gulir. Inspeksi DOM/CSS dan pengukuran gerak referensi di browser belum tersedia. Pilihan warna, tipografi, geometri jalur, easing, dan permukaan produk ini merupakan desain Jambangan Trace. [Inflight](https://inflight.co/) · [Saaspo](https://www.saaspo.com/pages/inflight-landing-page)

Audit kode baseline menunjukkan delapan kartu KPI berbentuk sama, pita massa tunggal, header lot yang digambar ulang saat berpindah panel, serta formulir masuk terbelah dengan ilustrasi berupa daftar tahap. Rancangan baru memberi area masuk satu komposisi gelap dengan SVG alur asli, menempatkan waktu laporan dan tiga indikator utama di depan, dan memindahkan basis indikator ke drawer yang dapat dibuka keyboard.

## Perubahan yang tersedia

| Area | Implementasi |
|---|---|
| Fondasi visual | Token semantik di `static/trace/tokens.css`. CSS identitas, entrance, operasi dan gerak dipisahkan. Gunakan Inter Tight/Inter yang tersedia lokal dengan fallback sistem. |
| Masuk | Komposisi editorial dengan SVG asli dan formulir akun privat. `templates/workspace.html` tetap memakai autentikasi server. |
| Ringkasan | Peta tahap dengan inspeksi lokal. Catatan masuk eksternal dan fraksi dipisahkan dari tahapan hilir. Ketebalan jalur tidak menyatakan massa. A/B/F diprioritaskan. Seluruh A–H tetap membuka basis, satuan, cakupan dan cutoff. |
| Perlu perhatian | Penanda dari rekaman kohor terhadap cutoff dalam snapshot laporan. Termasuk selisih, draf mutu, permohonan rilis terbuka, penerimaan dan verifikasi tertunda. Dashboard menandai lot pada halaman saat ini. |
| Lot | Identitas, tab yang tetap, visual neraca berskala, penanda asal, serta drawer kejadian dari proyeksi server yang berizin. Kronologi tekstual tersedia. Aksi penting tetap melalui endpoint dan kontrol server. |
| Demo | `scripts/export_demo.py` mengemas ulang baseline HTML yang tersimpan dengan CSS, SVG dan visualisasi yang sama. Demo memiliki peran simulasi dan memakai fixture saja. |
| Cakupan | Jalur transaksi, izin peran, akses bukti, idempotensi, cutoff, serta formula A–H mengikuti baseline. Server menambah penanda baca pada rekap. Tidak ada migrasi baru. |

## Bukti verifikasi

- Suite unit independen `.venv/bin/python -m unittest tests.test_values -v` lulus 3 dari 3. Sintaks Python dan modul JavaScript lulus.
- `node scripts/test_redesign.cjs <demo.html>` lulus. Uji menjalankan JavaScript standalone pada DOM pengganti untuk markup layar utama, 8 nilai KPI, 8 tombol basis, pemilihan tahap, keadaan neraca, serta escaping drawer. Ini tidak mengukur tata letak aktual, performa, fokus browser atau ukuran viewport.
- Percobaan Chrome headless pada referensi keluar dengan Crashpad “Permission denied (1100)”. Chrome dan Safari melalui LaunchServices gagal dengan `kLSNoExecutableErr`. Pencil tidak tersambung. Pengambilan layar sistem gagal. Pengamatan animasi, DevTools, foto sebelum/sesudah, uji 360 px, dan rekaman layar belum tersedia.
- Python 3.12 tersedia. `uv pip sync` berhenti karena resolusi DNS PyPI. PostgreSQL 17 masih belum tersedia di PATH. Percobaan Django berhenti dengan `ModuleNotFoundError: No module named 'django'`, dan port lokal menolak koneksi. Suite PostgreSQL, uji interaksi browser dan validasi end-to-end tetap terbuka.
- Baseline tersimpan di `f3f0e44`. Branch lokal `feature/inflight-inspired-redesign` tersedia. Repositori tidak memiliki remote yang dikonfigurasi sehingga tidak ada push.

## Menjalankan dan meninjau

[Runbook lokal](../README.md) menjelaskan pemasangan wheel terkunci, klaster PostgreSQL, migrasi, seed, akun dan startup. Setelah runtime tersedia, gunakan `scripts/browser_qa.cjs` untuk cek tangkapan layar aktual pada 1440×900, 1920×1080, 768×1024, 390×844, dan 360×800. Ulangi dengan baseline pada worktree terpisah bila memerlukan pembanding sebelum/sesudah. Jalankan pengujian keyboard, reduced motion, konfirmasi dialog, 409 dan aksi operasional pada layanan yang benar-benar berjalan sebelum menyatakan siap demo fungsional.
