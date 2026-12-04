# Google Apps Script: pendaftaran, Google Sign-In, dan sesi persisten

Frontend menyediakan login Google dan pendaftaran profil pertama kali. Pendaftaran baru harus langsung membuat akun `ACTIVE` dengan role awal `Employee`, membuat sesi login, lalu mengarahkan pengguna ke HDOS tanpa antrean persetujuan admin. Jabatan yang diketik hanya metadata profil dan tidak otomatis memberi role KTT/SPV/Foreman/PM atau Admin. Endpoint GAS wajib mendukung aturan ini; perubahan frontend saja tidak cukup.

## Backend script

Gunakan `gas/Code.gs` pada repository ini sebagai sumber backend GAS. Perubahan di GitHub tidak otomatis mengubah Web App GAS yang saat ini sudah ter-deploy. Jangan hanya mengubah frontend. Endpoint yang dibutuhkan:

- Pendaftaran mandiri melalui password dinonaktifkan. `POST /api/users` hanya dapat dipanggil oleh `Admin CGG` atau `Company Admin` yang terautentikasi; backend membatasi role dan perusahaan yang dapat dikelola.
- `POST /api/auth/google` — memverifikasi ID token Google dan membuat sesi untuk akun yang sudah aktif.
- `POST /api/auth/google/onboard` — memverifikasi ID token Google, menyimpan nama lengkap, kode perusahaan, jabatan, departemen, dan bagian, membuat akun `ACTIVE` ber-role awal `Employee`, lalu mengembalikan `{ pending: false }`. Frontend kemudian login melalui `/api/auth/google`.
- `GET /api/users` — `Admin CGG` melihat seluruh akun; `Company Admin` hanya melihat akun di perusahaannya dan Subkon yang berada di bawah Contractor tersebut.
- `POST /api/users` — `Admin CGG` membuat akun perusahaan dan menunjuk `Company Admin`; `Company Admin` membuat akun pekerja sesuai role yang diizinkan dalam cakupannya.
- `PATCH /api/users/:id` — `Admin CGG` mengelola role, perusahaan, status, dan verifikasi; `Company Admin` hanya dapat menetapkan role operasional, posisi, dan status akun dalam cakupannya. `Company Admin` tidak dapat mengubah perusahaan, menunjuk `Company Admin`, atau memverifikasi role.
- `POST /api/forms` — hanya `Admin CGG` dan `Company Admin` yang dapat menerbitkan formulir; role operasional lain tetap baca-saja untuk pengaturan sistem.
- `POST /api/auth/logout` — menghapus sesi server.

Versi GAS yang diperbarui menyimpan hash SHA-256 bersalt untuk password akun baru, memigrasikan password lama ke hash setelah login berhasil, dan menggunakan Script Properties untuk sesi yang bertahan melewati restart browser sampai logout atau akun dinonaktifkan. Password lama yang tersimpan dalam sheet tidak otomatis dapat dihapus sebelum pemilik memastikan migrasi dan backup aman.

## Konfigurasi Google Sign-In

1. Buat OAuth Client ID tipe **Web application** pada Google Cloud Console.
2. Tambahkan origin aplikasi yang persis, misalnya `https://hsesite.github.io`, ke Authorized JavaScript origins. Jika aplikasi dipasang pada subpath, tetap gunakan origin saja, tanpa path.
3. Simpan Client ID sebagai GitHub Actions repository secret `VITE_GOOGLE_CLIENT_ID`.
4. Pada Apps Script, buka **Project Settings → Script Properties**, lalu buat `GOOGLE_CLIENT_ID` dengan nilai Client ID yang sama.
   Tambahkan juga `HDOS_SPREADSHEET_ID` berisi ID Spreadsheet untuk environment tersebut. ID Spreadsheet tidak disimpan di repository. Pendaftaran kontraktor/Subkon menerima semua domain email yang valid dan terverifikasi Google. Untuk pilihan perusahaan `CGG`, email wajib memakai domain yang secara eksplisit dikonfigurasi pada `CGG_EMAIL_DOMAINS` atau alamat persis pada `CGG_ALLOWED_EMAILS`. Jika properti domain tidak diisi, tidak ada domain yang diizinkan dan hanya email yang masuk allowlist persis yang dapat mendaftar. Identitas perusahaan tetap ditentukan dari pilihan perusahaan aktif di master, bukan dari domain email.
5. Deploy ulang Apps Script sebagai Web App dengan akses sesuai kebijakan perusahaan, lalu pastikan URL deployment sama dengan `VITE_GAS_URL`.
6. Setelah semua Script Properties wajib tersedia dan akses Google Drive telah diotorisasi, jalankan fungsi `prepareBackendAfterVerifiedBackup()` satu kali dari editor Apps Script. Fungsi ini membuat dan memverifikasi salinan penuh sebelum migrasi, menjalankan rekonsiliasi schema non-destruktif, memasang trigger backup harian pukul 02:00 sesuai timezone project, membuat backup pascamigrasi, lalu menghasilkan diagnosis readiness. Fungsi tidak menghapus data operasional dan tidak mengatur domain pendaftaran CGG. Jika proses gagal, hentikan dan periksa Execution Log sebelum mencoba ulang.
7. Jika ingin membersihkan data operasional di Spreadsheet, set Script Property `CONFIRM_CLEAN_START` ke `DELETE_HDOS_OPERATIONAL_DATA`, lalu jalankan fungsi `clearOperationalDataForCleanStart()` secara manual. Fungsi ini mempertahankan sheet `users` dan `audit_logs`; jangan jalankan sebelum backup.
8. Setelah selesai, hapus Script Property konfirmasi jika belum otomatis terhapus, lalu verifikasi semua sheet dan akun.
9. Identifikasi akun administrator melalui email yang kepemilikannya telah diverifikasi secara terpisah oleh perusahaan. Pastikan hanya akun yang secara resmi ditunjuk memiliki role persis `Admin CGG` dan status `ACTIVE`. Jangan menaikkan akun KTT/SPV/Foreman menjadi `Admin CGG` hanya untuk mengatasi kendala akses. Perubahan role administrator harus mendapat persetujuan dan dicatat; jangan mengubah password/hash atau `googleSub` secara manual. Setelah perubahan, logout dan login kembali agar sesi diperbarui. Jangan membagikan akses edit sheet kepada seluruh karyawan.
10. Perbarui sheet `users` dengan kolom `position`, `department`, dan `section` pada kolom L–N. Jalankan fungsi `setup()` setelah backup untuk menambahkan header yang belum ada; fungsi ini tidak boleh dijalankan sebelum memahami perubahan sheet di produksi.
11. Deploy file GAS yang sudah memuat endpoint `/api/auth/google/onboard` sebagai **New version**, lalu salin URL Web App yang benar ke secret `VITE_GAS_URL`. Pastikan Script Property `GOOGLE_CLIENT_ID` sama persis dengan secret GitHub `VITE_GOOGLE_CLIENT_ID`.
12. Jalankan ulang GitHub Actions setelah secret Client ID ditambahkan.


## Diagnosis backend sebelum UAT

Untuk memeriksa konfigurasi tanpa mengubah data:

1. Buka project Apps Script yang terhubung ke Web App HDOS.
2. Pastikan kode `gas/Code.gs` terbaru sudah disalin dan disimpan.
3. Dari dropdown fungsi editor, pilih `diagnoseBackendSetup`, lalu klik **Run**.
4. Berikan izin Google yang diminta hanya kepada administrator yang berwenang.
5. Buka **Execution log** dan periksa objek `HDOS BACKEND DIAGNOSTIC`.

Fungsi ini bersifat **read-only**. Ia tidak membuat sheet, mengubah header, membuat backup, memasang trigger, atau mengubah Script Properties. Hasil diagnosis menampilkan nama sheet yang hilang atau skemanya belum sesuai, serta status akses Spreadsheet, OAuth, kebijakan pendaftaran CGG, folder backup, trigger harian, dan backup sukses terbaru. Fungsi tidak menampilkan ID Spreadsheet/Drive, token, atau daftar domain email.

Tindak lanjut berdasarkan hasil:
- `spreadsheetConfigured=false`: administrator mengisi `HDOS_SPREADSHEET_ID`.
- `spreadsheetAccessible=false`: periksa ID dan izin akses akun pemilik/eksekutor Apps Script.
- `missingSheets` atau `invalidSchemaSheets` tidak kosong: setelah Script Properties dan izin Drive siap, gunakan `prepareBackendAfterVerifiedBackup()` agar backup penuh diverifikasi sebelum `setup()` merekonsiliasi schema.
- `googleOAuthConfigured=false`: isi `GOOGLE_CLIENT_ID` dengan Client ID Web yang sama dengan frontend.
- `cggRegistrationPolicyConfigured=false`: isi `CGG_EMAIL_DOMAINS` atau `CGG_ALLOWED_EMAILS` sesuai domain/alamat resmi yang telah diverifikasi.
- `backupFolderAccessible=false`: periksa `HDOS_BACKUP_FOLDER_ID` dan akses Drive.
- `dailyBackupTriggerInstalled=false`: jalankan `installDailyDatabaseBackupTrigger()` setelah otorisasi Apps Script, atau gunakan workflow `prepareBackendAfterVerifiedBackup()`.
- `recentSuccessfulBackup=false`: jalankan backup terverifikasi setelah schema siap; workflow persiapan membuat backup pascamigrasi dan readiness memerlukan backup sukses dalam 30 jam terakhir.

Setelah tindakan administrator selesai, jalankan diagnosis kembali. Kemudian deploy GAS sebagai **New version** bila kode berubah dan jalankan Live GAS UAT. Jangan menjalankan `setup()` sebelum backup, dan jangan menggunakan fungsi clean-start untuk memperbaiki schema produksi.

## Catatan keamanan dan batas verifikasi

- Google Sign-In hanya menerima token ID yang diverifikasi server terhadap Client ID dan email terverifikasi.
- Profil pertama kali diverifikasi token Google di server, lalu langsung dibuat sebagai `Employee` aktif. Pendaftaran kontraktor/Subkon menerima email Google terverifikasi dari domain apa pun selama kode perusahaan ada di master aktif. Pendaftaran dengan pilihan `CGG` dibatasi ke domain resmi pada `CGG_EMAIL_DOMAINS` (tanpa domain bawaan) atau alamat spesifik pada `CGG_ALLOWED_EMAILS`. Email tidak memberikan hak akses perusahaan atau admin; pengguna tetap memilih perusahaan aktif dari master. Jabatan yang diketik tidak menentukan role aplikasi; Admin CGG menetapkan role KTT/SPV/Foreman/Project Manager secara terpisah.
- Admin CGG menetapkan Company Admin dari Pengaturan. Company Admin membuat akun dan menetapkan role operasional sesuai perusahaan; setiap role tinggi tetap `roleVerified=false` sampai diverifikasi oleh Admin CGG. Backend membatasi daftar akun dan operasi data berdasarkan `companyCode`/`parentCompanyCode`.
- Sesi persisten tetap dapat dicabut dengan logout atau menonaktifkan akun. Lindungi perangkat bersama dan jangan simpan sesi di komputer publik.
- Jangan menjalankan `setup()` atau deployment perubahan autentikasi di produksi sebelum membuat salinan spreadsheet dan menguji dengan akun uji.
- Keberhasilan build frontend tidak berarti deployment GAS telah diperbarui. Uji register, login password, login Google, refresh halaman, logout, penonaktifan akun, dan kontrol role pada deployment nonproduksi terlebih dahulu.

## Model akses akun perusahaan

- **Admin CGG**: mengelola master perusahaan dan menunjuk **Company Admin** untuk perusahaan yang terdaftar. Pendaftaran umum tidak dapat membuat atau memperoleh role Admin.
- **Company Admin**: mengelola akun dan data pada perusahaan sendiri. Jika perusahaan induknya Contractor, cakupan dapat mencakup Subkon yang terdaftar di bawahnya. Company Admin tidak dapat menunjuk Company Admin lain.
- **PJO, SPV HSE, Foreman Safety**: dapat melihat seluruh modul dalam cakupan perusahaan, tetapi tidak dapat membuat, menghapus, atau mengedit data. Mereka hanya dapat menutup PICA.
- **Employee kontraktor/subkon**: pendaftaran mandiri dengan memilih perusahaan aktif. Akun langsung aktif dan hanya dapat melihat data dalam cakupan perusahaan; tombol unduh/ekspor disembunyikan. **Employee CGG** juga langsung aktif, dapat melihat data dan menggunakan tombol unduh/ekspor karena company code `CGG`; jabatan KTT/SPV HSE/Foreman Safety/Project Manager tetap harus ditetapkan sebagai role oleh Admin CGG bila memerlukan hak kontrol. Akun tidak dapat mengubah role sendiri.
- **Contractor/Subkon**: role kompatibilitas untuk akun lama; akses data tetap dibatasi oleh kode perusahaan dan relasi induk dari master perusahaan.
- Data lama tanpa metadata kepemilikan akan tersembunyi dari akun Contractor/Subkon sampai metadata tersebut diverifikasi dan dilengkapi. Ini mencegah kebocoran lintas perusahaan.
- Endpoint Repository/berkas masih perlu integrasi cloud tersendiri. Dokumen yang hanya tersimpan di IndexedDB satu browser belum dapat dibagikan aman lintas perangkat atau dijadikan sumber dokumen kontraktor/subkon lintas perusahaan.


## Otomatisasi onboarding berdasarkan master perusahaan

Versi GAS onboarding terbaru memakai sheet `companies` sebagai master perusahaan. Setelah script GAS terbaru dipasang dan di-deploy, Admin CGG dapat menambah dan memperbarui master ini langsung melalui **Pengaturan → Kontraktor** di HDOS; perubahan dikirim ke server Spreadsheet, bukan hanya IndexedDB browser. Fungsi `setup()` membuat sheet dan header jika belum ada; buat backup Spreadsheet terlebih dahulu sebelum menjalankan setup di produksi.

Kolom sheet `companies` (dikelola dari Pengaturan HDOS; sheet juga dapat diaudit langsung oleh Admin):
- `companyCode`: kode unik, misalnya SLS atau VIP.
- `companyName`: nama resmi yang tampil pada pilihan perusahaan.
- `role`: `Contractor` atau `Subkon` untuk provisioning otomatis.
- `parentCompanyCode`: wajib diisi untuk Subkon dan harus menunjuk ke perusahaan Contractor induk yang aktif.
- `emailDomains`: domain email perusahaan yang sudah diverifikasi, pisahkan beberapa domain dengan koma atau titik koma.
- `autoProvision`: `TRUE` untuk mengaktifkan pembuatan akun otomatis setelah domain cocok.
- `status`: `ACTIVE` agar perusahaan tampil pada daftar pendaftaran.

Contoh konfigurasi (ganti domain dengan domain resmi yang benar-benar telah diverifikasi; pengisian dilakukan dari formulir Tambah Perusahaan di Pengaturan HDOS):
- SLS | PT Sentosa Laju Sejahtera | Contractor | [kosong] | [domain resmi SLS] | TRUE | ACTIVE
- VIP | PT Vendoura Inti Perkasa | Contractor | [domain resmi VIP] | TRUE | ACTIVE
- Kode Subkon | Nama Subkon | Subkon | SLS | [domain resmi Subkon] | TRUE | ACTIVE

Pendaftaran umum tidak memerlukan domain perusahaan. Pengguna hanya dapat memilih perusahaan aktif dari master dan akan mendapat role `Employee` dengan akses terbatas. Domain email tidak digunakan untuk memberikan hak admin. Role Company Admin hanya dapat ditetapkan oleh Admin CGG.

Endpoint publik `GET /api/public/companies` menyediakan pilihan perusahaan aktif untuk formulir Google Sign-In. Setelah mengubah GAS, deploy sebagai versi baru. Isi master perusahaan hanya dengan kode dan domain yang telah diverifikasi.


## Pendaftaran lintas domain dan kontrol unduhan

- Tambahkan Script Property `CGG_EMAIL_DOMAINS` dengan domain email resmi CGG, isi domain resmi CGG (tanpa `@`; beberapa domain dipisahkan koma atau titik koma). Jika tidak diisi, pendaftaran CGG ditolak kecuali alamat persis ada di allowlist.
- Akun yang memilih `CGG` hanya diterima jika email Google terverifikasi memakai domain yang diizinkan. Akun langsung berstatus `ACTIVE`, tetapi role awal tetap `Employee`.
- Posisi `KTT`, `SPV HSE`, `Foreman Safety`, dan `Project Manager` disimpan sebagai metadata profil. Admin CGG perlu menetapkan role aplikasi secara eksplisit untuk memberikan kewenangan persetujuan/kontrol. Jangan mengubah role otomatis hanya berdasarkan teks jabatan.
- Frontend hanya menampilkan unduh/ekspor untuk `companyCode=CGG` atau `Admin CGG`. Akun kontraktor/subkon tetap dapat membuka pratinjau file tetapi tidak melihat tombol unduh/ekspor.
- Setelah mengganti `Code.gs`, simpan perubahan dan deploy Apps Script sebagai **New version**. Perubahan file di Library atau GitHub tidak memperbarui deployment GAS secara otomatis.


## Kebijakan verifikasi jabatan tinggi dan akses modul (HDOS)

Frontend memakai field `roleVerified` dari respons pengguna. Untuk memastikan kebijakan ini benar-benar aman, deployment GAS yang aktif wajib mengimplementasikan kontrak berikut sebelum fitur dipakai di produksi:

- `GET /api/me` dan `GET /api/users` harus mengembalikan `roleVerified: true|false` dari data tersimpan server. Field yang kosong/null dianggap **belum diverifikasi**.
- `PATCH /api/users/:id` menerima `roleVerified` hanya dari **Admin CGG**. Pengguna tidak boleh mengubah field ini lewat onboarding, profil, atau payload akun sendiri.
- `POST /api/users` tetap hanya untuk Admin CGG / kewenangan pengelolaan akun yang sudah ditetapkan. Admin CGG dapat menetapkan role KTT, Project Manager, SPV HSE, Foreman Safety, dan PJO; pembuatan akun tidak otomatis menandai role terverifikasi.
- Jabatan tinggi yang belum terverifikasi hanya mendapat 4 modul Crew: **Dashboard, Repository, Inspeksi, dan Hazard**. Setelah diverifikasi oleh Admin CGG, akses modul mengikuti matriks role yang ditetapkan.
- Jika verifikasi dicabut, akses tambahan harus langsung ditutup pada request berikutnya.
- Akun perusahaan kontraktor/Subkon tetap tidak boleh mengunduh/mengekspor dokumen. Akun CGG dan Admin CGG boleh mengunduh sesuai kewenangan. Kontrol ini harus ditegakkan di endpoint/penyimpanan file, bukan hanya menyembunyikan tombol frontend.
- Semua perubahan role, verifikasi, status akun, dan cakupan perusahaan harus dicatat di audit log dengan aktor dan waktu.

### Uji penerimaan wajib

1. Akun Foreman Safety/SPV HSE/KTT/Project Manager/PJO dengan `roleVerified=false` atau field kosong hanya dapat membuka Dashboard, Repository, Inspeksi, dan Hazard.
2. Akun tersebut tidak dapat membuka modul tambahan lewat URL langsung, shortcut, state lama, atau request API.
3. Setelah Admin CGG mengubah `roleVerified=true`, modul yang sesuai role dapat dibuka.
4. Setelah verifikasi dicabut, akses tambahan langsung ditolak.
5. Kontraktor dan Subkon dapat melihat dokumen dalam cakupan perusahaan tetapi tidak dapat mengunduh file dengan menebak URL atau memanggil endpoint langsung.
6. Akun CGG dapat mengunduh dokumen sesuai kewenangannya.
7. Pendaftaran profil tetap langsung aktif dan masuk; posisi yang diketik tidak memberikan role atau status verifikasi dengan sendirinya.

**Status integrasi:** kode GAS deployment aktif tidak berada di repository ini. Perubahan frontend tidak memperbarui deployment GAS secara otomatis. Jangan tandai fitur ini siap produksi sebelum endpoint GAS menerapkan dan lulus uji di atas.


## Model otoritas lintas perusahaan (revisi November 2026)

- **Admin CGG**: full access seluruh perusahaan, master perusahaan, akun, konfigurasi, dan modul.
- **KTT, SPT, SPV, Project Manager, PJO, SPV HSE, Foreman Safety**: role pengawasan baca-saja lintas seluruh Contractor aktif dan Subkon aktif yang terdaftar di bawah Contractor aktif pada sheet `companies`. Daftar perusahaan tidak dikunci pada kode SLS/VIP; penambahan perusahaan aktif pada master otomatis memperbarui cakupan.
- **Contractor / Company Admin**: hanya perusahaan sendiri dan Subkon aktif yang terdaftar di bawahnya.
- **Subkon**: hanya data milik perusahaan sendiri; relasi parent harus sesuai master perusahaan.
- **Employee dan akun yang belum diverifikasi**: akses dasar sesuai matriks role dan tenant masing-masing.
- Status perusahaan nonaktif atau relasi induk yang tidak valid harus menghilangkan akses pada request berikutnya.
- Setiap data operasional dan dokumen wajib memiliki metadata kepemilikan perusahaan yang benar. Data tanpa metadata tenant tidak boleh otomatis ditampilkan lintas perusahaan.
- Cakupan frontend, cache IndexedDB, Dashboard, Repository, dan backend harus mengikuti daftar perusahaan aktif dari master yang sama. Backend tetap menjadi otoritas akhir untuk setiap request.
- Pendaftaran menerima email domain apa pun yang terverifikasi Google untuk perusahaan yang diizinkan. Domain email bukan dasar pemberian role atau kewenangan.
