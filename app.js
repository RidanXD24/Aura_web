/* ============================================================================
   AURA HAIR CARE  -  Frontend Logic  (app.js)   ·   FIREBASE EDITION (v2)
   ----------------------------------------------------------------------------
   This file is loaded as an ES module by the three HTML pages.

       <script type="module" src="app.js"></script>

   It uses the FIREBASE v9+ MODULAR SDK from gstatic.com and writes to the
   SAME Firestore project as the Flutter mobile app.

   FIRESTORE SCHEMA  (matches the Flutter app exactly)
   ----------------------------------------------------------------------------
     users/{uid}                       (flat fields – Flutter convention)
        ├── name             (String)
        ├── email            (String)
        ├── hair_type        (String : 'Straight' | 'Wavy' | 'Curly')
        ├── dyson_device     (String : 'Airwrap'  | 'Airstrait' | 'Both')
        ├── airwrap_health   (Number  0.0 – 1.0)
        ├── airstrait_health (Number  0.0 – 1.0)
        ├── ritual_depth, scalp_goal, streak_days, last_ritual_at, ...
        └── role             (web-only : 'user' | 'admin')

     users/{uid}/meta/cabinet          (Aura Cabinet — owned + favorites)
        ├── owned         : Array<productId>
        ├── fav           : Array<productId>
        ├── expiry_dates  : Map<productId, ISO-8601 string>
        └── updated_at    : Timestamp

     productRequests/{id}              (web-only : user suggestions)
     wisdomTips/{id}                   (web-only : editorial tips)

   The product catalog itself is BUNDLED with the Flutter app
   (AuraHairProducts.curatedProducts in product_database.dart). The web
   mirrors the same list as the FLUTTER_PRODUCTS constant below so the
   Cabinet can resolve every saved product ID.

   DYSON ALGORITHM  (matches Flutter)
        every "Used today" tap   :  health -= 0.0015          (i.e. 0.15 %)
        Yellow alert             :  health <= 0.50  (50 %)
        Red urgent alert         :  health <= 0.20  (20 %)
        Filter cleaned           :  health = 1.0
   ============================================================================ */


/* =============================================================================
   1.  FIREBASE  IMPORTS  +  INITIALISATION
   ============================================================================= */
import { initializeApp }
    from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';

import {
    getAuth,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

import {
    getFirestore,
    collection,
    doc,
    addDoc,
    setDoc,
    updateDoc,
    deleteDoc,
    deleteField,
    getDoc,
    getDocs,
    onSnapshot,
    query,
    where,
    orderBy,
    serverTimestamp,
    Timestamp
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

const firebaseConfig = {
    apiKey:            "AIzaSyB0rFnAKo-1kuMtjlBJiC95r6KAY62j99k",
    authDomain:        "aura-app-redan-8bbf3.firebaseapp.com",
    projectId:         "aura-app-redan-8bbf3",
    storageBucket:     "aura-app-redan-8bbf3.firebasestorage.app",
    messagingSenderId: "763871236112",
    appId:             "1:763871236112:web:af9357d15c260652417a95",
    measurementId:     "G-CCFBTXPS7Y"
};

const app  = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db   = getFirestore(app);


/* =============================================================================
   2.  CONSTANTS  +  THE BUNDLED FLUTTER PRODUCT DATABASE
   =============================================================================
   Mirrors  lib/product_database.dart  in the Flutter project. Identical IDs +
   metadata so cabinet entries created on mobile resolve correctly here.
   ============================================================================= */

const HAIR_TYPES   = ['Straight', 'Wavy', 'Curly'];
const DYSON_DEVICES = ['Airwrap', 'Airstrait', 'Both'];

/** -0.15 % per use, expressed on the 0.0 – 1.0 health scale */
const DYSON_USE_DEGRADATION = 0.0015;

/** Defaults chosen to match Flutter's initial profile */
const DEFAULT_HAIR_TYPE    = 'Wavy';
const DEFAULT_DYSON_DEVICE = 'Airwrap';

/* The 47 Aura-Approved products — kept in sync with Flutter.
   Schema : { id, category, name, brand, priceTier, suitableFor[], imagePath, tip } */
const FLUTTER_PRODUCTS = [
    // SHAMPOOS — Straight
    { id: 'sham_str_001', category: 'Shampoo', name: 'Bain Satin 1 Nutritive Shampoo', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Straight'], imagePath: 'assets/images/kerastase_bain_satin_shampoo.png', tip: 'Lather with lukewarm water before Airwrap — clean hair grips the barrel for a sleeker blowout.' },
    { id: 'sham_str_002', category: 'Shampoo', name: 'Après Shampoo Solid Bar', brand: 'Lush', priceTier: '$', suitableFor: ['Straight'], imagePath: 'assets/images/lush_apres_shampoo.png', tip: 'Lightweight, residue-free formula keeps straight hair from going flat under Airwrap airflow.' },
    { id: 'sham_str_003', category: 'Shampoo', name: 'Daily Frequent Use Shampoo', brand: 'Milk Shake', priceTier: '$$', suitableFor: ['Straight'], imagePath: 'assets/images/milkshake_daily_shampoo.png', tip: 'Ultra-gentle milk protein keeps the natural oils Airstrait relies on for smooth gliding.' },

    // SHAMPOOS — Wavy
    { id: 'sham_wav_001', category: 'Shampoo', name: 'Bain Hydra-Fortifiant Shampoo', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Wavy'], imagePath: 'assets/images/kerastase_hydra_fortifiant_shampoo.png', tip: 'Alternate with a co-wash weekly — clean scalp = even Airwrap diffusing.' },
    { id: 'sham_wav_002', category: 'Shampoo', name: 'Honey I Washed My Hair Shampoo Bar', brand: 'Lush', priceTier: '$', suitableFor: ['Wavy'], imagePath: 'assets/images/lush_honey_shampoo.png', tip: 'Honey + propolis adds slip so wavy hair detangles in the shower, preserving wave pattern.' },
    { id: 'sham_wav_003', category: 'Shampoo', name: 'Integrity Nourishing Shampoo', brand: 'Milk Shake', priceTier: '$$', suitableFor: ['Wavy'], imagePath: 'assets/images/milkshake_integrity_shampoo.png', tip: 'Quinoa proteins strengthen mid-lengths against repeated barrel-styling tension.' },

    // SHAMPOOS — Curly
    { id: 'sham_cur_001', category: 'Shampoo', name: 'Curl Manifesto Bain Hydratation Douceur', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Curly'], imagePath: 'assets/images/kerastase_curl_manifesto_shampoo.png', tip: 'Shampoo upright, rinse with cool water to seal the cuticle before Airwrap diffusing.' },
    { id: 'sham_cur_002', category: 'Shampoo', name: 'Trichomania Creamy Coconut Shampoo', brand: 'Lush', priceTier: '$', suitableFor: ['Curly'], imagePath: 'assets/images/lush_trichomania_shampoo.png', tip: 'Creamy co-wash on soaking-wet hair, scrunch upward to keep curl pattern.' },
    { id: 'sham_cur_003', category: 'Shampoo', name: 'Incredible Milk Shampoo Delicate', brand: 'Milk Shake', priceTier: '$$', suitableFor: ['Curly'], imagePath: 'assets/images/milkshake_incredible_shampoo.png', tip: 'Sulfate-free retains curl moisture — start Airwrap diffuser on the lowest heat.' },

    // CONDITIONERS — Straight
    { id: 'cond_str_001', category: 'Conditioner', name: 'Fondant Magistral Conditioner', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Straight'], imagePath: 'assets/images/kerastase_fondant_magistral_conditioner.png', tip: 'Mid-length to ends only, rinse after 2 min — too much slip stops barrels gripping.' },
    { id: 'cond_str_002', category: 'Conditioner', name: 'Après Conditioner Bar', brand: 'Lush', priceTier: '$', suitableFor: ['Straight'], imagePath: 'assets/images/lush_apres_conditioner.png', tip: 'Smooth ear-to-tip; rinses clean leaving texture for Airstrait plates to grip.' },

    // CONDITIONERS — Wavy
    { id: 'cond_wav_001', category: 'Conditioner', name: 'Chroma Absolu Fondant Soin Éclat', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Wavy'], imagePath: 'assets/images/kerastase_chroma_absolu_conditioner.png', tip: 'Leave 3–5 min for elasticity — bouncier waves after Airwrap heat.' },
    { id: 'cond_wav_002', category: 'Conditioner', name: 'Vegan Hair Conditioner Moisturising', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['Wavy'], imagePath: 'assets/images/yves_rocher_vegan_conditioner.png', tip: 'Aloe + plant glycerin detangles wavy hair lightly. Towel-blot then diffuse.' },

    // CONDITIONERS — Curly
    { id: 'cond_cur_001', category: 'Conditioner', name: 'Curl Manifesto Fondant Hydratation Essentielle', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Curly'], imagePath: 'assets/images/kerastase_curl_manifesto_conditioner.png', tip: 'Squish-to-condish for max clumping before Airwrap diffuser.' },
    { id: 'cond_cur_002', category: 'Conditioner', name: 'Botanical Hair Conditioner Curl Defining', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['Curly'], imagePath: 'assets/images/yves_rocher_botanical_conditioner.png', tip: 'Castor + shea slip — finger-detangle in the shower.' },

    // SCALP SERUMS
    { id: 'serum_scl_001', category: 'Scalp Serum', name: 'Salicylic Acid 2% Solution', brand: 'The Ordinary', priceTier: '$', suitableFor: ['All'], imagePath: 'assets/images/ordinary_salicylic_acid_serum.png', tip: 'Apply night before wash day to dissolve buildup before Airwrap diffusing.' },
    { id: 'serum_scl_002', category: 'Scalp Serum', name: 'Multi-Peptide Serum for Hair Density', brand: 'The Ordinary', priceTier: '$', suitableFor: ['All'], imagePath: 'assets/images/ordinary_multi_peptide_serum.png', tip: 'Massage on non-wash days — never apply directly before Airwrap heat.' },

    // HAIR OILS — All
    { id: 'oil_all_001', category: 'Hair Oil', name: 'Honey Infused Hair Oil', brand: 'Gisou', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/gisou_honey_hair_oil.png', tip: '2–3 drops on dry hair AFTER Airwrap, focused on ends only.' },
    { id: 'oil_all_002', category: 'Hair Oil', name: 'HoliRoots Pre-Wash Hair Oil', brand: 'Fable & Mane', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/fable_mane_holiroots_oil.png', tip: 'Apply 30 min pre-wash — protective layer reduces Airwrap heat transfer.' },
    { id: 'oil_all_003', category: 'Hair Oil', name: 'Elixir Ultime Original Hair Oil', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/kerastase_elixir_ultime_oil.png', tip: 'High-MW oil safe before heat — sits on cuticle under Dyson airflow.' },

    // HEAT PROTECTION
    { id: 'heat_001', category: 'Heat Protection', name: 'Nectar Thermique Blow-Dry Primer', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/kerastase_nectar_thermique.png', tip: 'Comb through towel-dried hair — even shield rated to 230 °C.' },
    { id: 'heat_002', category: 'Heat Protection', name: 'Curl Manifesto Crème de Jour Fondamentale', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Curly','Wavy'], imagePath: 'assets/images/kerastase_curl_manifesto_creme.png', tip: 'Curl cream + heat shield in one — frizz-barrier polymer activates with heat.' },

    // MOUSSE
    { id: 'mousse_001', category: 'Mousse', name: 'Couture Mousse Volume', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/kerastase_couture_mousse.png', tip: 'Golf-ball amount on damp hair before Airwrap volumising brush.' },
    { id: 'mousse_002', category: 'Mousse', name: 'Curl Manifesto Mousse Définition Essentielle', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['Curly','Wavy'], imagePath: 'assets/images/kerastase_curl_manifesto_mousse.png', tip: 'Scrunch through wet curls before diffusing — break the cast once cool.' },

    // GEL
    { id: 'gel_001', category: 'Gel', name: 'L.A. Hold Styling Gel', brand: 'Giovanni', priceTier: '$', suitableFor: ['Straight','Wavy','Curly'], imagePath: 'assets/images/giovanni_la_hold_gel.png', tip: 'Extreme hold with shine — locks the smoothing effect.' },
    { id: 'gel_002', category: 'Gel', name: 'Flaxseed Styling Gel', brand: 'Milk Shake', priceTier: '$$', suitableFor: ['Curly'], imagePath: 'assets/images/milkshake_flaxseed_gel.png', tip: 'Plop 15 min pre-Airwrap diffuse — flax polymers flex with the curl.' },

    // LUXURY ADDITIONS
    { id: 'kerastase_genesis_serum', category: 'Scalp Serum', name: 'Genesis Anti Hair-Fall Serum', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/kerastase_genesis_serum.jpg', tip: 'Apply to clean scalp section by section, massage 1 minute.' },
    { id: 'kerastase_specifique_night', category: 'Scalp Serum', name: 'Spécifique Anti-Dandruff Night Serum', brand: 'Kérastase', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/kerastase_specifique_night.jpg', tip: 'Overnight dandruff treatment for itch-prone zones.' },
    { id: 'yr_dandruff_serum', category: 'Scalp Serum', name: 'Anti-Dandruff Scalp Serum', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['All'], imagePath: 'assets/images/yr_dandruff_serum.jpg', tip: 'Tap into part lines — daily comfort without heaviness.' },
    { id: 'yr_shampoo_oily', category: 'Shampoo', name: 'Purifying Shampoo Oily Scalp', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/yr_shampoo_oily.jpg', tip: 'Massage scalp 45–60 s; conditioner only on lengths.' },
    { id: 'yr_cond_oily', category: 'Conditioner', name: 'Balancing Conditioner Oily Scalp', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/yr_cond_oily.jpg', tip: 'Coin-sized amount below the jawline only.' },
    { id: 'yr_shampoo_repair', category: 'Shampoo', name: 'Repair Shampoo', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['All'], imagePath: 'assets/images/yr_shampoo_repair.jpg', tip: 'Lather twice on heavy oil days; lukewarm water.' },
    { id: 'yr_cond_repair', category: 'Conditioner', name: 'Repair Conditioner', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['All'], imagePath: 'assets/images/yr_cond_repair.jpg', tip: 'Finger-detangle in shower; leave 2–3 min.' },
    { id: 'yr_shampoo_volume', category: 'Shampoo', name: 'Volume Shampoo', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/yr_shampoo_volume.jpg', tip: 'Concentrate at scalp; pair with mousse for lift.' },
    { id: 'yr_cond_volume', category: 'Conditioner', name: 'Volume Conditioner', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/yr_cond_volume.jpg', tip: 'Tiny coin on ends only for buoyant lengths.' },
    { id: 'yr_mask_hydration', category: 'Mask', name: 'Hydration Hair Mask', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['All'], imagePath: 'assets/images/yr_mask_hydration.jpg', tip: '5–10 min under a warm towel for deeper absorption.' },
    { id: 'yr_heat_protectant', category: 'Heat Protection', name: 'Botanical Heat Protectant', brand: 'Yves Rocher', priceTier: '$', suitableFor: ['All'], imagePath: 'assets/images/yr_heat_protectant.jpg', tip: 'Mist section by section on damp hair before any Dyson tool.' },
    { id: 'body_shop_tea_tree_scrub', category: 'Scalp Scrub', name: 'Tea Tree Purifying Scalp Scrub', brand: 'The Body Shop', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/body_shop_tea_tree_scrub.jpg', tip: 'Pre-shampoo 60-second massage to clear buildup.' },
    { id: 'body_shop_banana_mask', category: 'Mask', name: 'Banana Truly Nourishing Hair Mask', brand: 'The Body Shop', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/body_shop_banana_mask.jpg', tip: 'Mid-length to ends, leave 7+ min, rinse cold for shine.' },
    { id: 'gisou_shampoo', category: 'Shampoo', name: 'Honey Infused Hair Wash Shampoo', brand: 'Gisou', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/gisou_shampoo.jpg', tip: 'Emulsify in wet hands, apply at scalp first.' },
    { id: 'gisou_cond', category: 'Conditioner', name: 'Honey Infused Conditioner', brand: 'Gisou', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/gisou_cond.jpg', tip: 'Generous on lengths, finger-comb while rinsing.' },
    { id: 'gisou_mask', category: 'Mask', name: 'Honey Infused Hair Mask', brand: 'Gisou', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/gisou_mask.jpg', tip: 'Once weekly, leave 10 min, gentle towel dry.' },
    { id: 'gisou_leave_in', category: 'Leave-in Conditioner', name: 'Honey Infused Leave-In Conditioner', brand: 'Gisou', priceTier: '$$$', suitableFor: ['All'], imagePath: 'assets/images/gisou_leave_in.jpg', tip: 'Mist on damp ends; skip if using Super Milk.' },
    { id: 'limas_mask', category: 'Mask', name: 'Nourishing Hair Mask', brand: 'Limas', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/limas_mask.jpg', tip: 'Clip up for 5–8 min then rinse fully.' },
    { id: 'limas_oil_serum', category: 'Hair Oil', name: 'Oil Serum', brand: 'Limas', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/limas_oil_serum.jpg', tip: '1–2 drops between palms, press into ends.' },
    { id: 'lush_super_milk', category: 'Leave-in Conditioner', name: 'Super Milk Conditioning Spray', brand: 'Lush', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/lush_super_milk.jpg', tip: 'Spray on damp hair, scrunch lightly for natural texture.' },
    { id: 'lush_roots_treatment', category: 'Pre-Shower Treatment', name: 'Roots Scalp Treatment', brand: 'Lush', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/lush_roots_treatment.jpg', tip: 'Pre-wash 10–15 min then shampoo thoroughly.' },
    { id: 'lush_hsuan_mask', category: 'Pre-Shower Treatment', name: "H'Suan Wen Hua Hair Treatment", brand: 'Lush', priceTier: '$$', suitableFor: ['All'], imagePath: 'assets/images/lush_hsuan_mask.jpg', tip: 'Pre-shampoo lengths-only treatment, 15–20 min.' },
    { id: 'lush_revive_moisturizer', category: 'Leave-in Conditioner', name: 'Revive Hair Moisturizer', brand: 'Lush', priceTier: '$$', suitableFor: ['Curly'], imagePath: 'assets/images/lush_revive_moisturizer.jpg', tip: 'On very damp curls, scrunch upward for definition.' },
    { id: 'yumi_beauty_mousse', category: 'Mousse', name: 'Styling Mousse', brand: 'Yumi Beauty', priceTier: '$$', suitableFor: ['Wavy','Curly'], imagePath: 'assets/images/yumi_beauty_mousse.jpg', tip: 'Apply damp, rake then scrunch; diffuse low for body.' },
    { id: 'milkshake_mousse', category: 'Mousse', name: 'Lifestyling Volumizing Mousse', brand: 'Milk Shake', priceTier: '$$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/milkshake_mousse.jpg', tip: 'Roots to mid-lengths; directional lift while drying.' },
    { id: 'shea_moisture_gel', category: 'Gel', name: 'Curl Defining Styling Gel', brand: 'Shea Moisture', priceTier: '$$', suitableFor: ['Wavy','Curly'], imagePath: 'assets/images/shea_moisture_gel.jpg', tip: 'Apply on damp sections, scrunch then break cast with oil drop.' },
    { id: 'color_wow_hairspray', category: 'Hairspray', name: 'Style on Steroids Hairspray', brand: 'Color Wow', priceTier: '$$$', suitableFor: ['Straight','Wavy'], imagePath: 'assets/images/color_wow_hairspray.jpg', tip: 'Mist 20–25 cm post-styling — touchable hold.' }
];

/** Quick lookup by id (used by cabinet) */
const PRODUCT_BY_ID = Object.fromEntries(FLUTTER_PRODUCTS.map(p => [p.id, p]));


/* =============================================================================
   3.  IN-MEMORY CACHE  (filled by real-time Firestore listeners)
   ============================================================================= */
const Cache = {
    me:              null,   // current user's profile document
    cabinet:         { owned: [], fav: [], expiry_dates: {} },
    users:           [],     // admin only — full list for fleet + analytics
    productRequests: [],
    wisdomTips:      [],
    pendingProducts: []      // admin-only "next mobile drop" staging collection
};

const unsubs = [];
function clearListeners() {
    while (unsubs.length) { try { unsubs.pop()(); } catch (_) {} }
}


/* =============================================================================
   4.  GENERIC UTILITIES
   ============================================================================= */

const round1 = n => Math.round(n * 10) / 10;

/** Clamp 0..1 health to a friendly percent string for the UI */
function healthPct(h) {
    if (h == null) return 100;
    return round1(Math.max(0, Math.min(1, h)) * 100);
}

/** Map 0..1 health to a warning level (matches the Flutter thresholds) */
function healthLevel(h) {
    if (h == null) return 'healthy';
    if (h <= 0.20) return 'red';
    if (h <= 0.50) return 'yellow';
    return 'healthy';
}

/** Days until an ISO date (negative if expired) */
function daysUntil(isoStr) {
    if (!isoStr) return null;
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return null;
    const now = new Date();
    return Math.ceil((d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function expiryStatus(days) {
    if (days == null)   return { cls: 'neutral', label: '—' };
    if (days < 0)       return { cls: 'red',     label: `Expired ${-days}d ago` };
    if (days <= 30)     return { cls: 'red',     label: `${days} day${days === 1 ? '' : 's'} left` };
    if (days <= 60)     return { cls: 'yellow',  label: `${days} days left` };
    return                     { cls: 'healthy', label: `${days} days left` };
}

function toast(msg, type = 'info') {
    const root = document.getElementById('toastRoot');
    if (!root) { console.log('[toast]', msg); return; }
    const node = document.createElement('div');
    node.className = 'toast ' + type;
    node.textContent = msg;
    root.appendChild(node);
    setTimeout(() => {
        node.style.transition = 'opacity .3s';
        node.style.opacity = 0;
        setTimeout(() => node.remove(), 300);
    }, 2800);
}

function el(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html.trim();
    return tpl.content.firstElementChild;
}

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function tsToIso(t) {
    if (!t) return '';
    if (typeof t === 'string') return t;
    if (t instanceof Timestamp) return t.toDate().toISOString();
    if (t.toDate) return t.toDate().toISOString();
    return new Date(t).toISOString();
}

function fbError(e) {
    const code = (e && e.code) || '';
    const map = {
        'auth/invalid-credential':     'Email or password is incorrect.',
        'auth/wrong-password':         'Email or password is incorrect.',
        'auth/user-not-found':         'No account exists for this email.',
        'auth/email-already-in-use':   'That email is already registered.',
        'auth/weak-password':          'Password must be at least 6 characters.',
        'auth/invalid-email':          'Please enter a valid email.',
        'auth/network-request-failed': 'Network error – check your connection.'
    };
    return map[code] || (e && e.message) || 'Something went wrong.';
}

/** Whether a Dyson device entry is owned (mirrors Flutter "Both" rule). */
function ownsAirwrap(dysonDevice)   { return dysonDevice === 'Airwrap'   || dysonDevice === 'Both'; }
function ownsAirstrait(dysonDevice) { return dysonDevice === 'Airstrait' || dysonDevice === 'Both'; }

/** Returns the list of Dyson devices the user actually owns. */
function ownedDevices(profile) {
    const out = [];
    if (ownsAirwrap(profile.dyson_device))   out.push('Airwrap');
    if (ownsAirstrait(profile.dyson_device)) out.push('Airstrait');
    return out;
}


/* =============================================================================
   5.  AUTHENTICATION
   ============================================================================= */

async function handleSignIn(ev) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const email = (f.get('email') || '').trim();
    const password = f.get('password');
    try {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        const profile = await ensureProfile(cred.user);
        toast('Welcome back, ' + (profile.name || cred.user.email) + '!', 'success');
        setTimeout(() => {
            window.location.href = profile.role === 'admin' ? 'admin.html' : 'dashboard.html';
        }, 500);
    } catch (e) {
        toast(fbError(e), 'error');
    }
    return false;
}

async function handleSignUp(ev) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const email     = (f.get('email') || '').trim();
    const password  = f.get('password');
    const name      = (f.get('name') || '').trim();
    const hairType  = f.get('hair_type');
    const dysonDev  = f.get('dyson_device') || DEFAULT_DYSON_DEVICE;

    if (!HAIR_TYPES.includes(hairType)) {
        toast('Please choose your hair type.', 'error');
        return false;
    }
    if ((password || '').length < 6) {
        toast('Password must be at least 6 characters.', 'error');
        return false;
    }

    try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        const uid  = cred.user.uid;

        // Convention: admin@aura.com is auto-promoted to the admin role on first signup.
        const role = email.toLowerCase() === 'admin@aura.com' ? 'admin' : 'user';

        // Build a profile that matches the Flutter app's exact field names.
        const profile = {
            uid,
            name,
            email,
            hair_type:        hairType,
            dyson_device:     dysonDev,
            airwrap_health:   1.0,
            airstrait_health: 1.0,
            ritual_depth:     'Ultimate',
            scalp_goal:       null,
            streak_days:      0,
            notification_prompted: false,
            role,
            createdAt:        serverTimestamp()
        };
        await setDoc(doc(db, 'users', uid), profile, { merge: true });

        // Initialise an empty cabinet doc so the listener fires immediately.
        await setDoc(doc(db, 'users', uid, 'meta', 'cabinet'), {
            owned: [],
            fav: [],
            expiry_dates: {},
            updated_at: serverTimestamp()
        }, { merge: true });

        toast('Account created. Welcome to Aura!', 'success');
        setTimeout(() => {
            window.location.href = role === 'admin' ? 'admin.html' : 'dashboard.html';
        }, 500);
    } catch (e) {
        toast(fbError(e), 'error');
    }
    return false;
}

/**
 * Make sure the signed-in user has a Firestore profile + handle the data
 * migration from the OLD (web-only, lowercase) schema to the FLUTTER schema.
 * Old fields like {hairType, dysonOwned, dysonHealth.airwrap.percent} are
 * detected and rewritten into {hair_type, dyson_device, airwrap_health, ...}.
 */
async function ensureProfile(fbUser) {
    const ref = doc(db, 'users', fbUser.uid);
    const snap = await getDoc(ref);

    if (!snap.exists()) {
        // Brand-new user — create a baseline doc.
        const role = (fbUser.email || '').toLowerCase() === 'admin@aura.com' ? 'admin' : 'user';
        const profile = {
            uid:               fbUser.uid,
            name:              fbUser.displayName || (fbUser.email || '').split('@')[0],
            email:             fbUser.email || '',
            hair_type:         DEFAULT_HAIR_TYPE,
            dyson_device:      DEFAULT_DYSON_DEVICE,
            airwrap_health:    1.0,
            airstrait_health:  1.0,
            ritual_depth:      'Ultimate',
            scalp_goal:        null,
            streak_days:       0,
            role,
            createdAt:         serverTimestamp()
        };
        await setDoc(ref, profile, { merge: true });
        return profile;
    }

    let data = snap.data();
    const migrationPatch = {};

    // 1) hair_type from legacy "hairType"
    if (data.hair_type == null && data.hairType) {
        const norm = String(data.hairType).charAt(0).toUpperCase() + String(data.hairType).slice(1).toLowerCase();
        migrationPatch.hair_type = HAIR_TYPES.includes(norm) ? norm : DEFAULT_HAIR_TYPE;
        migrationPatch.hairType  = deleteField();
    }

    // 2) dyson_device from legacy "dysonOwned"
    if (data.dyson_device == null) {
        const owned = Array.isArray(data.dysonOwned) ? data.dysonOwned : [];
        let device = DEFAULT_DYSON_DEVICE;
        const hasAW = owned.some(t => /airwrap/i.test(t));
        const hasAS = owned.some(t => /airstrait/i.test(t));
        if (hasAW && hasAS)      device = 'Both';
        else if (hasAS)          device = 'Airstrait';
        else if (hasAW)          device = 'Airwrap';
        migrationPatch.dyson_device = device;
        if (Array.isArray(data.dysonOwned)) migrationPatch.dysonOwned = deleteField();
    }

    // 3) airwrap_health / airstrait_health from legacy nested "dysonHealth.*"
    if (data.airwrap_health == null) {
        const legacy = data.dysonHealth && data.dysonHealth.airwrap;
        if (legacy && typeof legacy.percent === 'number') {
            migrationPatch.airwrap_health = Math.max(0, Math.min(1, legacy.percent / 100));
        } else {
            migrationPatch.airwrap_health = 1.0;
        }
    }
    if (data.airstrait_health == null) {
        const legacy = data.dysonHealth && data.dysonHealth.airstrait;
        if (legacy && typeof legacy.percent === 'number') {
            migrationPatch.airstrait_health = Math.max(0, Math.min(1, legacy.percent / 100));
        } else {
            migrationPatch.airstrait_health = 1.0;
        }
    }
    if (data.dysonHealth) migrationPatch.dysonHealth = deleteField();

    // 4) Ensure email is captured for admin views
    if (!data.email && fbUser.email) migrationPatch.email = fbUser.email;

    if (Object.keys(migrationPatch).length) {
        await updateDoc(ref, migrationPatch);
        // Refresh the local copy so callers see the migrated fields.
        data = (await getDoc(ref)).data();
    }

    return { uid: fbUser.uid, ...data };
}

async function handleForgotPassword() {
    const email = prompt('Enter your account email and we will send a Firebase reset link:');
    if (!email) return;
    try {
        await sendPasswordResetEmail(auth, email.trim());
        toast('Password reset email sent.', 'success');
    } catch (e) {
        toast(fbError(e), 'error');
    }
}

async function logout() {
    clearListeners();
    try { await signOut(auth); } catch (_) {}
    window.location.href = 'index.html';
}

function switchAuthTab(which) {
    const inForm = document.getElementById('signInForm');
    const upForm = document.getElementById('signUpForm');
    const inTab  = document.getElementById('tabSignIn');
    const upTab  = document.getElementById('tabSignUp');
    if (which === 'signup') {
        inForm.classList.add('hidden'); upForm.classList.remove('hidden');
        upTab.classList.add('auth-tab-active'); inTab.classList.remove('auth-tab-active');
    } else {
        upForm.classList.add('hidden'); inForm.classList.remove('hidden');
        inTab.classList.add('auth-tab-active'); upTab.classList.remove('auth-tab-active');
    }
}


/* =============================================================================
   6.  REAL-TIME SUBSCRIPTIONS
   ============================================================================= */

function subscribeToMe(uid, onChange) {
    const unsub = onSnapshot(doc(db, 'users', uid), snap => {
        if (snap.exists()) {
            Cache.me = { uid, ...snap.data() };
            onChange && onChange();
        }
    }, err => console.warn('me listener:', err));
    unsubs.push(unsub);
}

function subscribeToCabinet(uid, onChange) {
    const unsub = onSnapshot(doc(db, 'users', uid, 'meta', 'cabinet'), snap => {
        if (snap.exists()) {
            const d = snap.data() || {};
            Cache.cabinet = {
                owned:        Array.isArray(d.owned) ? d.owned : [],
                fav:          Array.isArray(d.fav)   ? d.fav   : [],
                expiry_dates: d.expiry_dates || {}
            };
        } else {
            Cache.cabinet = { owned: [], fav: [], expiry_dates: {} };
        }
        onChange && onChange();
    }, err => console.warn('cabinet listener:', err));
    unsubs.push(unsub);
}

/**
 * Subscribe to /productRequests and refresh on every change.
 *
 * IMPORTANT: when filterByUid is provided we ONLY use a single `where`
 * clause and intentionally skip `orderBy`. A `where` + `orderBy` on
 * different fields requires a composite Firestore index, and without one
 * the listener silently errors — which is exactly why "My Requests"
 * was rendering blank. Sorting is performed client-side instead
 * (see renderUserRequests).
 */
function subscribeToProductRequests(filterByUid, onChange) {
    const baseQ = filterByUid
        ? query(collection(db, 'productRequests'), where('submittedBy', '==', filterByUid))
        : query(collection(db, 'productRequests'), orderBy('submittedAt', 'desc'));

    const unsub = onSnapshot(
        baseQ,
        snap => {
            Cache.productRequests = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            onChange && onChange();
        },
        err => {
            console.warn('productRequests listener:', err);
            // Surface the failure on the user dashboard rather than leaving
            // the panel mysteriously empty. Admin panel re-renders elsewhere.
            const wrap = document.getElementById('myRequestsList');
            if (wrap && filterByUid) {
                wrap.innerHTML = `<div class="empty-state">
                    Could not load your requests right now (${esc(err.code || 'error')}).
                    Submitted requests are still saved — try refreshing.
                </div>`;
            }
        }
    );
    unsubs.push(unsub);
}

function subscribeToWisdom(onChange) {
    const q = query(collection(db, 'wisdomTips'), orderBy('updatedAt', 'desc'));
    const unsub = onSnapshot(q, snap => {
        Cache.wisdomTips = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        onChange && onChange();
    }, err => console.warn('wisdom listener:', err));
    unsubs.push(unsub);
}

function subscribeToUsers(onChange) {
    const unsub = onSnapshot(collection(db, 'users'), snap => {
        Cache.users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        onChange && onChange();
    }, err => console.warn('users listener:', err));
    unsubs.push(unsub);
}

function subscribeToPendingProducts(onChange) {
    const q = query(collection(db, 'products'), orderBy('addedAt', 'desc'));
    const unsub = onSnapshot(q, snap => {
        Cache.pendingProducts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        onChange && onChange();
    }, err => console.warn('pending products listener:', err));
    unsubs.push(unsub);
}


/* =============================================================================
   7.  PAGE BOOTSTRAPPERS
   ============================================================================= */

/* ---------- Image Lightbox -----------------------------------------------
   Clicking the Aura logo or a hair-type character photo opens a full-screen
   blurred overlay with a zoomed-in copy of the image. Clicking anywhere on
   the backdrop closes it. The overlay element is created lazily once and
   re-used. Listeners are attached via event delegation on <body>, so it
   works for elements added later (e.g. dashboard hero images).
*/
function ensureLightbox() {
    let backdrop = document.getElementById('auraLightbox');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'auraLightbox';
    backdrop.className = 'aura-lightbox-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Image preview');
    backdrop.innerHTML = `
        <img class="aura-lightbox-img" alt="" />
        <span class="aura-lightbox-hint">click anywhere to close</span>
    `;
    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', closeLightbox);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && backdrop.classList.contains('is-open')) {
            closeLightbox();
        }
    });
    return backdrop;
}

function openLightbox(src, alt) {
    if (!src) return;
    const backdrop = ensureLightbox();
    const img = backdrop.querySelector('.aura-lightbox-img');
    img.src = src;
    img.alt = alt || '';
    backdrop.classList.add('is-open');
    document.body.style.overflow = 'hidden';
}

function closeLightbox() {
    const backdrop = document.getElementById('auraLightbox');
    if (!backdrop) return;
    backdrop.classList.remove('is-open');
    document.body.style.overflow = '';
}

/**
 * Wire up a single delegated click handler that opens the lightbox for
 * any element matching `.aura-logo` or `.character-img`. Idempotent — only
 * binds once per page load thanks to the `__auraLightboxBound` flag.
 */
function bindLightboxTriggers() {
    if (document.body.__auraLightboxBound) return;
    document.body.__auraLightboxBound = true;
    document.body.addEventListener('click', (e) => {
        const trigger = e.target.closest('.aura-logo, .character-img');
        if (!trigger) return;
        // Don't hijack clicks on links / buttons that happen to wrap the image.
        if (trigger.closest('a[href]')) return;
        e.preventDefault();
        openLightbox(trigger.getAttribute('src'), trigger.getAttribute('alt'));
    });
}

async function boot(mode) {
    bindLightboxTriggers();

    if (mode === 'auth') {
        onAuthStateChanged(auth, async user => {
            if (!user) return;
            try {
                const profile = await ensureProfile(user);
                window.location.href = profile.role === 'admin' ? 'admin.html' : 'dashboard.html';
            } catch (_) {}
        });
        return;
    }

    onAuthStateChanged(auth, async user => {
        if (!user) {
            window.location.href = 'index.html';
            return;
        }
        try {
            const profile = await ensureProfile(user);
            Cache.me = profile;

            const navName = document.getElementById('navUserName');
            if (navName) navName.textContent = profile.name || user.email;

            if (mode === 'admin') {
                if (profile.role !== 'admin') {
                    toast('Admin access only.', 'error');
                    setTimeout(() => window.location.href = 'dashboard.html', 700);
                    return;
                }
                bootAdmin();
            } else {
                bootUser(profile);
            }
        } catch (e) {
            console.error(e);
            toast('Failed to load profile.', 'error');
        }
    });
}

function bootUser(profile) {
    document.getElementById('heroName').textContent = profile.name;
    document.getElementById('heroHairType').textContent = (profile.hair_type || 'Wavy').toLowerCase() + ' hair';
    document.getElementById('userAvatarLabel').textContent = profile.hair_type || 'Wavy';
    document.getElementById('userAvatar').innerHTML = avatarSvg(profile.hair_type);

    subscribeToMe(profile.uid, () => {
        Cache.me = Cache.me || profile;
        renderUserDysonHealth(Cache.me);
        // Filter cards rely on Cache.me.hair_type — re-render
        renderUserCatalog(currentCatalogFilter());
        renderCabinet(currentCabinetTab());
        renderRoutineSuggestions();
    });
    subscribeToCabinet(profile.uid, () => {
        renderCabinet(currentCabinetTab());
        renderUserCatalog(currentCatalogFilter()); // hearts/checks update inline
        renderRoutineSuggestions();                // owned/fav promotion updates live
    });
    // Paint the empty state synchronously so the "My Requests" panel never
    // looks broken while we wait for the first onSnapshot tick.
    renderUserRequests(profile.uid);
    subscribeToProductRequests(profile.uid, () => renderUserRequests(profile.uid));
    subscribeToWisdom(() => renderWisdom('userView'));
    subscribeToUsers(() => renderHairChart('userHairChart', 'analyticsLegend'));

    wireCatalogFilters();
    wireCabinetTabs();
}

function bootAdmin() {
    subscribeToUsers(() => {
        renderKpiStrip();
        renderFleet();
        renderHairChart('adminHairChart', 'adminAnalyticsLegend');
    });
    subscribeToPendingProducts(() => {
        renderKpiStrip();
        renderCatalogTable();
    });
    subscribeToProductRequests(null, () => {
        renderKpiStrip();
        renderRequestsTable(currentRequestFilter());
    });
    subscribeToWisdom(() => renderWisdom('adminView'));

    wireRequestFilters();
}

function currentCatalogFilter() {
    const btn = document.querySelector('#catalogFilters .filter-chip-active');
    return btn ? btn.dataset.filter : 'all';
}
function currentCabinetTab() {
    const btn = document.querySelector('#cabinetTabs .filter-chip-active');
    return btn ? btn.dataset.tab : 'owned';
}
function currentRequestFilter() {
    const btn = document.querySelector('[data-req-filter].filter-chip-active');
    return btn ? btn.dataset.reqFilter : 'pending';
}


/* =============================================================================
   8.  USER DASHBOARD RENDERING
   ============================================================================= */

/* ---------- Dyson Health (User) -------------------------------------------- */
function renderUserDysonHealth(me) {
    const grid = document.getElementById('dysonGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const devices = ownedDevices(me);
    if (!devices.length) {
        grid.innerHTML = '<div class="empty-state">No Dyson tools registered on your profile.</div>';
        return;
    }

    devices.forEach(device => {
        const fieldKey = device === 'Airwrap' ? 'airwrap_health' : 'airstrait_health';
        const health   = typeof me[fieldKey] === 'number' ? me[fieldKey] : 1.0;
        const pct      = healthPct(health);
        const lvl      = healthLevel(health);

        const card = el(`
            <div class="dyson-card alert-${lvl === 'healthy' ? 'none' : lvl}">
                <div class="flex items-center justify-between">
                    <div>
                        <p class="text-xs uppercase tracking-widest text-aura-charcoal/60">Dyson</p>
                        <h4 class="font-serif text-lg font-bold">${esc(device)}</h4>
                    </div>
                    <!-- TOOL ILLUSTRATION SLOT — replace with <img src="assets/${device.toLowerCase()}.png"/> -->
                    <div class="w-12 h-12 rounded-full bg-aura-blush grid place-items-center text-xs font-semibold text-aura-rose">
                        ${device === 'Airwrap' ? 'AW' : 'AS'}
                    </div>
                </div>

                <div class="health-label">
                    <span class="text-xs text-aura-charcoal/60">Filter health</span>
                    <span class="health-pct ${lvl}">${pct}%</span>
                </div>
                <div class="health-bar">
                    <div class="health-bar-fill ${lvl}" style="width:${pct}%"></div>
                </div>
                <p class="text-xs text-aura-charcoal/60 mt-2">
                    ${fieldKey} = ${health.toFixed(4)} · −0.15% per use
                </p>

                ${lvl === 'yellow' ? `
                  <div class="alert-banner yellow">
                      ⚠️ Yellow alert -- consider rinsing the filter soon.
                  </div>` : ''}
                ${lvl === 'red' ? `
                  <div class="alert-banner red">
                      🚨 URGENT -- clean the filter now to prevent damage.
                  </div>` : ''}

                <div class="flex gap-2 mt-3">
                    <button class="aura-btn-ghost flex-1" data-action="use" data-device="${esc(device)}">
                        + Used today
                    </button>
                    <button class="aura-btn-ghost flex-1" data-action="reset" data-device="${esc(device)}">
                        Filter cleaned
                    </button>
                </div>
            </div>
        `);

        card.querySelector('[data-action="use"]').addEventListener('click', () => logDysonUse(me.uid, device));
        card.querySelector('[data-action="reset"]').addEventListener('click', async () => {
            if (!confirm('Confirm: did you fully clean the ' + device + ' filter?')) return;
            try {
                await updateDoc(doc(db, 'users', me.uid), { [fieldKey]: 1.0 });
                toast('Filter health reset to 100%.', 'success');
            } catch (e) { toast(fbError(e), 'error'); }
        });

        grid.appendChild(card);
    });
}

/** Subtract DYSON_USE_DEGRADATION (=0.0015 i.e. 0.15%) from the right field.
    Writes ONLY the affected field thanks to updateDoc → siblings are preserved
    (same merge-friendly pattern used by the Flutter ProfileService). */
async function logDysonUse(uid, device) {
    try {
        const fieldKey = device === 'Airwrap' ? 'airwrap_health' : 'airstrait_health';
        const ref = doc(db, 'users', uid);
        const snap = await getDoc(ref);
        const cur  = (snap.data() || {})[fieldKey];
        const before = typeof cur === 'number' ? cur : 1.0;
        const after  = Math.max(0, Math.min(1, before - DYSON_USE_DEGRADATION));

        await updateDoc(ref, { [fieldKey]: after });

        const lvl = healthLevel(after);
        const pct = healthPct(after);
        if (lvl === 'red')         toast('Red alert! ' + device + ' at ' + pct + '% – clean it now.', 'error');
        else if (lvl === 'yellow') toast('Yellow warning: ' + device + ' at ' + pct + '%.', 'info');
        else                       toast('Logged. ' + device + ' filter at ' + pct + '%.', 'success');
    } catch (e) {
        toast(fbError(e), 'error');
    }
}

/* ---------- Routine Engine (Smart Suggestions) ---------------------------
   For each step of the daily ritual the engine returns ONE product, picked
   with the following STRICT priority order (per the project spec):
       1.  A product the user OWNS  (exists in Cache.cabinet.owned)
       2.  A product the user has FAVOURITED (Cache.cabinet.fav)
       3.  A general Aura-Approved recommendation suitable for their hair type
   The "source" field on each suggestion drives the badge in the UI.
------------------------------------------------------------------------------ */

/** Categories the daily ritual walks through, in order. */
const ROUTINE_STEPS = [
    { num: '01', label: 'Cleanse',         category: 'Shampoo' },
    { num: '02', label: 'Condition',       category: 'Conditioner' },
    { num: '03', label: 'Heat Protect',    category: 'Heat Protection' },
    { num: '04', label: 'Style',           category: 'Mousse' },
    { num: '05', label: 'Finish',          category: 'Hair Oil' }
];

/** A product is suitable for the user if its `suitableFor` covers their
    hair type or 'All'. */
function suitableFor(product, hairType) {
    return Array.isArray(product.suitableFor) &&
           (product.suitableFor.includes(hairType) || product.suitableFor.includes('All'));
}

/**
 * Pick the best product for a given category given the user's profile +
 * cabinet state.  Returns { product, source } or null if nothing matches.
 *
 * Priority logic:  OWNED  →  FAV  →  GENERAL.
 */
function pickProductForCategory(category, hairType, cabinet) {
    const inCategory = FLUTTER_PRODUCTS.filter(p =>
        p.category.toLowerCase() === category.toLowerCase() &&
        suitableFor(p, hairType)
    );
    if (!inCategory.length) return null;

    // 1) OWNED first
    const ownedHit = inCategory.find(p => cabinet.owned.includes(p.id));
    if (ownedHit) return { product: ownedHit, source: 'owned' };

    // 2) FAV next
    const favHit = inCategory.find(p => cabinet.fav.includes(p.id));
    if (favHit) return { product: favHit, source: 'fav' };

    // 3) GENERAL fallback. Prefer products that say 'All' (broadly safe),
    //    otherwise pick the first one in the list.
    const generalHit = inCategory.find(p => p.suitableFor.includes('All')) || inCategory[0];
    return { product: generalHit, source: 'general' };
}

/** Run the engine for ALL routine steps, returning the full ordered ritual. */
function buildRoutine(profile, cabinet) {
    const hairType = profile.hair_type || DEFAULT_HAIR_TYPE;
    return ROUTINE_STEPS.map(step => ({
        ...step,
        suggestion: pickProductForCategory(step.category, hairType, cabinet)
    }));
}

function renderRoutineSuggestions() {
    const grid = document.getElementById('routineGrid');
    if (!grid || !Cache.me) return;
    grid.innerHTML = '';

    const ritual = buildRoutine(Cache.me, Cache.cabinet);

    ritual.forEach(step => {
        if (!step.suggestion) {
            grid.appendChild(el(`
                <div class="routine-step">
                    <div class="routine-step-header">
                        <span class="routine-step-num">${esc(step.num)}</span>
                        <span class="routine-step-cat">${esc(step.label)}</span>
                    </div>
                    <div class="empty-state text-xs">No matching product yet.</div>
                </div>
            `));
            return;
        }

        const { product: p, source } = step.suggestion;
        const badgeText = source === 'owned'   ? 'From your cabinet ✓'
                       : source === 'fav'     ? 'Your favourite ♥'
                                              : 'Aura suggests';
        grid.appendChild(el(`
            <div class="routine-step routine-source-${esc(source)}">
                <div class="routine-step-header">
                    <span class="routine-step-num">${esc(step.num)}</span>
                    <span class="routine-step-cat">${esc(step.label)}</span>
                </div>
                <div class="routine-step-image">
                    <span class="image-fallback">${esc((p.brand || '?').charAt(0))}</span>
                    <img src="${esc(p.imagePath)}" alt="${esc(p.name)}" onerror="this.remove()">
                </div>
                <div>
                    <p class="routine-step-brand">${esc(p.brand)}</p>
                    <p class="routine-step-name">${esc(p.name)}</p>
                </div>
                <span class="routine-source-badge ${esc(source)}">${esc(badgeText)}</span>
            </div>
        `));
    });
}

/* ---------- Aura Approved Catalog (browse + add to cabinet) --------------- */
function renderUserCatalog(filter) {
    const grid = document.getElementById('catalogGrid');
    if (!grid) return;
    grid.innerHTML = '';
    if (!Cache.me) return;

    const myType = Cache.me.hair_type || DEFAULT_HAIR_TYPE;

    // Suitable for the user if list contains their type OR contains 'All'.
    let list = FLUTTER_PRODUCTS.filter(p =>
        p.suitableFor.includes(myType) || p.suitableFor.includes('All')
    );
    if (filter && filter !== 'all') {
        list = list.filter(p => p.category.toLowerCase() === filter.toLowerCase());
    }

    if (!list.length) {
        grid.innerHTML = '<div class="empty-state col-span-full">No matching Aura Approved products.</div>';
        return;
    }
    list.forEach(p => grid.appendChild(productCard(p, /* showCabinetActions */ true)));
}

function wireCatalogFilters() {
    const wrap = document.getElementById('catalogFilters');
    if (!wrap) return;
    wrap.addEventListener('click', e => {
        const btn = e.target.closest('.filter-chip');
        if (!btn) return;
        wrap.querySelectorAll('.filter-chip').forEach(b => b.classList.remove('filter-chip-active'));
        btn.classList.add('filter-chip-active');
        renderUserCatalog(btn.dataset.filter);
    });
}

/**
 * Map Flutter's $ / $$ / $$$ price tier into a luxury-feeling text label.
 * Used in the product card footer so the catalog reads premium rather than
 * commodity-priced.
 */
function priceTierLabel(tier) {
    switch (String(tier || '').trim()) {
        case '$':   return 'Affordable';
        case '$$':  return 'Premium';
        case '$$$': return 'Luxury';
        default:    return '—';
    }
}

/**
 * Build a Google search URL from a product's brand + name. Used as the
 * "Shop" deep-link until the catalog has explicit storeUrl fields.
 */
function buildShopUrl(p) {
    const q = encodeURIComponent(`${p.brand || ''} ${p.name || ''}`.trim());
    return `https://www.google.com/search?q=${q}`;
}

/** Inline SVG for the "external link" Shop icon (currentColor → inherits). */
const SHOP_ICON_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
        <polyline points="15 3 21 3 21 9"/>
        <line x1="10" y1="14" x2="21" y2="3"/>
    </svg>`;

function productCard(p, showCabinetActions) {
    const isOwned = Cache.cabinet.owned.includes(p.id);
    const isFav   = Cache.cabinet.fav.includes(p.id);
    const expiry  = Cache.cabinet.expiry_dates[p.id];
    const shopUrl = buildShopUrl(p);

    const card = el(`
        <article class="product-card">
            <!--
                Uniform product image slot: 1:1 aspect, solid white background,
                1rem padding, object-fit: contain — every product looks centered
                and consistently sized regardless of original dimensions.
                If the file is missing, onerror removes the <img> and the
                brand-letter fallback shows through.
            -->
            <div class="product-image-slot">
                <span class="image-fallback">${esc((p.brand || '?').charAt(0))}</span>
                <img src="${esc(p.imagePath)}" alt="${esc(p.name)}" loading="lazy" onerror="this.remove()">
            </div>

            <div class="product-body">
                <p class="product-brand">${esc(p.brand)}</p>
                <h4 class="product-name">${esc(p.name)}</h4>
                <p class="text-xs text-aura-charcoal/60 leading-relaxed">${esc(p.tip || '')}</p>
                <div class="product-meta">
                    <span class="tag">${esc(p.category)}</span>
                    ${p.suitableFor.map(t => `<span class="tag">${esc(t)}</span>`).join('')}
                </div>
                ${isOwned && expiry ? `<p class="text-xs mt-1 expiry-${expiryStatus(daysUntil(expiry)).cls}">
                    ${esc(expiryStatus(daysUntil(expiry)).label)} (exp ${esc((expiry || '').slice(0,10))})
                </p>` : ''}
            </div>

            <div class="product-footer">
                <!--
                    Luxury price indicator (Affordable / Premium / Luxury) in
                    small uppercase muted-gray letters — replaces the cheap
                    "$$$"-style symbols.
                -->
                <span class="product-price-tier">${esc(priceTierLabel(p.priceTier))}</span>

                <div class="product-actions">
                    <!-- Sleek "Shop" deep-link with external-link SVG icon -->
                    <a href="${esc(shopUrl)}"
                       target="_blank" rel="noopener noreferrer"
                       class="cabinet-icon-btn shop-btn"
                       title="Shop on Google">
                        ${SHOP_ICON_SVG}
                    </a>
                    ${showCabinetActions ? `
                    <button class="cabinet-icon-btn ${isOwned ? 'is-owned' : ''}" data-act="own" title="Mark as Owned">
                        ${isOwned ? '✓' : '+'}
                    </button>
                    <button class="cabinet-icon-btn ${isFav ? 'is-fav' : ''}" data-act="fav" title="Toggle Favorite">
                        ${isFav ? '♥' : '♡'}
                    </button>` : ''}
                </div>
            </div>
        </article>
    `);

    if (showCabinetActions) {
        card.querySelector('[data-act="own"]').addEventListener('click', () => toggleOwned(p));
        card.querySelector('[data-act="fav"]').addEventListener('click', () => toggleFav(p.id));
    }
    return card;
}

/* ---------- Cabinet (Owned / Favorites) ---------------------------------- */
function renderCabinet(tab) {
    const wrap = document.getElementById('cabinetGrid');
    if (!wrap) return;
    wrap.innerHTML = '';

    const ids = tab === 'fav' ? Cache.cabinet.fav : Cache.cabinet.owned;

    if (!ids.length) {
        wrap.innerHTML = `<div class="empty-state col-span-full">
            ${tab === 'fav' ? 'No favourite products yet — tap ♡ on any catalog item.' :
                              'Your cabinet is waiting for its first luxury product 🤍'}
        </div>`;
        return;
    }

    ids.forEach(id => {
        const p = PRODUCT_BY_ID[id];
        if (!p) {
            // Unknown product (added via the mobile app on a newer release).
            wrap.appendChild(el(`<div class="aura-card p-4">
                <p class="text-xs text-aura-charcoal/50">Unknown product:</p>
                <p class="font-semibold">${esc(id)}</p>
            </div>`));
            return;
        }
        wrap.appendChild(productCard(p, true));
    });
}

function wireCabinetTabs() {
    const wrap = document.getElementById('cabinetTabs');
    if (!wrap) return;
    wrap.addEventListener('click', e => {
        const btn = e.target.closest('.filter-chip');
        if (!btn) return;
        wrap.querySelectorAll('.filter-chip').forEach(b => b.classList.remove('filter-chip-active'));
        btn.classList.add('filter-chip-active');
        renderCabinet(btn.dataset.tab);
    });
}

/**
 * Toggle "owned". When ADDING, mirror the Flutter UX: ask the user for an
 * expiry date (date input modal). If the dialog is cancelled the product is
 * NOT added — same rule as in the mobile app.
 *
 * IMPORTANT — Decoupling rule (intentional, per UX spec):
 *   "Owned" and "Favorite" are independent flags.  Removing a product from
 *   the OWNED list (e.g. you ran out of it) MUST NOT touch the FAV list.
 *   The user may keep loving a product even after running out, so we leave
 *   `fav` untouched and only update `owned` + `expiry_dates`.
 */
async function toggleOwned(p) {
    if (!Cache.me) return;
    const cabRef = doc(db, 'users', Cache.me.uid, 'meta', 'cabinet');
    const isOwned = Cache.cabinet.owned.includes(p.id);

    if (isOwned) {
        // REMOVE FROM OWNED — leave `fav` alone.
        const newOwned = Cache.cabinet.owned.filter(x => x !== p.id);
        const newExp   = { ...Cache.cabinet.expiry_dates };
        delete newExp[p.id];
        try {
            await setDoc(
                cabRef,
                { owned: newOwned, expiry_dates: newExp, updated_at: serverTimestamp() },
                { merge: true }
            );
            const stillFav = Cache.cabinet.fav.includes(p.id);
            toast(
                'Removed "' + p.name + '" from your cabinet.' +
                (stillFav ? ' Still in your favourites ♥' : ''),
                'info'
            );
        } catch (e) { toast(fbError(e), 'error'); }
        return;
    }

    // ADDING — must capture expiry date.
    const date = await pickExpiryDate(p.name);
    if (!date) {
        toast('Expiry date is required for owned products.', 'error');
        return;
    }
    const newOwned = [...Cache.cabinet.owned, p.id];
    const newExp   = { ...Cache.cabinet.expiry_dates, [p.id]: date.toISOString() };
    try {
        await setDoc(cabRef, { owned: newOwned, expiry_dates: newExp, updated_at: serverTimestamp() }, { merge: true });
        toast('Added "' + p.name + '" — expires ' + date.toISOString().slice(0,10), 'success');
    } catch (e) { toast(fbError(e), 'error'); }
}

async function toggleFav(productId) {
    if (!Cache.me) return;
    const cabRef = doc(db, 'users', Cache.me.uid, 'meta', 'cabinet');
    const isFav = Cache.cabinet.fav.includes(productId);
    const newFav = isFav
        ? Cache.cabinet.fav.filter(x => x !== productId)
        : [...Cache.cabinet.fav, productId];
    try {
        await setDoc(cabRef, { fav: newFav, updated_at: serverTimestamp() }, { merge: true });
        toast(isFav ? 'Removed from favourites.' : 'Added to favourites ♥', isFav ? 'info' : 'success');
    } catch (e) { toast(fbError(e), 'error'); }
}

/** Mini-modal date picker. Returns a Date or null on cancel. */
function pickExpiryDate(productName) {
    return new Promise(resolve => {
        const root = el(`
            <div class="aura-modal-backdrop">
                <div class="aura-modal">
                    <h4 class="font-serif text-lg font-bold">Set expiry date</h4>
                    <p class="text-xs text-aura-charcoal/60 mb-3">${esc(productName)}</p>
                    <input type="date" class="aura-modal-input" />
                    <div class="flex gap-2 mt-4">
                        <button class="aura-btn-ghost flex-1" data-act="cancel">Cancel</button>
                        <button class="aura-btn-primary flex-1" data-act="ok">Save</button>
                    </div>
                </div>
            </div>
        `);
        const input = root.querySelector('input');
        const today = new Date();
        const def   = new Date(today.getFullYear(), today.getMonth() + 4, today.getDate());
        input.min   = today.toISOString().slice(0, 10);
        input.value = def.toISOString().slice(0, 10);

        const close = (val) => { root.remove(); resolve(val); };
        root.querySelector('[data-act="cancel"]').addEventListener('click', () => close(null));
        root.querySelector('[data-act="ok"]').addEventListener('click', () => {
            const v = input.value;
            if (!v) return close(null);
            const d = new Date(v + 'T00:00:00');
            close(isNaN(d.getTime()) ? null : d);
        });
        root.addEventListener('click', e => { if (e.target === root) close(null); });
        document.body.appendChild(root);
        input.focus();
    });
}

/* ---------- Product Requests (User) -------------------------------------- */
async function submitProductRequest(ev) {
    ev.preventDefault();
    const me = Cache.me;
    if (!me) { toast('Please sign in again.', 'error'); return false; }
    const f = new FormData(ev.target);
    const payload = {
        productName: (f.get('productName') || '').trim(),
        brand:       (f.get('brand') || '').trim(),
        category:    f.get('category'),
        reason:      (f.get('reason') || '').trim(),
        storeUrl:    (f.get('storeUrl') || '').trim(),
        submittedBy: me.uid,
        submittedByEmail: me.email,
        status: 'pending',
        submittedAt: serverTimestamp()
    };
    try {
        await addDoc(collection(db, 'productRequests'), payload);
        ev.target.reset();
        toast('Request submitted to the Aura editors.', 'success');
    } catch (e) { toast(fbError(e), 'error'); }
    return false;
}

/**
 * Map a request status to a friendly badge label with emoji.
 */
function requestStatusLabel(status) {
    switch (status) {
        case 'approved': return 'Approved ✨';
        case 'rejected': return 'Rejected ✕';
        case 'pending':
        default:         return 'Pending ⏳';
    }
}

/**
 * Render the user's own product-suggestion history. Reads from
 * Cache.productRequests (kept in sync by subscribeToProductRequests),
 * filters to the current user, sorts by submittedAt DESC client-side
 * (so we don't need a Firestore composite index), and paints status
 * pills next to each card.
 */
function renderUserRequests(uid) {
    const wrap = document.getElementById('myRequestsList');
    if (!wrap) return;

    // Sort client-side. Firestore Timestamps expose .toMillis(); fall
    // back to 0 for entries that haven't yet received a server timestamp.
    const ts = (r) => (r.submittedAt && typeof r.submittedAt.toMillis === 'function')
        ? r.submittedAt.toMillis()
        : 0;
    const mine = Cache.productRequests
        .filter(r => r.submittedBy === uid)
        .sort((a, b) => ts(b) - ts(a));

    if (!mine.length) {
        wrap.innerHTML = '<div class="empty-state">No requests yet — be the first to suggest a product.</div>';
        return;
    }

    wrap.innerHTML = '';
    mine.forEach(r => {
        const status = r.status || 'pending';
        wrap.appendChild(el(`
            <div class="border border-aura-pink/40 rounded-xl p-4 bg-white/70">
                <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                        <p class="font-semibold truncate">${esc(r.productName)}</p>
                        <p class="text-xs text-aura-charcoal/60">${esc(r.brand)} · ${esc(r.category)}</p>
                    </div>
                    <span class="status-pill ${esc(status)}">${esc(requestStatusLabel(status))}</span>
                </div>
                ${r.reason ? `<p class="text-sm text-aura-charcoal/70 mt-2">${esc(r.reason)}</p>` : ''}
            </div>
        `));
    });
}

/* ---------- Wisdom feed --------------------------------------------------- */
function renderWisdom(scope) {
    const target = document.getElementById(scope === 'userView' ? 'wisdomGrid' : 'wisdomList');
    if (!target) return;
    target.innerHTML = '';
    if (!Cache.wisdomTips.length) {
        target.innerHTML = '<div class="empty-state col-span-full">No tips published yet.</div>';
        return;
    }
    Cache.wisdomTips.forEach(t => {
        const card = el(`
            <div class="wisdom-card">
                <div class="wisdom-icon">${esc(t.icon || '🌿')}</div>
                <h4 class="wisdom-title">${esc(t.title)}</h4>
                <p class="wisdom-body">${esc(t.content)}</p>
                <div class="wisdom-actions" data-id="${esc(t.id)}"></div>
            </div>
        `);
        if (scope !== 'userView') {
            const actions = card.querySelector('.wisdom-actions');
            const edit = el(`<button class="aura-btn-ghost text-xs">Edit</button>`);
            const del  = el(`<button class="aura-btn-danger text-xs">Delete</button>`);
            edit.addEventListener('click', () => loadWisdomToForm(t));
            del.addEventListener('click',  () => deleteWisdom(t.id));
            actions.append(edit, del);
        }
        target.appendChild(card);
    });
}

/* ---------- Hair-type analytics donut ------------------------------------ */
const chartInstances = {};
/**
 * Normalize any hair_type string into the canonical capitalized form the rest
 * of the app expects ('Straight' | 'Wavy' | 'Curly'). Defensive against legacy
 * docs written with 'curly', 'CURLY', whitespace, etc.
 */
function canonicalHairType(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const norm = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
    return HAIR_TYPES.includes(norm) ? norm : null;
}

function renderHairChart(canvasId, legendId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;

    // Tally hair types case-insensitively. Any user whose hair_type was ever
    // saved with the wrong case (e.g. 'curly') is correctly bucketed into
    // 'Curly' instead of being silently dropped.
    const counts = { Straight: 0, Wavy: 0, Curly: 0 };
    Cache.users.forEach(u => {
        if (u.role === 'admin') return;
        const t = canonicalHairType(u.hair_type);
        if (t && counts[t] !== undefined) counts[t]++;
    });
    const labels = ['Straight', 'Wavy', 'Curly'];
    const data   = [counts.Straight, counts.Wavy, counts.Curly];
    // Pastel purple Wavy segment makes the donut pop against the pink palette.
    const colors = ['#FCE4EC', '#C4B5FD', '#E91E63'];

    if (chartInstances[canvasId]) chartInstances[canvasId].destroy();
    chartInstances[canvasId] = new Chart(canvas, {
        type: 'doughnut',
        data: { labels, datasets: [{
            data, backgroundColor: colors, borderColor: '#fff', borderWidth: 4, hoverOffset: 8
        }] },
        options: {
            responsive: true, maintainAspectRatio: false, cutout: '65%',
            plugins: { legend: { display: false } }
        }
    });

    const legend = document.getElementById(legendId);
    if (legend) {
        const total = data.reduce((a, b) => a + b, 0) || 1;
        legend.innerHTML = labels.map((label, i) => `
            <li class="flex items-center justify-between">
                <span class="flex items-center gap-2">
                    <span class="legend-dot" style="background:${colors[i]}"></span> ${label}
                </span>
                <span class="font-semibold">${data[i]} <span class="text-xs text-aura-charcoal/50">(${Math.round(data[i]/total*100)}%)</span></span>
            </li>
        `).join('');
    }
}


/* =============================================================================
   9.  ADMIN PORTAL RENDERING
   ============================================================================= */

function renderKpiStrip() {
    const usersEl    = document.getElementById('kpiUsers');
    const productsEl = document.getElementById('kpiProducts');
    const pendingEl  = document.getElementById('kpiPending');
    const criticalEl = document.getElementById('kpiCritical');
    if (!usersEl) return;

    const users = Cache.users.filter(u => u.role !== 'admin');
    let critical = 0;
    Cache.users.forEach(u => {
        if (typeof u.airwrap_health === 'number'   && u.airwrap_health   <= 0.20) critical++;
        if (typeof u.airstrait_health === 'number' && u.airstrait_health <= 0.20) critical++;
    });

    usersEl.textContent    = users.length;
    productsEl.textContent = Cache.pendingProducts.length;
    pendingEl.textContent  = Cache.productRequests.filter(r => r.status === 'pending').length;
    criticalEl.textContent = critical;
}

function wireRequestFilters() {
    document.querySelectorAll('[data-req-filter]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('[data-req-filter]').forEach(b => b.classList.remove('filter-chip-active'));
            btn.classList.add('filter-chip-active');
            renderRequestsTable(btn.dataset.reqFilter);
        });
    });
}

function renderRequestsTable(filter) {
    const body = document.getElementById('requestsTableBody');
    if (!body) return;
    body.innerHTML = '';
    let rows = Cache.productRequests;
    if (filter && filter !== 'all') rows = rows.filter(r => (r.status || 'pending') === filter);

    if (!rows.length) {
        body.innerHTML = `<tr><td colspan="7" class="empty-state">No requests in this view.</td></tr>`;
        return;
    }
    rows.forEach(r => {
        const tr = el(`
            <tr>
                <td><strong>${esc(r.productName)}</strong>
                    ${r.storeUrl ? `<br><a href="${esc(r.storeUrl)}" target="_blank" class="text-xs text-aura-rose underline">store link</a>` : ''}</td>
                <td>${esc(r.brand)}</td>
                <td>${esc(r.category)}</td>
                <td class="max-w-xs"><span class="text-xs text-aura-charcoal/70">${esc(r.reason)}</span></td>
                <td class="text-xs">${esc(r.submittedByEmail || r.submittedBy || '—')}</td>
                <td><span class="status-pill ${r.status || 'pending'}">${esc(r.status || 'pending')}</span></td>
                <td><div class="flex gap-1 flex-wrap" data-actions></div></td>
            </tr>
        `);
        const actions = tr.querySelector('[data-actions]');
        if ((r.status || 'pending') === 'pending') {
            const ok = el(`<button class="aura-btn-success">Approve</button>`);
            const no = el(`<button class="aura-btn-danger">Reject</button>`);
            ok.addEventListener('click', () => approveRequest(r));
            no.addEventListener('click', () => rejectRequest(r));
            actions.append(ok, no);
        } else {
            actions.innerHTML = `<span class="text-xs text-aura-charcoal/50">—</span>`;
        }
        body.appendChild(tr);
    });
}

async function approveRequest(r) {
    try {
        await addDoc(collection(db, 'products'), {
            name: r.productName,
            brand: r.brand,
            category: r.category || 'other',
            hairTypes: ['Straight', 'Wavy', 'Curly'],
            price: 0,
            storeUrl: r.storeUrl || '',
            addedBy: Cache.me.uid,
            addedAt: serverTimestamp(),
            sourceRequestId: r.id
        });
        await updateDoc(doc(db, 'productRequests', r.id), { status: 'approved' });
        toast('Request approved & queued for the next mobile drop.', 'success');
    } catch (e) { toast(fbError(e), 'error'); }
}

async function rejectRequest(r) {
    try {
        await updateDoc(doc(db, 'productRequests', r.id), { status: 'rejected' });
        toast('Request rejected.', 'info');
    } catch (e) { toast(fbError(e), 'error'); }
}

/* ---------- Dyson Fleet Monitor (Admin) ----------------------------------- */
function renderFleet() {
    const grid = document.getElementById('fleetGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const cards = [];
    Cache.users.forEach(u => {
        if (ownsAirwrap(u.dyson_device)) {
            const h = typeof u.airwrap_health === 'number' ? u.airwrap_health : 1.0;
            cards.push({ user: u, device: 'Airwrap',   health: h, lvl: healthLevel(h) });
        }
        if (ownsAirstrait(u.dyson_device)) {
            const h = typeof u.airstrait_health === 'number' ? u.airstrait_health : 1.0;
            cards.push({ user: u, device: 'Airstrait', health: h, lvl: healthLevel(h) });
        }
    });
    const order = { red: 0, yellow: 1, healthy: 2 };
    cards.sort((a, b) => order[a.lvl] - order[b.lvl]);

    if (!cards.length) {
        grid.innerHTML = '<div class="empty-state col-span-full">No Dyson tools registered yet.</div>';
        return;
    }
    cards.forEach(c => {
        const pct = healthPct(c.health);
        grid.appendChild(el(`
            <div class="dyson-card alert-${c.lvl === 'healthy' ? 'none' : c.lvl}">
                <div class="flex items-center justify-between">
                    <div>
                        <p class="text-xs uppercase tracking-widest text-aura-charcoal/60">${esc(c.user.name || c.user.email || '—')}</p>
                        <h4 class="font-serif text-lg font-bold">${esc(c.device)}</h4>
                        <p class="text-xs text-aura-charcoal/50">${esc(c.user.email || '')}</p>
                    </div>
                    <span class="health-pct ${c.lvl}">${pct}%</span>
                </div>
                <div class="health-bar">
                    <div class="health-bar-fill ${c.lvl}" style="width:${pct}%"></div>
                </div>
                <p class="text-xs text-aura-charcoal/60 mt-2">health = ${c.health.toFixed(4)}</p>
                ${c.lvl === 'yellow' ? `<div class="alert-banner yellow">⚠️ Yellow alert -- needs attention.</div>` : ''}
                ${c.lvl === 'red'    ? `<div class="alert-banner red">🚨 URGENT -- filter critical.</div>` : ''}
            </div>
        `));
    });
}

/* ---------- Wisdom editor (Admin) ---------------------------------------- */
async function saveWisdom(ev) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const id = f.get('id');
    const payload = {
        title:   (f.get('title') || '').trim(),
        icon:    (f.get('icon')  || '🌿').trim(),
        content: (f.get('content') || '').trim(),
        updatedAt: serverTimestamp()
    };
    try {
        if (id) await setDoc(doc(db, 'wisdomTips', id), payload, { merge: true });
        else    await addDoc(collection(db, 'wisdomTips'), payload);
        ev.target.reset();
        ev.target.querySelector('[name="icon"]').value = '🌿';
        ev.target.querySelector('[name="id"]').value = '';
        toast('Wisdom tip saved.', 'success');
    } catch (e) { toast(fbError(e), 'error'); }
    return false;
}

function loadWisdomToForm(tip) {
    const form = document.getElementById('wisdomForm');
    if (!form) return;
    form.elements['id'].value      = tip.id;
    form.elements['title'].value   = tip.title || '';
    form.elements['icon'].value    = tip.icon || '🌿';
    form.elements['content'].value = tip.content || '';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function deleteWisdom(id) {
    if (!confirm('Delete this wisdom tip?')) return;
    try {
        await deleteDoc(doc(db, 'wisdomTips', id));
        toast('Tip removed.', 'info');
    } catch (e) { toast(fbError(e), 'error'); }
}

function resetWisdomForm() {
    const form = document.getElementById('wisdomForm');
    if (!form) return;
    form.reset();
    form.elements['id'].value = '';
    form.elements['icon'].value = '🌿';
}

/* ---------- Catalog manager (Admin) – next-mobile-drop staging -----------
   Pushes a new entry to /products. The "Product Description & Benefits"
   textarea is captured as `tip` so the catalog product cards (which read
   `p.tip`) display the editorial copy automatically.
*/
async function addCatalogProduct(ev) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const hairTypes = f.getAll('hairTypes');
    if (!hairTypes.length) { toast('Select at least one hair type.', 'error'); return false; }

    const description = (f.get('description') || '').trim();

    try {
        await addDoc(collection(db, 'products'), {
            name:        (f.get('name')  || '').trim(),
            brand:       (f.get('brand') || '').trim(),
            category:    f.get('category'),
            hairTypes,
            price:       Number(f.get('price') || 0),
            storeUrl:    (f.get('storeUrl') || '').trim(),
            // `tip` mirrors FLUTTER_PRODUCTS schema → renders inside the
            // catalog's product-body section. `description` kept as an
            // alias for any downstream consumer that expects it.
            tip:         description,
            description,
            addedBy:     Cache.me.uid,
            addedAt:     serverTimestamp()
        });
        ev.target.reset();
        toast('Product staged for next mobile release.', 'success');
    } catch (e) { toast(fbError(e), 'error'); }
    return false;
}

function renderCatalogTable() {
    const body = document.getElementById('catalogTableBody');
    if (!body) return;
    body.innerHTML = '';
    if (!Cache.pendingProducts.length) {
        body.innerHTML = `<tr><td colspan="7" class="empty-state">No products in the next-release queue.</td></tr>`;
        return;
    }
    Cache.pendingProducts.forEach(p => {
        const tr = el(`
            <tr>
                <td><strong>${esc(p.name)}</strong></td>
                <td>${esc(p.brand)}</td>
                <td>${esc(p.category)}</td>
                <td class="text-xs">${(p.hairTypes || []).map(t => `<span class="tag">${esc(t)}</span>`).join(' ')}</td>
                <td>$${esc(p.price)}</td>
                <td>${p.storeUrl ? `<a href="${esc(p.storeUrl)}" target="_blank" class="text-aura-rose text-xs underline">link</a>` : '—'}</td>
                <td><button class="aura-btn-danger" data-id="${esc(p.id)}">Remove</button></td>
            </tr>
        `);
        tr.querySelector('button').addEventListener('click', async () => {
            if (!confirm('Remove "' + p.name + '" from the queue?')) return;
            try {
                await deleteDoc(doc(db, 'products', p.id));
                toast('Removed.', 'info');
            } catch (e) { toast(fbError(e), 'error'); }
        });
        body.appendChild(tr);
    });
}


/* =============================================================================
   10.  ONE-CLICK DEMO SEED  (called from the Sign-In page only)
   ============================================================================= */
/*
   Bulletproof demo seeder
   -----------------------
   Client-side Firebase Auth only lets you create / delete the *currently
   signed-in* user, which makes maintaining 9 demo Auth accounts unreliable
   (`auth/email-already-in-use`, password-reauth requirements, etc.). For the
   presentation we don't need 9 loginable accounts — we just need 9 clean
   `/users` documents the Community Pulse and Fleet Monitor can render.

   Strategy:
     1. Sign-in (or create) ONE Auth user: admin@aura.com — this is the only
        loginable account. Its UID drives Firestore writes for the rest of
        the seed.
     2. Wipe every non-admin doc in `/users` (and their `meta/cabinet`
        sub-doc) so stale Curly-mis-typed records don't pollute the chart.
     3. Force-write the 9 demo users with HARDCODED uids
        (`demo_straight_1` … `demo_curly_3`) using `setDoc(..., { merge: false })`
        so the document is fully overwritten — no chance of stale fields
        leaking through. `hair_type` is a hardcoded capitalized string.
     4. Force-write each demo user's `meta/cabinet` sub-doc the same way.
     5. Refresh `wisdomTips` (clear + insert the two flagship recipes).
*/
async function seedDemoData() {
    if (!confirm(
        'Force-rebuild the demo dataset?\n\n' +
        'This wipes every non-admin /users document and writes 9 fresh demo ' +
        'users (3 Straight, 3 Wavy, 3 Curly) directly to Firestore.'
    )) return;

    const btn = document.getElementById('seedBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Rebuilding demo dataset...'; }

    const D = DYSON_USE_DEGRADATION;

    // ------------------------------------------------------------------
    // 1) Make sure admin is authenticated (sign-in, or create on first run)
    // ------------------------------------------------------------------
    let adminUid = null;
    try {
        const cred = await signInWithEmailAndPassword(auth, 'admin@aura.com', 'admin123');
        adminUid = cred.user.uid;
    } catch (signinErr) {
        const code = signinErr && signinErr.code;
        if (code === 'auth/user-not-found' || code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
            try {
                const cred = await createUserWithEmailAndPassword(auth, 'admin@aura.com', 'admin123');
                adminUid = cred.user.uid;
            } catch (createErr) {
                if (btn) { btn.disabled = false; btn.textContent = 'Seed demo accounts & data'; }
                toast(`Could not create admin account: ${fbError(createErr)}`, 'error');
                return;
            }
        } else {
            if (btn) { btn.disabled = false; btn.textContent = 'Seed demo accounts & data'; }
            toast(`Could not sign in as admin: ${fbError(signinErr)}`, 'error');
            return;
        }
    }

    // Make sure admin's /users/{adminUid} doc has role: 'admin' so role gates work.
    await setDoc(doc(db, 'users', adminUid), {
        uid:              adminUid,
        name:             'Aura Admin',
        email:            'admin@aura.com',
        hair_type:        'Wavy',
        dyson_device:     'Both',
        airwrap_health:   1.00 - 60  * D,
        airstrait_health: 1.00 - 110 * D,
        ritual_depth:     'Ultimate',
        scalp_goal:       null,
        streak_days:      0,
        role:             'admin',
        createdAt:        serverTimestamp()
    }, { merge: true });

    // ------------------------------------------------------------------
    // 2) Wipe every non-admin /users doc so the chart sees only fresh data
    // ------------------------------------------------------------------
    if (btn) btn.textContent = 'Wiping stale users...';
    let purged = 0;
    try {
        const allUsers = await getDocs(collection(db, 'users'));
        for (const d of allUsers.docs) {
            if (d.id === adminUid) continue;
            // best-effort cabinet cleanup
            try { await deleteDoc(doc(db, 'users', d.id, 'meta', 'cabinet')); } catch (_) {}
            try { await deleteDoc(doc(db, 'users', d.id)); purged++; } catch (e) {
                console.warn('Could not delete stale /users doc', d.id, e.code || e);
            }
        }
    } catch (e) {
        console.warn('Wipe phase failed:', e);
    }

    // ------------------------------------------------------------------
    // 3) Define & force-write 9 demo users (HARDCODED uids, no Auth)
    // ------------------------------------------------------------------
    if (btn) btn.textContent = 'Writing 9 demo users...';

    // Hair-type strings are EXPLICITLY capitalized so the chart's
    // case-sensitive bucket reads them as 'Straight' / 'Wavy' / 'Curly'.
    const demoUsers = [
        // 3 Straight
        { uid: 'demo_straight_1', name: 'Layla',  hair_type: 'Straight', dyson_device: 'Airwrap',   airwrap_health: 1.00 -  60 * D, airstrait_health: 1.00 },
        { uid: 'demo_straight_2', name: 'Hana',   hair_type: 'Straight', dyson_device: 'Both',      airwrap_health: 1.00 - 350 * D, airstrait_health: 1.00 - 120 * D },
        { uid: 'demo_straight_3', name: 'Maya',   hair_type: 'Straight', dyson_device: 'Airstrait', airwrap_health: 1.00,            airstrait_health: 1.00 - 540 * D },
        // 3 Wavy
        { uid: 'demo_wavy_1',     name: 'Reem',   hair_type: 'Wavy',     dyson_device: 'Both',      airwrap_health: 1.00 -  90 * D, airstrait_health: 1.00 -  60 * D },
        { uid: 'demo_wavy_2',     name: 'Noor',   hair_type: 'Wavy',     dyson_device: 'Airwrap',   airwrap_health: 1.00 - 540 * D, airstrait_health: 1.00 },
        { uid: 'demo_wavy_3',     name: 'Yasmin', hair_type: 'Wavy',     dyson_device: 'Airstrait', airwrap_health: 1.00,            airstrait_health: 1.00 - 200 * D },
        // 3 Curly
        { uid: 'demo_curly_1',    name: 'Aya',    hair_type: 'Curly',    dyson_device: 'Airwrap',   airwrap_health: 1.00 - 350 * D, airstrait_health: 1.00 },
        { uid: 'demo_curly_2',    name: 'Salma',  hair_type: 'Curly',    dyson_device: 'Both',      airwrap_health: 1.00 - 110 * D, airstrait_health: 1.00 - 280 * D },
        { uid: 'demo_curly_3',    name: 'Lara',   hair_type: 'Curly',    dyson_device: 'Airwrap',   airwrap_health: 1.00 -  50 * D, airstrait_health: 1.00 }
    ];

    // Hair-type-keyed cabinet variants. Each demo user gets a different
    // sample so the smart-routine engine and cabinet UI have variety.
    const cabinetByHairType = {
        Straight: [
            { owned: ['sham_str_001', 'heat_001'],     fav: ['oil_all_003'] },
            { owned: ['sham_str_002'],                 fav: ['oil_all_001', 'gisou_mask'] },
            { owned: ['sham_str_003', 'heat_001'],     fav: ['oil_all_002'] }
        ],
        Wavy: [
            { owned: ['sham_wav_001', 'cond_wav_001'], fav: ['oil_all_002'] },
            { owned: ['sham_wav_002'],                 fav: ['cond_wav_002', 'gisou_mask'] },
            { owned: ['sham_wav_003', 'cond_wav_001'], fav: ['oil_all_003'] }
        ],
        Curly: [
            { owned: ['sham_cur_001', 'cond_cur_001'], fav: ['oil_all_001', 'gisou_mask'] },
            { owned: ['sham_cur_002', 'cond_cur_002'], fav: ['oil_all_002', 'gisou_mask'] },
            { owned: ['sham_cur_003'],                 fav: ['cond_cur_001', 'oil_all_003'] }
        ]
    };

    let created = 0;
    for (const u of demoUsers) {
        try {
            // ---- /users/{demo_uid}  (FORCE-OVERWRITE) ----
            await setDoc(doc(db, 'users', u.uid), {
                uid:              u.uid,
                name:             u.name,
                email:            `${u.uid}@aura.com`,
                hair_type:        u.hair_type,
                dyson_device:     u.dyson_device,
                airwrap_health:   Math.max(0, Math.min(1, u.airwrap_health)),
                airstrait_health: Math.max(0, Math.min(1, u.airstrait_health)),
                ritual_depth:     'Ultimate',
                scalp_goal:       null,
                streak_days:      0,
                role:             'user',
                isDemo:           true,
                createdAt:        serverTimestamp()
            }, { merge: false }); // ← FORCE-OVERWRITE: no stale fields can survive

            // ---- /users/{demo_uid}/meta/cabinet  (FORCE-OVERWRITE) ----
            const m          = (u.uid.match(/_(\d+)$/) || [, '1'])[1];
            const variantIdx = (Number(m) - 1 + 3) % 3;
            const variants   = cabinetByHairType[u.hair_type] || [{ owned: [], fav: [] }];
            const sample     = variants[variantIdx] || variants[0];
            const expiry     = {};
            sample.owned.forEach(id => {
                const d = new Date();
                d.setDate(d.getDate() + 20 + Math.floor(Math.random() * 200));
                expiry[id] = d.toISOString();
            });
            await setDoc(doc(db, 'users', u.uid, 'meta', 'cabinet'), {
                owned:        sample.owned,
                fav:          sample.fav,
                expiry_dates: expiry,
                updated_at:   serverTimestamp()
            }, { merge: false }); // ← FORCE-OVERWRITE

            created++;
        } catch (e) {
            console.warn('Failed to write demo user', u.uid, e);
        }
    }

    // ------------------------------------------------------------------
    // 4) Refresh wisdomTips (still admin-authenticated)
    // ------------------------------------------------------------------
    if (btn) btn.textContent = 'Refreshing wisdom tips...';
    try {
        const existing = await getDocs(collection(db, 'wisdomTips'));
        for (const d of existing.docs) {
            await deleteDoc(doc(db, 'wisdomTips', d.id));
        }
        const tips = [
            {
                title:   'Aura Green Glow Juice',
                icon:    '🍏',
                content: 'Blend spinach, celery, green apple, and a dash of ginger. Rich in Vitamin A and C for ultimate scalp hydration!'
            },
            {
                title:   'Golden Hair Milk',
                icon:    '✨',
                content: 'Warm almond milk with turmeric and black pepper. Reduces scalp inflammation and promotes healthy hair growth.'
            }
        ];
        for (const t of tips) {
            await addDoc(collection(db, 'wisdomTips'), { ...t, updatedAt: serverTimestamp() });
        }
    } catch (e) {
        console.warn('seed tips err', e);
    }

    try { await signOut(auth); } catch (_) {}

    if (btn) { btn.disabled = false; btn.textContent = 'Seed demo accounts & data'; }
    toast(
        `Done — purged ${purged} stale users, wrote ${created}/9 demo users. ` +
        `Sign in as admin@aura.com to see a perfect 33% / 33% / 33% Community Pulse.`,
        'success'
    );
}


/* =============================================================================
   11.  HAIR-TYPE AVATAR  (real photo from the Flutter assets folder)
   =============================================================================
   Returns the markup that fills the dashboard hero's "your aura" card. The
   image filenames match the Flutter app's natural-hair illustrations:
        assets/images/straight_natural.jpg
        assets/images/wavy_natural.jpg
        assets/images/curly_natural.jpg
   ============================================================================= */
function avatarSvg(type) {
    const t = (type || 'wavy').toLowerCase();
    const known = ['straight', 'wavy', 'curly'];
    const safe  = known.includes(t) ? t : 'wavy';
    return `<img src="assets/images/${safe}_natural.jpg"
                  alt="${safe} hair"
                  class="character-img" />`;
}


/* =============================================================================
   12.  EXPOSE  +  AUTO-BOOTSTRAP
   ============================================================================= */
window.Aura = {
    boot,
    logout,
    submitProductRequest,
    saveWisdom,
    resetWisdomForm,
    addCatalogProduct,
    seedDemoData
};

window.handleSignIn         = handleSignIn;
window.handleSignUp         = handleSignUp;
window.handleForgotPassword = handleForgotPassword;
window.switchAuthTab        = switchAuthTab;

const pageMode = document.body && document.body.dataset && document.body.dataset.page;
if (pageMode) boot(pageMode);
