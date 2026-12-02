# socialdork

Kullanıcı adı OSINT aracı. Instagram, X, TikTok (ve Threads, Facebook, YouTube, Reddit) üzerinde bir kullanıcı adının geçtiği yorum, etiket ve bahsetmeleri **Google dork** sorgularıyla bulur.

Canlı: https://social-dork.vercel.app

Örnek sorgu:

```
site:instagram.com "kullaniciadi" -inurl:instagram.com/kullaniciadi
```

- Tek sayfalık statik site (`index.html`), backend yok, hiçbir şey kaydetmez.
- Arka plandaki ASCII görseller tarayıcıda canlı çiziliyor: Michelangelo'nun *Âdem'in Yaratılışı* ve Otricoli Zeus'u (ikisi de kamu malı, Wikimedia Commons).
- `?u=kullaniciadi&p=instagram,x,tiktok` ile dolu link paylaşılabilir.

## Geliştirme

```
python3 -m http.server   # sonra http://localhost:8000
```

Vercel `build.sh` ile `public/` klasörünü üretir.

Yalnızca yasal ve etik amaçlarla kullanın.
