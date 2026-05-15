import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCm9yvEwaFKpdb-2FdG7mvqxQVNLS9jWO4",
  authDomain: "mwangaza-shop-df11e.firebaseapp.com",
  databaseURL: "https://mwangaza-shop-df11e-default-rtdb.firebaseio.com",
  projectId: "mwangaza-shop-df11e",
  storageBucket: "mwangaza-shop-df11e.firebasestorage.app",
  messagingSenderId: "927740330994",
  appId: "1:927740330994:web:7d06b221e50e75efc4a16b",
  measurementId: "G-9VD5ZB77G7"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);