import { ref, computed, readonly } from 'vue'
import { auth } from '../firebase'
import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
} from 'firebase/auth'

const user = ref(null)
const loading = ref(true)
const initialized = ref(false)

let initPromiseResolve
const initPromise = new Promise((resolve) => { initPromiseResolve = resolve })

onAuthStateChanged(auth, (firebaseUser) => {
  user.value = firebaseUser
  loading.value = false
  if (!initialized.value) {
    initialized.value = true
    initPromiseResolve()
  }
})

export function useAuth() {
  const isLoggedIn = computed(() => !!user.value)

  async function signInWithGoogle() {
    const provider = new GoogleAuthProvider()
    const result = await signInWithPopup(auth, provider)
    return result.user
  }

  async function signOut() {
    await firebaseSignOut(auth)
    user.value = null
  }

  async function getIdToken() {
    if (!user.value) return null
    return user.value.getIdToken()
  }

  async function waitForInit() {
    return initPromise
  }

  return {
    user: readonly(user),
    loading: readonly(loading),
    isLoggedIn,
    signInWithGoogle,
    signOut,
    getIdToken,
    waitForInit,
  }
}
