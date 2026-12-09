import {
  browserLocalPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

import {
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export function installCloud(auth, db) {
  // Явно сохраняем сессию между перезапусками Safari/PWA. Если браузер
  // запрещает постоянное хранилище, Firebase продолжит работу с доступным ему.
  setPersistence(auth, browserLocalPersistence).catch(error => {
    console.warn("Братик: постоянная авторизация недоступна", error);
  });

  function familyDoc(uid = auth.currentUser?.uid) {
    if (!uid || auth.currentUser?.uid !== uid) {
      throw new Error("Войдите в аккаунт");
    }

    return doc(
      db,
      "users",
      uid,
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

    async loadVersion(uid) {
      const snap = await getDocFromServer(familyDoc(uid));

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

    async save(state, expectedRevision = null, uid) {
      const ref = familyDoc(uid);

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
          const error = new Error(
            "Данные изменились на другом телефоне"
          );
          error.code = "bratik/revision-conflict";
          throw error;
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

    subscribeVersion(callback, onError, uid) {
      return onSnapshot(
        familyDoc(uid),
        { includeMetadataChanges: true },
        snap => {
          if (
            snap.exists() &&
            !snap.metadata.hasPendingWrites &&
            !snap.metadata.fromCache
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

  console.log("Братик 7.0: Firebase Sync готов");
}
