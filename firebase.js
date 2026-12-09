import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";

import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCw13l9ibsdD2_mxCy85kwUfFuhy-Rz2Yg",
  authDomain: "bratik-family-menu-bb5cc.firebaseapp.com",
  projectId: "bratik-family-menu-bb5cc",
  storageBucket: "bratik-family-menu-bb5cc.firebasestorage.app",
  messagingSenderId: "718480128113",
  appId: "1:718480128113:web:4300ce5e2092ca586483d0"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

function familyDoc() {
  if (!auth.currentUser) {
    throw new Error("Войдите в семейный аккаунт");
  }

  return doc(
    db,
    "users",
    auth.currentUser.uid,
    "family",
    "data"
  );
}

window.BratikCloud = {
  login(email, password) {
    return signInWithEmailAndPassword(
      auth, email, password
    );
  },

  logout() {
    return signOut(auth);
  },

  onUser(callback) {
    return onAuthStateChanged(auth, callback);
  },

  async load() {
    const snapshot = await getDoc(familyDoc());
    return snapshot.exists()
      ? snapshot.data().state
      : null;
  },

  async save(state) {
    await setDoc(familyDoc(), {
      state: JSON.parse(JSON.stringify(state)),
      updatedAt: serverTimestamp()
    });
  },

  subscribe(callback, onError) {
    return onSnapshot(
      familyDoc(),
      snapshot => {
        if (snapshot.exists()) {
          callback(snapshot.data().state);
        }
      },
      onError
    );
  }
};

window.dispatchEvent(
  new Event("bratik-cloud-ready")
);

console.log("Братик: Firebase подключён");
