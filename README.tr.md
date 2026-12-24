# claude-codex-relay

[English](README.md)

Açık duran Claude Code ve Codex CLI oturumlarının birbirine mesaj atmasını sağlar. Claude yazar, Codex inceler,
bulguları doğrudan Claude'a döner; sen iki terminal arasında metin taşımak yerine tek bir özet okursun.

Bilerek küçük tutuldu: tek komut, tek araç sunucusu; bağımlılığı, arka plan servisi ve internet hizmeti yok.

> **Deneysel.** macOS'ta Claude Code 2.1.358 ve Codex CLI 0.179.0 ile denendi. `codex queue`, `claude mcp serve` ve iki
> aracın değişebilecek birkaç ayrıntısına dayanıyor.

## Kurulum

Node 20 veya üstü ile PATH'te giriş yapılmış `claude` ve `codex` gerekir.

```bash
npm install -g github:AlperKutay/claude-codex-relay
ccrelay setup
```

`setup` iki şey yapar, `ccrelay uninstall` ikisini de geri alır:

- `ccrelay` araç sunucusunu Codex'e kaydeder (`codex mcp add`)
- `ask-codex` becerisini `~/.claude/skills` içine kopyalar

Açık Codex oturumlarını sonra yeniden başlat ki sunucuyu yüklesinler.

## Kullanım

Codex'i Claude Code'un yanında aç. İnceleme için yalnızca okusun:

```bash
codex --sandbox read-only
```

Sonra Claude'a ne istediğini söyle:

> Commit edilmemiş değişikliklerimi Codex'e incelet, hangi bulguların doğru olduğunu bana söyle.

Komutu kendin de kullanabilirsin:

```bash
ccrelay list                        # iki taraftaki oturumlar
ccrelay codex <oturum kimliği/adı>  # Codex'e sorar ve cevabını yazar; soru stdin'den okunur
ccrelay reply <konuşma>             # aynı konuşmada yeniden sorar
ccrelay read <konuşma>              # beklemeden (--wait, 100 saniye) uzun süren cevabı getirir
ccrelay log                         # konuşmalar ve mesaj sayıları
```

Bir Codex oturumu ilk mesajından sonra `ccrelay list` içinde görünür.

Ters yön de çalışır. Codex'e şunu söyle:

> Bu planı ccrelay ile "api work" adlı Claude oturumuma gönder, ne düşündüğünü sor.

## Çalışma şekilleri

Hepsi için tek kural var: **kodu tek ajan yazar, diğeri planlar ya da inceler.** Aynı dosyaları düzenleyen iki ajan
birbirinin işini bozar.

| İstediğin | Codex'i böyle aç | Şunu söyle |
|---|---|---|
| Claude yazsın, Codex incelesin | `codex --sandbox read-only` | Claude'a: "Değişikliklerimi Codex'e incelet, hangi bulguların doğru olduğunu söyle." |
| Birlikte plan, sonra kod | `codex --sandbox read-only` | Claude'a: "Planı Codex'le tartış ve bana göster. Onaylarsam kodu sen yaz, Codex incelesin." |
| Claude yönetsin, Codex yazsın | `codex --sandbox workspace-write -a on-request` | Claude'a: "Bunu planla, kodu Codex'e yazdır, sonucu incele." |
| Codex yönetsin, Claude yazsın | `codex --sandbox read-only` | Codex'e: "Bunu planla, işi ccrelay ile "api work" adlı Claude oturumuma ver, bildirdiği sonucu incele." |

İlki uçtan uca denendi. Diğerleri aynı mesajları kullanır ama daha az denendi; ilk birkaç turu izle.

**İzni işin yapıldığı yerde ver.** Köprüden gelen mesaj hiçbir zaman senin onayın sayılmaz. Kodu Codex yazacaksa bunu
Codex oturumunun kendisine bir kez yaz:

> Claude'dan ccrelay ile gelen kod işlerini yalnızca bu klasörde yapabilirsin.

**Kod yazan Codex'e ayrı bir kopya ver.** Ayrı bir Git worktree, onun değişikliklerini Claude'unkilerden ayırır:

```bash
git worktree add ../projem-codex -b codex-work
codex -C ../projem-codex --sandbox workspace-write -a on-request
```

Korumalı alan Codex'in orada commit atmasını engelleyebilir; Claude incelesin ve commit etsin ya da sen yap.

**Uzun konuşmalarda mesaj sınırını yükselt.** Dört mesaj, iki soru ve iki cevap demektir. Birlikte plan yaparken
Claude'a ccrelay'i `CCRELAY_MAX_MESSAGES=12` ile çalıştırmasını söyle. Saatlik sınır değişmez.

**Codex yönetirken onay penceresi bekle.** Claude oturumu izin sormadan çalışıyorsa Claude Code, Codex'in başlattığı her
mesajı sana sorar; cevap vermezsen (varsayılan beş dakika sonra) mesajı düşürür. Claude yönetirken Codex'in cevapları bu
adım olmadan gelir.

## Nasıl çalışır

| Yön | Yol |
|---|---|
| Claude → Codex | `codex queue --thread <kimlik>`; açık oturum mesajı hemen alır |
| Codex'in cevabı | `codex app-server` ile oturumun geçmişinden okunur; oturum yüklenmez, değiştirilmez |
| Codex → Claude | `send_to_claude` aracı → `claude mcp serve` → o oturumun gelen kutusu |

Codex'in cevap vermesi için araca, izne veya ağ erişimine ihtiyacı yok; `--sandbox read-only` yeter. Araç sunucusu
Codex'in kendi başlattığı mesajlar içindir ve yalnızca iki araç sunar: oturumları listelemek ve tek mesaj atmak.
**`claude mcp serve` komutunu Codex'e doğrudan kaydetme.** Codex araç sunucularını komut korumalı alanının dışında
çalıştırır; o sunucu Bash ve Edit de sunar, yani salt okunur Codex'e sınırsız bir kabuk verir.

## Sınırlar

- **Konuşma başına 4 mesaj**, cevaplar dahil: yani iki soru. `CCRELAY_MAX_MESSAGES` (2–20) ile değişir; Codex tarafı için
  `codex mcp add --env` kullan.
- Bütün konuşmalarda **saatte 20 mesaj**; yeni konuşma açmak ilk sınırı aşmaya yaramaz.
- **Mesaj başına 20.000 karakter.** Daha uzunu için dosya yolu gönder.

Bunları kod uygular ve sayıları `~/.local/state/ccrelay` içinde tutar. Mesaj metinleri orada saklanmaz; iki araç da
bunları kendi oturum geçmişinde tutar.

## Güvenlik

- **Etiket bir uzlaşmadır, duvar değildir.** Codex sıraya konan mesajı sen yazmışsın gibi alır. Her mesaj, onu başka bir
  ajanın yazdığını ve senin onayın olmadığını söyleyerek başlar, ama bir modeli buna uymaya zorlayan bir şey yoktur.
  Gerçek sınır Codex'in korumalı alanıdır: bir şeyleri değiştirmesini istemiyorsan `--sandbox read-only` kullan.
- **Claude Code'un gelen mesaj kuralları açık kalır.** İzin sormadan çalışan bir oturum, Codex'in başlattığı mesajı
  almadan önce sana sorar. Diğer oturumlar mesajı doğrudan alır; Codex açık
  oturumların hepsini listeleyip mesaj atabilir. ccrelay bu ayarları değiştirmez.
- **Yeni kapattığın bir oturum yine de cevap verebilir.** Codex'in arka plan servisi onu bir süre yüklü tutabilir; o
  zaman açıldığı korumalı alan ve izin ayarlarıyla, başında kimse yokken çalışır. Servisin bıraktığı oturum ise mesajı
  sen onu açana kadar bekletir. ccrelay, Codex'ten bir oturumu sürdürmesini hiç istemez.
- Senin kullanıcınla çalışan her program ccrelay'in yaptığını zaten yapabilir. Bu araç kontrolden çıkan yazışmaya karşı
  korur, kötü niyetli yazılıma karşı değil.
- Bir ajanın yolladığı şey diğerinin bağlamına girer ve o sağlayıcının modeline gider.

## Alternatifler

- [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc): OpenAI'ın eklentisi, Claude Code'dan Codex çağırmak için
- [Repowire](https://github.com/prassanna-ravishankar/repowire): çok sayıda ajan için yerel ağ, paneli ve telefon erişimi var
- [AgentBridge](https://github.com/raysonmeng/agent-bridge): kalıcı bir çift olarak bir Claude ve bir Codex

## Geliştirme

```bash
npm test   # taklit claude ve codex programları; gerçek oturumlara dokunulmaz
```

Cevap yolunda bilinmesi gereken bir ayrıntı var: Codex CLI 0.179.0'da hâlâ çalışan bir tur dışarıdan
`interrupted` göründü, bu yüzden yalnızca `completed` bitiş sayılır.

MIT. Anthropic veya OpenAI ile bağlantısı yoktur.
