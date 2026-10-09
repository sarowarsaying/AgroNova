import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
const firebaseConfig = {
  apiKey: "AIzaSyB_pz_7e_HqTgA_uNwt80BNP8oPgJIP7jY",
  authDomain: "agronova-bd.firebaseapp.com",
  projectId: "agronova-bd",
  storageBucket: "agronova-bd.firebasestorage.app",
  messagingSenderId: "427537473864",
  appId: "1:427537473864:web:998eabeff6fdce1724d37d",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
