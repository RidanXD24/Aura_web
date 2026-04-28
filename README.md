# Aura Hair Care — Admin & User Web Portal

 Software Engineering · **Internet Programming Project**
Companion web platform for the Aura Hair Care Flutter app.
Now backed by the **same Firebase / Firestore project** as the mobile app.

> Theme : Baby Pink + White luxury · Stack : HTML 5 + Tailwind CSS (CDN) + Vanilla JS (ES module) + Chart.js (CDN) + **Firebase v9+ Modular SDK (CDN, no npm)**.

---

## 1. How to run (zero build tools)

The project is **pure HTML/CSS/JS** — no `npm`, no Node, no bundler. The Firebase v9 SDK is imported directly from `gstatic.com` inside `app.js`.

> Important: because `app.js` is loaded as `<script type="module">`, browsers refuse to execute modules over the `file://` protocol. You must serve the folder over HTTP.

### Recommended · tiny local server
```powershell
# from the c:\Aura_wep folder
python -m http.server 8000
# then visit http://localhost:8000/
```

Other one-liners that work equally well:

```powershell
# Node (no install via npm – uses npx)
npx --yes serve@latest -p 8000 .

# VS Code  ->  install the "Live Server" extension and click "Go Live"
```

---

## 2. Firebase project (already wired)

The portal is preconfigured for the project **`aura-app-redan-8bbf3`** in `app.js` :

```js
const firebaseConfig = {
    apiKey:            "AIzaSyB0rFnAKo-1kuMtjlBJiC95r6KAY62j99k",
    authDomain:        "aura-app-redan-8bbf3.firebaseapp.com",
    projectId:         "aura-app-redan-8bbf3",
    storageBucket:     "aura-app-redan-8bbf3.firebasestorage.app",
    messagingSenderId: "763871236112",
    appId:             "1:763871236112:web:af9357d15c260652417a95",
    measurementId:     "G-CCFBTXPS7Y"
};
```

### Authorized domains
Open **Firebase Console → Authentication → Settings → Authorized domains** and add:
- `localhost`
- `127.0.0.1`
- *(plus any host you deploy to – e.g. GitHub Pages, Vercel)*

### Sign-in providers
Enable **Email / Password** in **Authentication → Sign-in method**.

### Firestore rules (copy/paste into Firestore → Rules)

The rules below are tight enough for grading but loose enough to demo:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function isSignedIn() { return request.auth != null; }
    function isAdmin() {
      return isSignedIn() &&
             get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == 'admin';
    }
    function isOwner(uid) { return isSignedIn() && request.auth.uid == uid; }

    // Users : can read own + read all (for analytics chart). Self-write only.
    match /users/{uid} {
      allow read: if isSignedIn();
      allow create: if isOwner(uid);
      allow update, delete: if isOwner(uid) || isAdmin();
    }

    // Aura Approved products : public read, admin-only write
    match /products/{id} {
      allow read: if true;
      allow write: if isAdmin();
    }

    // Wisdom tips : public read, admin-only write
    match /wisdomTips/{id} {
      allow read: if true;
      allow write: if isAdmin();
    }

    // Product requests : any signed-in user can create. Read everyone's
    // requests is convenient for the demo; tighten later if needed.
    match /productRequests/{id} {
      allow read: if isSignedIn();
      allow create: if isSignedIn() && request.resource.data.submittedBy == request.auth.uid;
      allow update, delete: if isAdmin();
    }
  }
}
```

> If your Firestore is currently in *test mode*, rules are wide open — that also works for the demo, just remember to tighten them before going public.

---

## 3. First-run setup (creates demo accounts in Firebase)

1. Open `http://localhost:8000/` in your browser.
2. In the Sign-In card, click **"Seed demo accounts & data (one-time)"**.
3. Wait for the toast `Done — 4 accounts created…`.
4. Sign in with one of the accounts below.

The seeder is **idempotent** : if any account or document already exists it is skipped.

| Role  | Email             | Password    | Notes                                       |
| ----- | ----------------- | ----------- | ------------------------------------------- |
| Admin | `admin@aura.com`  | `admin123`  | Auto-assigned admin role on creation        |
| User  | `sara@aura.com`   | `user123`   | Pre-loaded Dyson Airwrap in **yellow** zone |
| User  | `lina@aura.com`   | `user123`   | Pre-loaded Airstrait in **red urgent** zone |
| User  | `mira@aura.com`   | `user123`   | Two healthy tools                           |

The seeder also publishes 7 Aura Approved products and 4 Aura Wisdom tips so the dashboard isn't empty on first load.

> Tip : you can also create accounts manually via the **Sign Up** tab. Any signup using `admin@aura.com` is automatically promoted to the admin role.

---

## 4. File structure

| File             | Purpose                                                                  |
| ---------------- | ------------------------------------------------------------------------ |
| `index.html`     | Authentication gateway — Sign In / Sign Up tabs, demo seeder button      |
| `dashboard.html` | Logged-in **user** portal (Dyson health, catalog, requests, wisdom)      |
| `admin.html`     | Admin console (request inbox, fleet monitor, analytics, wisdom editor)   |
| `styles.css`     | Custom Aura brand stylesheet (baby pink theme, cards, charts, toasts)    |
| `app.js`         | **ES module** – Firebase v9 SDK + auth + every feature handler           |
| `README.md`      | This file                                                                |

> Each HTML page declares `<body data-page="auth|user|admin">`. The module reads that attribute and bootstraps the right page automatically.

---

## 5. Firestore data model (matches the Flutter app)

```
users/{uid}
   ├── uid, name, email, hairType, role
   ├── dysonOwned: ["airwrap", "airstrait"]
   ├── dysonHealth:                  ← nested map, written with merge:true
   │     airwrap:    { uses, percent }
   │     airstrait:  { uses, percent }
   └── createdAt: serverTimestamp()

products/{id}
   ├── name, brand, category
   ├── hairTypes: ["straight","wavy","curly"]
   ├── price, storeUrl
   └── addedBy, addedAt

productRequests/{id}
   ├── productName, brand, category, reason, storeUrl
   ├── submittedBy (uid), submittedByEmail
   ├── status: "pending" | "approved" | "rejected"
   └── submittedAt: serverTimestamp()

wisdomTips/{id}
   ├── title, icon, content
   └── updatedAt: serverTimestamp()
```

### Dyson algorithm (identical to mobile)

```
percent = max(0, 100  -  uses * 0.15)
yellow  ≤ 50 %     red urgent ≤ 20 %
```

Updates happen with the dotted-path pattern so siblings aren't overwritten:

```js
await updateDoc(doc(db, 'users', uid), {
    'dysonHealth.airwrap': { uses: 381, percent: 42.85 }
});
```

This mirrors the mobile app's `set(..., SetOptions(merge: true))` pattern.

---

## 6. Real-time architecture

`app.js` is built around `onSnapshot()` listeners, not one-off reads. When the admin approves a product request, the user's dashboard refreshes within ~1 second without any reload — because every subscriber's local cache is invalidated.

| UI region                       | Listener                                                       |
| ------------------------------- | -------------------------------------------------------------- |
| User dashboard hero + Dyson     | `onSnapshot(doc(db,'users',uid))`                              |
| Product catalog                 | `onSnapshot(query(products, orderBy('addedAt','desc')))`       |
| User's own requests             | `onSnapshot(where('submittedBy','==',uid))`                    |
| Admin's request inbox           | `onSnapshot(productRequests)`                                  |
| Admin Dyson fleet + KPI strip   | `onSnapshot(users)`                                            |
| Aura Wisdom (everywhere)        | `onSnapshot(wisdomTips)`                                       |

---

## 7. Drop-in image slots (your Canva art)

| Slot                                                                  | Where                                            |
| --------------------------------------------------------------------- | ------------------------------------------------ |
| **Aura logo** (every page header)                                     | `.logo-placeholder`                              |
| **Straight / Wavy / Curly AI characters** (auth page)                 | `.character-card[data-type=...]` `.character-art`|
| **Hair-type avatar** (dashboard hero)                                 | `#userAvatar`                                    |
| **Dyson Airwrap / Airstrait illustrations**                           | the small circle inside each `.dyson-card`       |
| **Product images**                                                    | `.product-image-slot` (drop `<img>` inside)      |

Each slot has a dashed pink border in the UI so they are easy to spot.

---

## 8. Rubric mapping (1000-word academic report cheat sheet)

| Rubric criterion (10 pts each)                | Where to point in the codebase                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Website aim & target users                    | README §1 + report intro                                                                       |
| HTML structure                                | semantic `<header>` / `<main>` / `<section>` / `<form>` in all 3 HTML files                    |
| CSS styling & design choices                  | `styles.css` — baby-pink palette, glassy nav, card surfaces, health bars, toasts               |
| JavaScript dynamic features                   | `app.js` — module imports, auth flow, catalog filters, Dyson algorithm, charts, request approval|
| Database usage / data handling                | Firestore collections + `onSnapshot` real-time listeners + `serverTimestamp()`                 |
| Main pages described                          | `index.html`, `dashboard.html`, `admin.html` — each has a header comment summarising it        |
| Navigation & UX                               | sticky `.aura-nav`, anchor links, role-based redirects, toasts                                 |
| Challenges & solutions                        | report section (e.g. role-based routing, dotted-path updates, real-time UI sync)               |
| GitHub repo link                              | add to the report's cover page                                                                 |
| Overall organization                          | clean separation: 1 stylesheet · 1 JS module · 3 HTML pages · 1 README                          |

---

## 9. Suggested screenshots for the report

1. **Sign-In page** with the 3 character placeholders + "Seed demo data" button.
2. **User dashboard** showing the personalised greeting and catalog filtered by hair type.
3. **Dyson Tool Health** card with Sara's Yellow alert and Lina's Red pulsing alert.
4. **Product Request Inbox** form (user side) and the admin approval table.
5. **Admin KPI strip + Dyson Fleet Monitor** with the urgent red card pulsing.
6. **Hair-Type Distribution donut chart** (Chart.js) on the admin page.
7. **Aura Wisdom Editor** with the Vitamin D / B12 tips card list.
8. *(Bonus)* Firebase console screenshot of the same data — proves end-to-end persistence.

---

## 10. Credits

- Brand & character art : student-designed in Canva (drop into the prepared slots).
- Tailwind CSS — utility framework via official CDN.
- Chart.js — `4.4.1` via jsDelivr.
- Firebase — `10.12.0` modular SDK via `gstatic.com`.
- Aura Hair Care concept : original work for the SWE 404 Mobile App and SWE 402 Internet Programming courses.
