
import { initializeApp } from "firebase/app";

import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  onAuthStateChanged,
  getIdTokenResult,
  type User,
} from "firebase/auth";

import {
  getFirestore,
  doc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";

import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from "firebase/app-check";

import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
} from "firebase/ai";

// ------------------------------------------
// 1. FIREBASE CONFIGURATION
// ------------------------------------------

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "edgepilot-ai-962e5.firebaseapp.com",
  projectId: "edgepilot-ai-962e5",
  storageBucket: "edgepilot-ai-962e5.firebasestorage.app",
  messagingSenderId: "613322467507",
  appId: "1:613322467507:web:7b696ce4ebee548c7268c6",
  measurementId: "G-MCXSCYQ95S",
};

const app = initializeApp(firebaseConfig);

// ------------------------------------------
// 2. FIREBASE APP CHECK
// ------------------------------------------

if (import.meta.env.DEV) {
  (
    self as typeof self & {
      FIREBASE_APPCHECK_DEBUG_TOKEN?: string;
    }
  ).FIREBASE_APPCHECK_DEBUG_TOKEN =
    import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN;
}

initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(
    import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY
  ),
  isTokenAutoRefreshEnabled: true,
});

// ------------------------------------------
// 3. FIREBASE AUTHENTICATION
// ------------------------------------------

export const auth = getAuth(app);

export type UserRole = "student" | "admin";

// Register a new student
export async function registerUser(
  name: string,
  email: string,
  password: string
): Promise<User> {
  const credential = await createUserWithEmailAndPassword(
    auth,
    email.trim(),
    password
  );

  const user = credential.user;

  await updateProfile(user, {
    displayName: name.trim(),
  });

  // Every public signup is a student.
  // Admin access must be assigned securely outside this function.
  await setDoc(doc(cloudDb, "users", user.uid), {
    name: name.trim(),
    email: user.email,
    role: "student",
    createdAt: serverTimestamp(),
  });

  return user;
}

// Login an existing user
export async function loginUser(
  email: string,
  password: string
): Promise<User> {
  const credential = await signInWithEmailAndPassword(
    auth,
    email.trim(),
    password
  );

  return credential.user;
}

// Logout
export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

// Observe login/logout changes
export function observeAuthState(
  callback: (user: User | null) => void
) {
  return onAuthStateChanged(auth, callback);
}

// Read role from trusted Firebase custom claims.
// Do not trust a role value supplied by the signup form.
export async function getUserRole(
  user: User
): Promise<UserRole> {
  const tokenResult = await getIdTokenResult(user, true);

  return tokenResult.claims.admin === true
    ? "admin"
    : "student";
}

// Temporary compatibility for older code.
// This no longer creates anonymous accounts.
export async function ensureAnonymousAuth(): Promise<User> {
  await auth.authStateReady();

  if (!auth.currentUser) {
    throw new Error("Please log in before syncing your learning data.");
  }

  return auth.currentUser;
}

// ------------------------------------------
// 4. FIRESTORE
// ------------------------------------------

export const cloudDb = getFirestore(app);

// ------------------------------------------
// 5. FIREBASE AI LOGIC
// ------------------------------------------

export const ai = getAI(app, {
  backend: new GoogleAIBackend(),
});

// ------------------------------------------
// 6. GEMINI NANO — ON-DEVICE ONLY
// ------------------------------------------

export const localModel = getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_ON_DEVICE,
});

// ------------------------------------------
// 7. GEMINI CLOUD — CLOUD ONLY
// ------------------------------------------

export const cloudModel = getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_IN_CLOUD,
});
