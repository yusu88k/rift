# RIFT

Tarayıcıda çalışan, hızlı ve bloklu bir arena FPS (veck.io tarzı). 5 harita, 10 silah, 4 mod (Herkes tek, Takım savaşı, Gun Game, Bölge), botlar, özel odalar, masaüstü + dokunmatik (telefon/tablet). Sunucu yoksa aynı oyun mantığı tarayıcının içinde botlarla çevrimdışı çalışır.

![Lobi](docs/lobi.jpg)

| | |
|---|---|
| ![CITADEL haritası](docs/oyun-citadel.jpg) | ![SKYLINE haritası](docs/oyun-skyline.jpg) |
| ![Dolap ve kostümler](docs/dolap.jpg) | |

## Çalıştırma

```sh
npm install
npm run dev          # http://localhost:5173  (Vite istemci + 3001'de oyun sunucusu)
npm test             # birim + harita doğrulama testleri (48)
npm run build && npm start   # üretim: http://localhost:3001 (dist + Socket.io tek port)
npm run package:web  # portal/statik sürüm: dist-web/ + rift-web.zip (itch.io, GitHub Pages, CrazyGames…)
npm run trailer      # 1080p60 sinematik tanıtım videosu üretir
```

- **Web portalı / statik host:** `npm run package:web` sunucu aramayan, botlarla anında açılan bir sürüm üretir (göreli yollar, alt klasörden çalışır, dış istek yok — fontlar paketin içinde). `rift-web.zip` doğrudan itch.io'ya yüklenebilir; `dist-web/` GitHub Pages/Netlify'a konabilir. `node tools/static-check.mjs <url>` ile doğrulanır.
- `dist/` statik bir hosta tek başına konursa da oyun **çevrimdışı botlu modda** çalışır. Çevrimiçi maç için Node sunucusu gerekir (`Dockerfile` hazır). Sunucu farklı adresteyse build sırasında `VITE_MULTIPLAYER_URL=https://...` verin. Sunucu `PORT` ve `CORS_ORIGIN` okur.
- Gereksinimler: Node 22+, Python 3 + numpy + scipy ve ffmpeg (sadece trailer için), Playwright Chromium (QA araçları için).

## Oynanış

| Tuş | Eylem |
| --- | --- |
| WASD | Hareket |
| Shift | Koş (ateş/nişan koşuyu keser, koşarken silah iner) |
| Space (basılı tut) | Zıpla / bunny hop |
| C / Ctrl | Eğil — koşarken bas: kayma (slide) |
| Fare · sol · sağ | Bakış · ateş · nişan |
| R · 1 2 3 · Q · tekerlek | Şarjör · silah değiştir |
| G · orta tık | El bombası (7 sn bekleme) |
| Tab · Enter · Esc | Skor · sohbet · menü |

**Dokunmatik:** sol yarı sanal joystick (sonuna kadar it = koş), sağ yarı sürükle = nişan, ATEŞ basılıyken de nişan alınır; NİŞAN / ZIPLA / EĞİL / R / G / ⇄ / TAB / ❚❚ butonları. Dikey tutulursa "yan çevir" uyarısı.

- **Modlar:** Herkes tek (30 kill / 8 dk), Takım savaşı (kırmızı-mavi, 60 takım kill, dost ateşi yok), Gun Game (10 basamak, her kill'de yeni silah; son kill bıçakla, bıçaklanan seviye kaybeder), **Bölge** (takımlar haritada her dakika yer değiştiren bölgeyi tutar; tek başına tutan takım saniyede 1 puan, 150'de biter).
- **Haritalar (döngü):** FOUNDRY (merkez platform, salonlar, jump pad'li iskeleler), **CITADEL** (gün batımı, 3 katlı kale: avlu, atriyum, surlar, köprüler, çatıya fırlatan pad'ler), DOCKS (kanal, konteynerler, depo çatısı, vinç kulesi), **OUTPOST** (çöl kasabası: pazar sokağı, çıkılabilir düz çatılar, plato kalesi + gözetleme kulesi), **SKYLINE** (gece neon çatılar; boşluğa düşen ölür, köprüler ve merkeze fırlatan pad'ler).
- **Silahlar:** ana: VK-12 tüfek, HORNET SMG, MAUL pompalı, LONGSHOT sniper, **TRIDENT** 3'lü burst, **THUMPER** roket atar (alan hasarı + itme → roket zıplaması), **TWINS** çift tabanca (sırayla ateş, nişan yok), **RONIN** katana (geniş kesik + ileri atılma). Hepsiyle birlikte P-9 tabanca + bıçak + el bombası.
- **Ses:** CC0 silah kayıtları + prosedürel efektler, lobide prosedürel synthwave müzik, maçta haritaya göre ortam sesi (Ayarlar → Müzik).
- **Lobi:** ortada platformda dönen 3D karakterin (sürükleyerek çevir), OYNA (mod/harita), CEPHANELİK (silah + istatistik), DOLAP, ODALAR (liste + özel oda).
- **DOLAP ve kredi:** maçlarda kredi kazanılır (kill 5, kafadan +3, maç 20, ilk 3 +25, galibiyet +60); 10 kostüm, 10 başlık (kep, kask, ninja maskesi, neon vizör, taç…), silah görünümleri (seviyeyle ya da krediyle), renk. Tıkla = dene, SATIN AL = al ve giy. Diğer oyuncular kostümünü görür; botlar rastgele giyinir.
- **Hesap (isteğe bağlı):** kayıt ol/giriş yap → seviye, kredi ve dolap sunucuda saklanır, her cihazda gelir. Şifreler scrypt ile özetlenir, oturum anahtarları özet olarak saklanır, deneme sınırı vardır; sunucu kredi/XP/eşya artışlarını makullük kontrolünden geçirir. Veriler `DATA_DIR/accounts.json` (varsayılan `data/`); proxy arkasında `TRUST_PROXY=1`. Portal (sunucusuz) sürümünde yalnız misafir profili.
- **İlerleme:** XP, seviye, istatistikler (misafirken tarayıcıda saklanır).
- **Eğitim:** 12 adımlı etkileşimli eğitim. **Nişan yardımı:** ayarlardan açılır/kapanır.
- Açık odalar 6 kişiye botla dolar; gerçek oyuncu geldikçe botlar çıkar.

## Mimari

```
src/shared/     Tarayıcı + Node ortak, DOM'suz simülasyon (tek doğruluk kaynağı)
  constants.js  Sayısal ayarlar (metre/saniye): hareket, maç, buton bitleri
  maps.js       FOUNDRY + DOCKS, harita listesi/döngü, MAP_SCALE (1.25) yatay ölçek, bölge noktaları
  maps-extra.js CITADEL, OUTPOST, SKYLINE;  map-builder.js ortak kutu kiti (duvar, merdiven, mazgal, ghost kutu)
  world.js      Çarpışma ızgarası, DDA raycast, görüş hattı
  movement.js   Kinematik kontrolcü: koşu, strafe, slide, bhop, step-up, pad, oyuncu çarpışması
  weapons.js    Silah verisi + deterministik silah simülasyonu (tohumlu dağılım, recoil, burst, katana atılması)
  grenade.js    Bomba balistiği, sekme, alan hasarı;  rocket.js roket uçuşu + alan hasarı/itme
  hitboxes.js   CHAR oranları + kafa/gövde/bacak hacimleri (model = hitbox)
  nav.js        2.5D navigasyon (merdiven farkında) + A*
  bot.js        Bot beyni: insanla aynı komutları üretir (recoil kontrolü, bomba, koşu)
  room.js       Yetkili oda: modlar (bölge dahil), takımlar, komutlar, lag-comp, hasar, roketler, skor, botlar
src/client/     Tarayıcı istemcisi
  main.js       Lobi, ayarlar, oturum yaşam döngüsü, dinamik çözünürlük, test kancaları
  game.js       Tahmin + uzlaştırma, interpolasyon, kamera, HUD akışı, otopilot kancası
  net.js        LocalTransport (tarayıcı içi oda) / OnlineTransport (Socket.io, ?lag= QA)
  touch.js      Dokunmatik kontroller (Input'a enjekte edilir)
  render/       Sahne + harita temaları, harita, IK'li karakter (birleştirilmiş mesh) + blok ragdoll, viewmodel, silah modelleri, efektler, bölge, ikonlar
  ui/hud.js     HUD; profile.js XP/kamuflaj; tutorial.js eğitim; audio.js ses; music.js müzik/ortam
server/index.js Express + Socket.io (permessage-deflate), mod bazlı açık odalar, özel odalar, /rooms, /health, 60 Hz tick
tools/          Playwright QA, e2e, playtest, sinematik trailer hattı
tests/          node --test birim testleri
```

İstemci her kareyi komuta çevirir (`seq, dt, mx, mz, yaw, pitch, buttons, slot, vt, d`), aynı `simulateMove` + `simulateWeapon` ile hemen uygular ve sunucuya yollar. Sunucu aynı kodu çalıştırır, 30 Hz snapshot ile `ack` döner; istemci onaylanmamış komutları yeniden oynatır. Uzak oyuncular 100 ms geriden interpolasyonla çizilir; atışta sunucu istemcinin gördüğü zamana (`vt`) geri sarar.

## Test ve QA

```sh
npm test                                   # 48 test: hareket, oda, modlar (bölge), bomba, roket, silahlar, lag-comp, speedhack,
                                           # her harita: doğuşlar, pad inişleri, nav bağlantısı, bölge noktaları, botlu maç
node tools/e2e.mjs [--map=docks] [--lag=80]   # 2 gerçek tarayıcı, özel oda, öldürme + respawn, 0 düzeltme beklenir
node tools/playtest.mjs --seconds=30 [--map=]  # otomatik oyuncu botlara karşı, FPS + hata raporu
node tools/soak.mjs --seconds=90 [--map=] [--mode=]   # uzun maç: hata, GPU bellek büyümesi, FPS
node tools/touch-test.mjs                  # telefon ekranı + gerçek dokunma olayları (yürü, koş, dön, ateş, duraklat)
node tools/draw-calls.mjs                  # 9 karakter görüşte: çizim çağrısı / üçgen
node tools/static-check.mjs <url>          # statik/portal sürüm: başarısız/dış istek yok, maç başlıyor
node tools/account-test.mjs                # dolap satın alma + kayıt + 2. cihazdan giriş + hile reddi + kostüm sunucuya ulaşıyor
node tools/map-sync-test.mjs               # görünen harita = simüle edilen harita (lobi arka planı farklıyken)
node tools/shot.mjs | shot-weapons.mjs [--only=] | shot-anim.mjs katana | shot-char.mjs | shot-map.mjs citadel [--mode=koth] | shot-ui.mjs
```

Hepsi dev sunucusu açıkken çalışır, çıktılar `artifacts/` (git'e girmez).

## Tanıtım videosu

`npm run trailer` → sunucuyu (gerekirse) açar, `tools/cinema.mjs` ile oyunu kare kare adımlayarak 1080p60 çeker (yönetmen kamera gerçek bot çatışmalarını, gameplay bölümlerini bot beyni oynar, beat senkron kesme, kill'de ağır çekim), kalite çıtasına göre 8 denemeye kadar seçer, `tools/edit-cinema.py` müzik + ses efektiyle kurgular. Çıktı: `artifacts/cinema/rift-cinematic.mp4` + `report.json`. Çıta: algılanabilir ölü an ≤%1, kamera-karakter çakışması ≤%1, küçük hedef ≤%10, ≥15 kill, gameplay %18-42.

## Lisanslar

Kod: © Yusuf Ziya Ayabakan, tüm hakları saklıdır. Yapay zeka destekli geliştirildi. Silah ses kayıtları CC0 — `public/audio/CREDITS.md`. Tüm model ve dokular prosedüreldir.
