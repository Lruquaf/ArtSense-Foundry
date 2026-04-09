# ProtoHQ B2B SaaS Blueprint (Sifirdan Tasarim)

**Tarih:** 31 Mart 2026  
**Durum:** Taslak v1 (karar ve uygulama hazirlik dokumani)  
**Kapsam:** Mevcut ArtSense odakli urunden, cok kiracili (multi-tenant) B2B SaaS platformuna gecis

---

## 1) Hedef ve Urun Vizyonu

ProtoHQ, bir protokol/kontrat ekibinin kendi kontratlarini:

- izledigi (overview + event stream),
- risklerini yonettigi (alerts),
- guvenli sekilde islem yaptigi (actions),

tek bir sade ve premium panelde yonettigi B2B SaaS urunu olacaktir.

Temel prensip:

- **Biz oneri sunariz, kullanici secer.**
- **Platform generic olur, kontrat-sablonlari ile ozellestirilir.**
- **Az ama dogru gorunen ekranlar, guclu teknik altyapi ile desteklenir.**

---

## 2) Mevcut Kod Tabanindan Cikan Ozet

Mevcut sistemde zaten guclu bir cekirdek bulunuyor:

- `apps/dashboard`: Next.js tabanli UI + BFF proxy
- `apps/worker`: Express tabanli webhook/event/alert API ve SSE
- `packages/db`: Prisma + Postgres modeli
- `packages/event-grouping`: eventleri isleme/gruplama mantigi
- `infra`: Docker tabanli servis orkestrasyonu

Urun yeteneklerinin bugunku karsiligi:

1. **Overview:** kontrat state ve view verileri okunuyor
2. **Events:** stream/polling + filtreleme + gruplama
3. **Alerts:** senaryo tabanli alert olusturma/akisma
4. **Actions:** kontrat fonksiyon katalogu ve tx akislari

Temel fark: mevcut urun daha cok belirli bir kontrata/senaryoya bagli. Yeni hedefte bunlarin cok kiracili ve sablonlanabilir hale gelmesi gerekiyor.

---

## 3) Once Arastirma ve Kararlastirma Adimlari (Dokumanlasacak Surec)

Asagidaki asamalar, hem teknik riski dusurur hem urun kararlarini hizlandirir:

### Asama A - Product Discovery (1-2 hafta)

- Ana persona: protocol owner, operations lead, tech admin
- Must-have use-case dogrulamasi:
  - "Kontrat sagligi 30 sn icinde gorulsun"
  - "Anlik event anomalisi yakalansin"
  - "Riskli durumlarda alert gelsin"
  - "Admin islemleri guvenli sekilde yapilsin"
- Cikti:
  - KPI listesi (retention, aktif proje, alert action rate)
  - Information architecture (org > project > contract)

### Asama B - Domain Model Tasarimi (1 hafta)

- Varliklar:
  - `Organization`
  - `Project` (environment mantigi burada)
  - `ProjectContract`
  - `Membership` (RBAC)
  - `ContractProfile` (ABI/capabilities/template)
- Cikti:
  - ERD + migration plani
  - Rol yetki matrisi (owner/admin/operator/viewer)

### Asama C - Product Surface Spec (1 hafta)

- 4 temel sekme icin detayli davranis:
  - Overview cards
  - Event cards
  - Alert cards
  - Action cards
- Cikti:
  - Ekran bazli acceptance criteria
  - Empty/loading/error state standardlari

### Asama D - Technical Architecture Spec (1-2 hafta)

- Ingestion, realtime, query modeli, authorization, audit
- Cikti:
  - Servis sinirlari ve API kontratlari
  - SLO/SLA hedefleri (latency, freshness, uptime)

### Asama E - Delivery Plan (rolling)

- Fazli gecis:
  - Foundation
  - 4 core features
  - hardening
  - extension modules (analytics/runbooks)

---

## 4) Urun Akisi (Sade ve Premium Deneyim)

### 4.1 Ilk Onboarding Akisi

1. Kullanici kayit olur / davet kabul eder
2. Organization olusturur veya katilir
3. Ilk Project (Environment) olusturur (prod/stage benzeri)
4. Kontrat ekler:
   - adres + chain
   - ABI import (manual, explorer, artifact)
5. Sistem kontrati tarar ve "oneriler" olusturur:
   - onemli state kartlari
   - kritik event takibi
   - varsayilan alert kurallari
   - guvenli action seti
6. Kullanici bu onerileri acip kapatarak paneli sekillendirir

### 4.2 Gunluk Kullanim Akisi

- Ustte daima baglam: `Organization > Project > Contract`
- Ana gezinim:
  - `Overview`
  - `Events`
  - `Alerts`
  - `Actions`
- Her sekme "kart bazli":
  - sabit bir grid sistemi
  - tutarli typography
  - hizli filtre + kaydetme

---

## 5) 4 Temel Islevin Urun Tasarimi

## 5.1 Overview (Status Cards)

Amac: Kontratin canli durumunu tek bakista gostermek.

Kart tipleri:

- **State Snapshot:** kritik state variable degerleri
- **Health Cards:** stale veri, RPC sagligi, indexer gecikmesi
- **Derived Metrics:** oranlar, kalan sure, limit kullanimi

Teknik not:

- On-chain reads cache + multicall mantigi ile toplanir
- Kartlar template-driven olur (`capability` bazli)

Kullanici memnuniyeti:

- 30 saniye icinde "her sey normal mi?" cevabi
- Data overload yerine anlamli ozet

## 5.2 Events (Event Cards)

Amac: Kontrat aktivitesini anlik ve filtrelenebilir sekilde izlemek.

Ozellikler:

- SSE tabanli canli akis
- Guc lu filtreleme (event type, actor, tx, token, time range)
- Event grouping (tek tx altindaki iliskili olaylar)
- Kaydedilebilir filtre presetleri

Kullanici memnuniyeti:

- "Ne oldu?" sorusuna hizli cevap
- Kritik eventler kaybolmadan gorunur

## 5.3 Alerts (Scenario Cards)

Amac: Olasi risk veya operasyonal durumlari otomatik yakalamak.

Alert turleri:

- Financial (buyuk transfer, beklenmeyen refund)
- Security (role degisimi, ownership transfer)
- Operational (webhook/indexer sorunu, event gap)

Ozellikler:

- Rule builder (basic + advanced)
- Notification channels (in-app, email, webhook, Slack sonrasi)
- Ack/snooze/escalation

Kullanici memnuniyeti:

- "Ekrana bakmadan da guvende olma" hissi
- Gereksiz gurultu yerine aksiyonlanabilir sinyal

## 5.4 Actions (Function Cards)

Amac: Kontratla guvenli, kontrollu ve denetlenebilir etkile sim.

Ozellikler:

- ABI tabanli function catalog
- Param formlari + validasyon
- Dry-run/simulation (maliyet ve sonuc preview)
- Safe/multisig entegrasyonu
- Islem oncesi risk uyarilari

Kullanici memnuniyeti:

- "Yanlis islem yapar miyim?" kaygisini azaltma
- Guvenli admin panel hissi

---

## 6) High-Level Teknik Mimari (Target State)

### 6.1 Mantiksal Katmanlar

1. **Control Plane (SaaS Core)**
   - auth, organization, project, billing, settings
2. **Contract Intelligence Plane**
   - ABI parsing, capability detection, recommendation engine
3. **Data Plane**
   - webhook ingestion, backfill, indexing, event normalization
4. **Interaction Plane**
   - action execution, simulation, approvals, audit

### 6.2 Servisler

- `dashboard-web` (Next.js): UI + BFF
- `core-api` (Node/TS): tenancy, RBAC, metadata
- `indexer-worker` (Node/TS): webhook/backfill/event pipeline
- `action-worker` (Node/TS): simulation + tx/proposal dispatch
- `postgres` + (opsiyonel) `redis` + `queue`

### 6.3 Data Ownership

- Tenant izolasyonu: org/project scoping
- Her kayit auditable ve yetki-kontrolu zorunlu
- Event/alert/action verileri project-level partition mantiginda

---

## 7) Low-Level Teknik Mimari (Core Detaylar)

### 7.1 Veri Modeli (Oneri)

Yeni tablolar:

- `organizations`
- `projects`
- `memberships`
- `project_contracts`
- `contract_profiles`
- `alert_rules`
- `action_templates`
- `action_runs`

Mevcut tablolara ek alanlar:

- `organizationId`, `projectId`, `projectContractId`

### 7.2 API Tasarimi (Ornek)

- `POST /api/orgs`
- `POST /api/projects`
- `POST /api/projects/:projectId/contracts`
- `GET /api/contracts/:id/overview`
- `GET /api/contracts/:id/events` + `GET /stream`
- `GET/POST /api/contracts/:id/alerts`
- `POST /api/contracts/:id/actions/simulate`
- `POST /api/contracts/:id/actions/execute`

### 7.3 Realtime ve Pipeline

- Ingestion:
  - webhook al
  - dogrula
  - normalize et
  - kuyru ga yaz
- Processing:
  - idempotent insert
  - grouping
  - alert rule evaluate
- Delivery:
  - SSE stream publish
  - notification dispatch

### 7.4 Security ve Yetkilendirme

- JWT claim: `orgId`, `projectRoles`, `permissions`
- Route-level policy guard
- Contract-level action policy:
  - kim, hangi fonksiyonu, hangi kosullarda cagirabilir
- Her kritik islem icin audit trail

### 7.5 Performans ve Guvenilirlik

- Event write: batch + idempotency key (`txHash-logIndex`)
- SSE fallback polling
- Backfill lock mekanizmasi (project bazli)
- SLO:
  - event freshness p95 < 10s
  - overview refresh p95 < 2s (cache hit)

---

## 8) "Oneri Motoru" (Customization Engine) - Temel Fikir

Kontrat eklendiginde otomatik profil cikarilir:

1. ABI ve event/function isimleri parse edilir
2. Capability score hesaplanir
   - role mgmt var mi?
   - pausable mi?
   - treasury pattern var mi?
3. Sistem varsayilan paket onerir:
   - Overview kart seti
   - Event izleme seti
   - Alert rule seti
   - Action function seti
4. Kullanici bu paketi aktif/pasif ederek kendi panelini kurar

Bu yaklasim, "developer-level complexity" hissini gizleyip teknik gucu korur.

---

## 9) UX Prensipleri (Basit + Sade + Premium + Tech)

- Tek ekranda az karar noktasi
- Tutarli kart dili (gorsel semantik)
- Minimal ama anlamli animasyonlar
- Varsayilan iyi gelir, ileri ayar gizli ama ulasilabilir olur
- Her "riskli aksiyon" icin:
  - etki alani
  - geri donusumluluk
  - onay adimi

---

## 10) Fazli Uygulama Yol Haritasi

### Faz 0 - Foundation (2-3 hafta)

- tenancy schema
- org/project/contract baglami
- RBAC + JWT claim
- mevcut endpointlere backward-compatible gecis

### Faz 1 - Core Feature 1: Overview

- capability-driven status cards
- multicall/caching katmani
- project/contract secici

### Faz 2 - Core Feature 2: Events

- per-project stream
- filtre presetleri
- event grouping stabilizasyonu

### Faz 3 - Core Feature 3: Alerts

- DB tabanli rule engine
- ack/snooze/escalation
- notification adapterlari

### Faz 4 - Core Feature 4: Actions

- function safety policy
- simulate + execute + approval
- audit + transaction timeline

### Faz 5 - Sonraki Gelisim (Opsiyonel)

- analytics workspace
- runbooks (event/alert tetiklemeli otomasyon)
- AI-assisted recommendations

---

## 11) Teknoloji ve Servis Onerileri

Mevcut stack korunarak ilerleme (hizli teslimat icin):

- Frontend: Next.js + React + TanStack Query
- Backend: Node.js/TypeScript (mevcut worker/core ayrimi)
- Data: PostgreSQL + Prisma
- Realtime: SSE (mevcut yaklasim), ileride WebSocket opsiyonu
- Queue: BullMQ/Redis veya managed queue
- Notifications: Email + webhook (ilk faz), Slack/Discord sonrasi
- Observability: OpenTelemetry + merkezi log + basic traces

Not: Yeni teknoloji eklemek yerine once domain model ve tenancy netlestirmek daha kritik.

---

## 12) Basari Metrikleri

Ilk 90 gun hedef metrikleri:

- Time-to-first-value: ilk kontrat baglama < 10 dakika
- Weekly active projects
- Alert-to-action conversion
- Action failure rate
- Event freshness ve stream reliability
- User satisfaction (nitel geri bildirim + task completion)

---

## 13) Riskler ve Onleyici Aksiyonlar

- **Risk:** Multi-tenant migration veri karmasasi  
  **Onlem:** default org/project + asamali migration script

- **Risk:** Fazla generic olup urun karmasiklasmasi  
  **Onlem:** capability paketleri + opinionated defaults

- **Risk:** Realtime yukunde maliyet artisi  
  **Onlem:** stream limits, cache, batching, backpressure

- **Risk:** Action guvenligi  
  **Onlem:** simulation zorunlulugu + policy guard + audit

---

## 14) Sonuc

Mevcut kod tabani, ProtoHQ vizyonu icin guclu bir temel sunuyor. En kritik adim, kontrat-ozel mantigi cok kiracili ve capability-driven modele cevirmek.  

Kisa vadede en dogru strateji:

1. tenancy + RBAC temelini atmak,
2. 4 ana ozelligi (overview/events/alerts/actions) genericlestirmek,
3. sade premium UX ile "oner - sec - uygula" akisini merkez yapmak.

Bu dokuman, teknik ve urunsel kararlarin ortak referansi olarak kullanilabilir.

