#!/usr/bin/env python3
"""Mağaza metinleri: tek kaynak + karakter sınırı denetimi → docs/magaza/metinler.md

App Store Connect sınırları: ad 30, alt başlık 30, tanıtım metni 170, açıklama 4000, anahtar kelimeler 100 (virgülle).
Google Play sınırları: başlık 30, kısa açıklama 80, tam açıklama 4000.
Çalıştır: python3 scripts/store-texts.py  (sınır aşılırsa hata verir, dosya yazılmaz)
"""
import pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

DESC = {
    'tr': """wGlobe, dünyanın canlı radyolarını gerçek bir uydu küresinin üstüne yerleştirir. Küreyi parmağınla çevir, bir şehre dokun; birkaç saniye içinde oranın yerel istasyonu çalmaya başlar.

DÜNYAYI DİNLE
• 220'den fazla ülkeden 50.000'i aşkın canlı radyo istasyonu
• Çalan şarkının adı, şehrin yerel saati ve hava durumu
• Arka planda çalma, kilit ekranından kontrol
• Uyku zamanlayıcısı: kilit ekranında ve Dynamic Island'da geri sayım, sonunda ses yumuşakça kısılır

KÜREYLE KEŞFET
• Uydu görüntüsüyle gerçek dünya; yaklaştıkça şehir adları belirir
• Zaman kaydırıcısı: dünyayı başka bir saatte gör; gece ile gündüzün sınırı ve şehir ışıkları birlikte akar
• Uçuş modu ve rastgele şehir: hiç duymadığın bir yere ışınlan
• Keşfet: ülke ülke şehirler, şimdi uyananlar ve favorilerin; dokun, çalsın
• Her gün yeni bir "Günün şehri"

GÜNE RADYOYLA BAŞLA
• Radyolu alarm: o an güneşin doğduğu bir şehrin radyosuyla uyan

LİSTELERLE DİNLE
• Ruh hâline göre listeler: Sabah Kahvesi, Gece Yarısı Cazı, Kuzey Işıkları ve daha fazlası
• "Dünya uyanıyor": şu an sabah olan şehirler, sırayla
• Favorilerin tek listede; ileri tuşu listedeki sıradaki şehre geçer

BİRİKTİR
• 100 küreden oluşan koleksiyon: gezdikçe yeni küre temaları açılır
• Pasaport: ziyaret ettiğin ülkeler ve şehirler, dinleme süren, rotan
• Favoriler; istersen ücretsiz hesap açıp verilerini cihazların arasında eşitle

ANA EKRANDA VE SİRİ'DE
• Son istasyon widget'ı: tek dokunuşla kaldığın yerden dinle
• Siri ve Kestirmeler: "wGlobe çal", "wGlobe ile gün doğumunu çal", "wGlobe ile rastgele bir şehir çal"

Reklam yok, takip yok, konum izni istemiyoruz. Hesap açmadan misafir olarak hemen başlayabilirsin.

wGlobe ücretsizdir. Beğenirsen Ayarlar'dan isteğe bağlı bir bahşişle geliştiriciye destek olabilirsin; bahşiş hiçbir özelliği açmaz.

Yayınlar radyo istasyonlarının kendisine aittir. İstasyon listesi, topluluk tarafından tutulan açık Radio Browser dizininden gelir; çalmayan ya da uygunsuz bir istasyonu tek dokunuşla bildirip gizleyebilirsin.""",
    'en': """wGlobe puts the world's live radio on a real satellite globe. Spin the Earth with your finger, tap a city, and within seconds its local station starts playing.

HEAR THE WORLD
• More than 50,000 live radio stations from over 220 countries
• The song that's playing, the city's local time and the weather
• Background playback with lock screen controls
• Sleep timer: a countdown on the lock screen and in the Dynamic Island, then the sound fades out gently

EXPLORE THE GLOBE
• The real Earth in satellite imagery; city names appear as you zoom in
• Time scrubber: see the world at another hour, with the line between day and night and the city lights moving together
• Flight mode and random city: teleport somewhere you've never heard of
• Explore: cities country by country, places waking up now and your favorites; tap and it plays
• A new City of the day, every day

WAKE UP TO RADIO
• Radio alarm: wake up to a station in a city where the sun is rising right now

LISTEN IN LISTS
• Mood lists: Morning Coffee, Midnight Jazz, Northern Lights and more
• "The world wakes up": cities where it's morning right now, one after another
• Your favorites in one list; the next button moves to the next city in the list

COLLECT
• A collection of 100 globes: new globe themes unlock as you travel
• Passport: the countries and cities you've visited, your listening time, your route
• Favorites; create a free account if you want to sync across devices

ON YOUR HOME SCREEN AND WITH SIRI
• Last station widget: pick up where you left off with one tap
• Siri and Shortcuts: "Play wGlobe", "Play the sunrise in wGlobe", "Play a random city in wGlobe"

No ads, no tracking, no location permission. Start right away as a guest, no account needed.

wGlobe is free. If you enjoy it, you can support the developer with an optional tip in Settings; tips don't unlock anything.

Broadcasts belong to the radio stations themselves. The station list comes from the open, community-maintained Radio Browser directory; you can report and hide a station that doesn't play or is inappropriate with one tap.""",
}

T = {
    'tr': {
        'as_name': 'wGlobe – Dünya Radyosu',
        'as_subtitle': 'Çevir, dokun, dünyayı dinle',
        'as_promo': 'Dünyayı bir küre gibi çevir, bir şehre dokun ve 50.000 radyodan oranınki çalsın. Kilit ekranında uyku sayacı, widget ve Siri ile dünya hep yanında.',
        'as_keywords': 'canlı,fm,istasyon,küre,harita,müzik,internet,şehir,alarm,gündoğumu,seyahat,caz,haber,ülke,yabancı',
        'gp_title': 'wGlobe: Dünya Radyosu',
        'gp_short': 'Küreyi çevir, bir şehre dokun, oranın canlı radyosunu dinle.',
        'captions': [   # scripts/magaza-v2/compose.cjs ile aynı sıra
            ('Dünyayı çevir,', 'her şehri dinle'),
            ('Bir şehre dokun,', 'o an çalsın'),
            ('Kulağına güven:', 'Radyo Düellosu'),
            ('Deprem, fırtına, ISS:', 'Dünya canlı'),
            ('Satürn’ün sesini', 'duy'),
            ('Mars’a, Jüpiter’e:', 'gezegenleri gez'),
            ('Ay’da', 'yürü'),
            ('Tutulma, meteor yağmuru:', 'hiçbirini kaçırma'),
            ('Telefon kilitli,', 'radyo çalıyor'),
            ('Ana ekranda,', 'Siri’de bir cümle'),
        ],
    },
    'en': {
        'as_name': 'wGlobe – World Radio',
        'as_subtitle': 'Spin the globe, hear the world',
        'as_promo': 'Spin the Earth, tap a city and hear its station out of 50,000. A sleep timer on your lock screen, a widget and Siri keep the world close.',
        'as_keywords': 'live,fm,stations,globe,map,music,internet,city,alarm,sunrise,travel,jazz,news,country,abroad',
        'gp_title': 'wGlobe: World Radio',
        'gp_short': 'Spin the globe, tap a city and hear its live radio.',
        'captions': [
            ('Spin the world.', 'Hear every city.'),
            ('Tap a city.', 'Hear it live.'),
            ('Trust your ears:', 'Radio Duel'),
            ('Quakes, storms, the ISS:', 'Earth, live'),
            ('Hear the sound', 'of Saturn'),
            ('Mars, Jupiter & more:', 'tour the planets'),
            ('Walk', 'on the Moon'),
            ('Eclipses, meteor showers:', 'never miss one'),
            ('Phone locked.', 'Radio still on.'),
            ('On your home screen.', 'One phrase to Siri.'),
        ],
    },
}

LIMITS = {'as_name': 30, 'as_subtitle': 30, 'as_promo': 170, 'as_keywords': 100, 'gp_title': 30, 'gp_short': 80}

def check():
    bad = []
    for lang, t in T.items():
        for k, lim in LIMITS.items():
            if len(t[k]) > lim: bad.append(f'{lang}.{k}: {len(t[k])} > {lim}')
        if len(DESC[lang]) > 4000: bad.append(f'{lang}.desc: {len(DESC[lang])} > 4000')
        kws = t['as_keywords'].split(',')
        if any(k != k.strip() or not k for k in kws): bad.append(f'{lang}.keywords: boşluk/boş öğe')
        name_words = {w.lower() for w in t['as_name'].replace('–', ' ').split()}
        if name_words & {k.lower() for k in kws}: bad.append(f'{lang}.keywords: addaki kelime tekrarı')
    return bad

def md():
    out = ['# Mağaza metinleri (App Store + Google Play)', '',
           '> Bu dosya `scripts/store-texts.py` ile üretilir; metni orada değiştir, betiği yeniden çalıştır. Betik karakter',
           '> sınırlarını denetler (App Store: ad/alt başlık 30, tanıtım 170, anahtar kelime 100, açıklama 4000; Google Play:',
           '> başlık 30, kısa açıklama 80, tam açıklama 4000).', '']
    names = {'tr': 'Türkçe (birincil dil)', 'en': 'İngilizce (English, U.S.)'}
    for lang in ('tr', 'en'):
        t = T[lang]
        out += [f'## {names[lang]}', '', '### App Store Connect', '',
                '| Alan | Metin | Karakter |', '|---|---|---|',
                f"| Ad (Name) | {t['as_name']} | {len(t['as_name'])}/30 |",
                f"| Alt başlık (Subtitle) | {t['as_subtitle']} | {len(t['as_subtitle'])}/30 |",
                f"| Tanıtım metni (Promotional Text) | {t['as_promo']} | {len(t['as_promo'])}/170 |",
                f"| Anahtar kelimeler (Keywords) | `{t['as_keywords']}` | {len(t['as_keywords'])}/100 |", '',
                f'**Açıklama (Description)** — {len(DESC[lang])}/4000', '', '```text', DESC[lang], '```', '',
                '### Google Play Console', '',
                '| Alan | Metin | Karakter |', '|---|---|---|',
                f"| Uygulama adı (App name) | {t['gp_title']} | {len(t['gp_title'])}/30 |",
                f"| Kısa açıklama (Short description) | {t['gp_short']} | {len(t['gp_short'])}/80 |", '',
                '**Tam açıklama (Full description):** App Store açıklamasının aynısı.', '',
                '### Ekran görüntüsü başlıkları', '']
        out += [f'{i}. {a} {b}' for i, (a, b) in enumerate(t['captions'], 1)]
        out.append('')
    return '\n'.join(out)

if __name__ == '__main__':
    bad = check()
    if bad:
        print('SINIR AŞILDI:\n  ' + '\n  '.join(bad)); sys.exit(1)
    p = ROOT / 'docs' / 'magaza' / 'metinler.md'; p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(md() + '\n', encoding='utf-8')
    for lang, t in T.items():
        print(lang, {k: len(t[k]) for k in LIMITS}, 'desc', len(DESC[lang]))
    print('yazıldı', p.relative_to(ROOT))
