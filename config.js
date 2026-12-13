// La clé Firebase web n'est pas un secret : la sécurité vient des règles Firestore/Storage
// (voir README.md). Restreins-la quand même à ton domaine GitHub Pages.
export const firebaseConfig = {
  apiKey: "AIzaSyDk_H4ReEjUHQr_7E_moyN-orl03mqD8TM",
  authDomain: "talcoseries.firebaseapp.com",
  databaseURL: "https://talcoseries-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "talcoseries",
  storageBucket: "talcoseries.firebasestorage.app",
  messagingSenderId: "1083024235119",
  appId: "1:1083024235119:web:af2ae3549e0c5016f14b9a",
  measurementId: "G-WXNWJ0H16L"
};
export const OPTIONS = {
  // E-mail à l'admin à chaque inscription (EmailJS, gratuit). Laisse vide pour désactiver.
  emailjs: { serviceId: "", templateId: "", publicKey: "" },
  // URL du Worker Cloudflare (ex. https://talcoseries-media.xxx.workers.dev), sans / final.
  b2: { worker: "https://talco-series.antoineclaudeai.workers.dev" },
  // true seulement si ton projet Firebase est en forfait Blaze (Storage l'exige).
  storageVideos: false
};
