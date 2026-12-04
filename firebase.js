// Firebase 初始化與雲端服務匯出

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import {
  getStorage,
  ref,
  uploadString,
  getDownloadURL,
  listAll,
  deleteObject,
  getMetadata
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js";

export const GOOGLE_MAPS_API_KEY = "AIzaSyAuZGaiOUsMBGsJx77-ejrEkqzVbcAeitc";

const firebaseConfig = {
  apiKey: "AIzaSyCY8PYxIgP9bNvqz3KhY8MBCn0pdvIf9YM",
  authDomain: "goshuinmap-516113.firebaseapp.com",
  projectId: "goshuinmap-516113",
  storageBucket: "goshuinmap-516113.firebasestorage.app",
  messagingSenderId: "405174156801",
  appId: "1:405174156801:web:bd78a5c1dc2446ecc2ca00",
  measurementId: "G-WK6G8RPXQ1"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, "goshuinmap");
export const storage = getStorage(app);

export {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  ref,
  uploadString,
  getDownloadURL,
  listAll,
  deleteObject,
  getMetadata
};
