
// firebase.js

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";

import {
  getAuth,
  getIdTokenResult,
  signInWithCustomToken,
  signOut
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

import {
  getDatabase,
  ref,
  set,
  push,
  onValue,
  off,
  runTransaction,
  query,
  orderByChild,
  equalTo
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

// Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyAwvDWmL-hGqXyTVGb7dQi-W1I-yJjc6-w",
  authDomain: "umak-smartlocker.firebaseapp.com",

  databaseURL: "https://umak-smartlocker-default-rtdb.asia-southeast1.firebasedatabase.app",

  projectId: "umak-smartlocker",
  storageBucket: "umak-smartlocker.firebasestorage.app",
  messagingSenderId: "78157115727",
  appId: "1:78157115727:web:49b139866d15cad32d553a",
  measurementId: "G-1MN00S40R9"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication
const auth = getAuth(app);

// Initialize Firebase Realtime Database
const database = getDatabase(app);

// Export Firebase instances and functions
export {
  app,
  auth,
  database,

  // Realtime Database functions
  ref,
  set,
  push,
  onValue,
  off,
  runTransaction,
  query,
  orderByChild,
  equalTo,

  // Firebase Authentication functions
  signInWithCustomToken,
  getIdTokenResult,
  signOut
};
