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
  runTransaction,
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
    throw new Error("Войдите в аккаунт");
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
    const snap = await getDoc(familyDoc());

    return snap.exists()
      ? snap.data().state
      : null;
  },

  async loadVersion() {
    const snap = await getDoc(familyDoc());

    return snap.exists()
      ? {
          state: snap.data().state,
          revision: snap.data().revision || 0
        }
      : {
          state: null,
          revision: 0
        };
  },

  async save(state, expectedRevision = null) {
    const ref = familyDoc();

    const clean = JSON.parse(
      JSON.stringify(state)
    );

    return runTransaction(db, async tx => {
      const snap = await tx.get(ref);

      const revision = snap.exists()
        ? snap.data().revision || 0
        : 0;

      if (
        expectedRevision !== null &&
        revision !== expectedRevision
      ) {
        throw new Error(
          "Данные изменились на другом телефоне"
        );
      }

      const next = revision + 1;

      tx.set(ref, {
        state: clean,
        revision: next,
        updatedAt: serverTimestamp()
      });

      return next;
    });
  },

  subscribe(callback, onError) {
    return onSnapshot(
      familyDoc(),
      snap => {
        if (snap.exists()) {
          callback(snap.data().state);
        }
      },
      onError
    );
  },

  subscribeVersion(callback, onError) {
    return onSnapshot(
      familyDoc(),
      snap => {
        if (
          snap.exists() &&
          !snap.metadata.hasPendingWrites
        ) {
          callback({
            state: snap.data().state,
            revision: snap.data().revision || 0
          });
        }
      },
      onError
    );
  }
};

window.dispatchEvent(
  new Event("bratik-cloud-ready")
);

console.log("Братик: Firebase Sync 2.0");
