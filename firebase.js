import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { installCloud } from "./cloud.js";

const firebaseConfig = {
  apiKey: "AIzaSyCw13l9ibsdD2_mxCy85kwUfFuhy-Rz2Yg",
  authDomain: "bratik-family-menu-bb5cc.firebaseapp.com",
  projectId: "bratik-family-menu-bb5cc",
  storageBucket: "bratik-family-menu-bb5cc.firebasestorage.app",
  messagingSenderId: "718480128113",
  appId: "1:718480128113:web:4300ce5e2092ca586483d0"
};

const app = initializeApp(firebaseConfig);
installCloud(getAuth(app), getFirestore(app));
