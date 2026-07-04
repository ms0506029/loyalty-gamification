# Loyalty & Gamification System — Production Module
# 会員ロイヤルティ & ゲーミフィケーション（本番モジュール）

越境ファッション EC の「リピートとコミュニティ」を作る会員システム。マイル（会員ランクを決める身分スコア）・実績バッジ・友だち／紹介・「友だちが持っている商品」の社会的証明・デイリーチェックインを、**データモデル → バックエンドロジック → フロント UI** まで一気通貫で実装。

跨境時尚電商的「回購與社群」會員系統。里程（決定會員等級的身分分數）、成就徽章、好友／推薦、「好友擁有此商品」的社會證明、每日簽到，從 **資料模型 → 後端邏輯 → 前端 UI** 一手包辦。

> **職種の目安 / 適合職缺**：Full-stack・Product Engineer（機能を0から設計・実装／LTV 設計）、Backend（並行安全なスコア台帳）、Frontend（会員 UI）。

---

## About this repo / 關於本倉庫
本番 EC システムから抽出した**読み取り専用のコード展示**。認証情報・顧客データ・店舗識別子は削除済みで、内部 `@/...` import は親アプリ内で解決するため単体実行はできません。
從本番 EC 系統抽取的**唯讀程式展示**。已移除金鑰・客戶資料・店家識別資訊；內部 `@/...` import 於母專案解析，非可獨立執行。

## The Problem / 問題
単発の購買では、リピートもコミュニティも生まれない。低コストで「また来たくなる理由」を、仕組みとして作りたい。
單次購買無法帶來回購與社群。想用低成本、把「讓人想再回來的理由」做成系統。

## The Solution / 解法
2 つの軸で設計：
1. **身分（マイル）**：購買・活動で貯まり、会員ランクを決める。使えない＝インフレしない身分スコア。年度で cron リセット。
2. **動機づけ（バッジ・実績・チェックイン・紹介・社会的証明）**：行動に応じて解放し、回遊とリピートを促す。

以兩個軸設計：**身分（里程）**＝消費/活動累積、決定會員等級、不可花（不通膨）、年度 cron 重置；**動機（徽章/成就/簽到/推薦/社會證明）**＝依行為解鎖，驅動回遊與回購。

## Engineering highlights / 工程亮點
- **並行安全なマイル台帳**：MongoDB `findOneAndUpdate` ＋ aggregation pipeline で「読み-修正-書き」を**原子的**に実行（race condition なし）。同一操作内で `$max` により `highestMile`（歴代最高・降下しない）を維持。欠損フィールドは `$ifNull` で 0 扱い → 新規ユーザーの初期化不要。
  （並行安全的里程台帳：原子讀-改-寫、無 race condition；同一操作維護「歷史最高、只升不降」；新用戶免初始化。）
- **設定駆動のゲーミフィケーション**：マイル換算・実績・ランクをコード外の設定（`mile-config` / `achievements-config`）で定義 → ルール調整が容易。
- **報酬の整合性**：注文の変更・返金時に `reward-adjustment` が付与済み報酬を調整 → 返金された注文で報酬が残る不整合を防止。
- **ソーシャル層**：友だち・紹介（referral）に加え、商品ページに「**友だちが持っている**（friends who own）」の社会的証明を表示し、コンバージョンと回遊を後押し。
- **リテンション・ループ**：デイリーチェックイン＋実績＋バッジ＋ブランド自動フォロー＋アプリ内通知で継続来訪を設計。
- **フルスタック一貫**：Payload コレクション（データ）→ サービス（ロジック）→ React UI（`LoyaltyHub`）まで単独実装。

## Tech stack / 技術棧
TypeScript · Payload CMS 3 · MongoDB · React 19 · Next.js (App Router)

## Code map / 檔案導覽
| Path | Responsibility / 役割 |
|------|------------------------|
| `src/collections/` | Payload データモデル：`Friendships` `Badges` `UserBadges` `MileTransactions`（台帳） |
| `src/lib/mile/atomic-mile.ts` | 並行安全なマイル残高更新（原子操作） |
| `src/lib/mile/mile-engine.ts` | マイル計算・ランク判定・昇格通知のコア |
| `src/lib/mile/order-mile.ts` | 注文からのマイル付与 |
| `src/lib/mile/badge-service.ts` | バッジ付与サービス |
| `src/lib/mile/{mile-config,resolve-mile-level}.ts` | 設定・ランク解決 |
| `src/lib/loyalty/check-in.ts` | デイリーチェックイン |
| `src/lib/loyalty/{referral,friends,friend-ownership}.ts` | 紹介・友だち・社会的証明 |
| `src/lib/loyalty/{achievements,achievements-config}.ts` | 実績エンジン（設定駆動） |
| `src/lib/loyalty/{auto-follow-brands,notify-inapp}.ts` | ブランド自動フォロー・アプリ内通知 |
| `src/lib/orders/reward-adjustment.ts` | 注文変更・返金時の報酬整合 |
| `src/hooks/awardRegisterMileHook.ts` | 会員登録時のマイル付与フック |
| `src/components/account/{LoyaltyHub,AchievementTracks,JourneyBadge}.tsx` | 会員フロント UI |
| `src/components/product/FriendsWhoOwn.tsx` | 商品ページの社会的証明 UI |

---
*Extracted and sanitized for portfolio use. Secrets, customer data and store identifiers removed. / 為作品集用途抽取並去敏感化，已移除金鑰・客戶資料・店家識別資訊。*
