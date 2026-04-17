import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyBT-59LIpt7fLUpORYjlNR5khEhhKL3Lus',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'poke-champions.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'poke-champions',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'poke-champions.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '878796745474',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:878796745474:web:98088d083ef5dd4658301b',
}

const app = initializeApp(firebaseConfig)
const auth = getAuth(app)

export { app, auth }
