
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { User } from "firebase/auth";

import {
  registerUser,
  loginUser,
  logoutUser,
  observeAuthState,
  getUserRole,
  type UserRole,
} from "./firebase";

import StudentDashboard from "./components/StudentDashboard";
import AdminDashboard from "./components/AdminDashboard";

// ==================================================
// TYPES
// ==================================================

type AuthMode = "login" | "register";

type AuthScreenProps = {
  onLogin: (email: string, password: string) => Promise<void>;
  onRegister: (
    name: string,
    email: string,
    password: string
  ) => Promise<void>;
  loading: boolean;
  error: string;
};

// ==================================================
// HELPERS
// ==================================================

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

// ==================================================
// AUTHENTICATION SCREEN
// ==================================================

function AuthScreen({
  onLogin,
  onRegister,
  loading,
  error,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("login");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const isRegister = mode === "register";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isRegister) {
      if (!name.trim()) return;
      if (password.length < 6) return;
      if (password !== confirmPassword) return;

      await onRegister(name.trim(), email.trim(), password);
      return;
    }

    await onLogin(email.trim(), password);
  }

  function switchMode() {
    setMode(isRegister ? "login" : "register");
    setName("");
    setEmail("");
    setPassword("");
    setConfirmPassword("");
  }

  return (
    <main className="app-auth-page">
      {/* LEFT BRANDING PANEL */}

      <section className="app-auth-showcase">
        <div className="app-showcase-brand">
          <div className="app-brand-symbol">L</div>
          <span>LearnLite <strong>AI</strong></span>
        </div>

        <div className="app-showcase-content">
          <span className="app-eyebrow">
            YOUR PERSONAL AI LEARNING SPACE
          </span>

          <h1>
            Learn smarter.
            <br />
            <span>Learn anywhere.</span>
          </h1>

          <p>
            An intelligent learning companion that adapts to your
            needs, works offline, and helps you keep moving forward.
          </p>

          <div className="app-feature-list">
            <div className="app-feature">
              <span className="app-feature-icon">✦</span>
              <div>
                <strong>Hybrid AI assistance</strong>
                <small>Local and cloud AI working together</small>
              </div>
            </div>

            <div className="app-feature">
              <span className="app-feature-icon">◈</span>
              <div>
                <strong>Learn even offline</strong>
                <small>Your learning doesn't stop without internet</small>
              </div>
            </div>

            <div className="app-feature">
              <span className="app-feature-icon">✓</span>
              <div>
                <strong>Track your progress</strong>
                <small>Quizzes, activity and learning history</small>
              </div>
            </div>
          </div>
        </div>

        <div className="app-showcase-footer">
          Intelligent learning. Anywhere.
        </div>

        <div className="app-showcase-decoration app-decoration-one" />
        <div className="app-showcase-decoration app-decoration-two" />
      </section>

      {/* RIGHT AUTHENTICATION PANEL */}

      <section className="app-auth-main">
        <div className="app-auth-mobile-brand">
          <div className="app-brand-symbol">L</div>
          <span>LearnLite <strong>AI</strong></span>
        </div>

        <div className="app-auth-card">
          <div className="app-auth-heading">
            <span className="app-auth-overline">
              {isRegister ? "GET STARTED" : "WELCOME BACK"}
            </span>

            <h2>
              {isRegister
                ? "Create your account"
                : "Sign in to LearnLite"}
            </h2>

            <p>
              {isRegister
                ? "Create an account and begin your learning journey."
                : "Enter your details to continue where you left off."}
            </p>
          </div>

          {error && (
            <div className="app-auth-error" role="alert">
              <span>!</span>
              {error}
            </div>
          )}

          <form className="app-auth-form" onSubmit={handleSubmit}>
            {isRegister && (
              <div className="app-field">
                <label htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  type="text"
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  required
                />
              </div>
            )}

            <div className="app-field">
              <label htmlFor="auth-email">Email address</label>
              <input
                id="auth-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div className="app-field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={6}
                autoComplete={
                  isRegister ? "new-password" : "current-password"
                }
                required
              />
            </div>

            {isRegister && (
              <div className="app-field">
                <label htmlFor="auth-confirm-password">
                  Confirm password
                </label>

                <input
                  id="auth-confirm-password"
                  type="password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(event) =>
                    setConfirmPassword(event.target.value)
                  }
                  minLength={6}
                  autoComplete="new-password"
                  required
                />

                {password &&
                  confirmPassword &&
                  password !== confirmPassword && (
                    <small className="app-field-error">
                      Passwords do not match.
                    </small>
                  )}
              </div>
            )}

            <button
              type="submit"
              className="app-auth-submit"
              disabled={
                loading ||
                (isRegister && password !== confirmPassword)
              }
            >
              {loading
                ? "Please wait..."
                : isRegister
                  ? "Create account"
                  : "Sign in"}

              {!loading && <span>→</span>}
            </button>
          </form>

          <div className="app-auth-switch">
            {isRegister
              ? "Already have an account?"
              : "New to LearnLite AI?"}

            <button
              type="button"
              onClick={switchMode}
              disabled={loading}
            >
              {isRegister ? "Sign in" : "Create an account"}
            </button>
          </div>

          {isRegister && (
            <div className="app-student-note">
              <span>ⓘ</span>
              New accounts are registered with the student role.
            </div>
          )}
        </div>

        <div className="app-auth-bottom">
          <span>© {new Date().getFullYear()} LearnLite AI</span>
          <span>Hybrid Offline-First Learning</span>
        </div>
      </section>
    </main>
  );
}

// ==================================================
// LOADING SCREEN
// ==================================================

function LoadingScreen({ message }: { message: string }) {
  return (
    <main className="app-state-screen">
      <div className="app-state-card">
        <div className="app-state-logo">L</div>
        <h2>LearnLite <span>AI</span></h2>
        <p>{message}</p>
        <div className="app-spinner" />
      </div>
    </main>
  );
}

// ==================================================
// MAIN APPLICATION
// ==================================================

export default function App() {
  const [user, setUser] = useState<User | null>(null);

  const [authLoading, setAuthLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  const [role, setRole] = useState<UserRole | null>(null);
  const [roleLoading, setRoleLoading] = useState(false);
  const [roleError, setRoleError] = useState("");
  const [roleRetryCount, setRoleRetryCount] = useState(0);

  // ==================================================
  // OBSERVE AUTH STATE
  // ==================================================

  useEffect(() => {
    const unsubscribe = observeAuthState((currentUser) => {
      setUser(currentUser);
      setRole(null);
      setRoleError("");
      setAuthError("");
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // ==================================================
  // VERIFY USER ROLE
  // ==================================================

  useEffect(() => {
    let active = true;

    async function verifyRole() {
      if (!user) {
        setRole(null);
        setRoleLoading(false);
        setRoleError("");
        return;
      }

      setRole(null);
      setRoleLoading(true);
      setRoleError("");

      try {
        console.log("Verifying Firebase role for:", user.email);

        const verifiedRole = await getUserRole(user);

        if (!active) return;

        console.log("Verified user role:", verifiedRole);
        setRole(verifiedRole);
      } catch (error) {
        if (!active) return;

        console.error("Role verification failed:", error);
        setRoleError(getErrorMessage(error));
      } finally {
        if (active) setRoleLoading(false);
      }
    }

    verifyRole();

    return () => {
      active = false;
    };
  }, [user, roleRetryCount]);

  // ==================================================
  // LOGIN
  // ==================================================

  async function handleLogin(
    email: string,
    password: string
  ): Promise<void> {
    setActionLoading(true);
    setAuthError("");

    try {
      await loginUser(email, password);
      console.log("Login successful");
    } catch (error) {
      console.error("Login failed:", error);
      setAuthError(getErrorMessage(error));
    } finally {
      setActionLoading(false);
    }
  }

  // ==================================================
  // REGISTER
  // ==================================================

  async function handleRegister(
    name: string,
    email: string,
    password: string
  ): Promise<void> {
    setActionLoading(true);
    setAuthError("");

    try {
      await registerUser(name, email, password);
      console.log("Registration successful");
    } catch (error) {
      console.error("Registration failed:", error);
      setAuthError(getErrorMessage(error));
    } finally {
      setActionLoading(false);
    }
  }

  // ==================================================
  // LOGOUT
  // ==================================================

  async function handleLogout(): Promise<void> {
    setActionLoading(true);
    setAuthError("");

    try {
      await logoutUser();
      setRole(null);
      setRoleError("");
      console.log("Logged out successfully");
    } catch (error) {
      console.error("Logout failed:", error);
      setAuthError(getErrorMessage(error));
    } finally {
      setActionLoading(false);
    }
  }

  // ==================================================
  // RETRY ROLE VERIFICATION
  // ==================================================

  function handleRoleRetry() {
    setRole(null);
    setRoleError("");
    setRoleRetryCount((previous) => previous + 1);
  }

  // ==================================================
  // INITIAL AUTH LOADING
  // ==================================================

  if (authLoading) {
    return <LoadingScreen message="Checking your account..." />;
  }

  // ==================================================
  // NOT LOGGED IN
  // ==================================================

  if (!user) {
    return (
      <AuthScreen
        onLogin={handleLogin}
        onRegister={handleRegister}
        loading={actionLoading}
        error={authError}
      />
    );
  }

  // ==================================================
  // ROLE LOADING
  // ==================================================

  if (roleLoading || (!role && !roleError)) {
    return <LoadingScreen message="Preparing your dashboard..." />;
  }

  // ==================================================
  // ROLE VERIFICATION ERROR
  // ==================================================

  if (roleError) {
    return (
      <main className="app-state-screen">
        <div className="app-state-card app-role-error-card">
          <div className="app-state-logo">L</div>

          <h2>Account verification failed</h2>

          <p>
            We couldn't verify your account role. Please try again.
          </p>

          <div className="app-auth-error" role="alert">
            {roleError}
          </div>

          <button
            type="button"
            className="app-auth-submit"
            onClick={handleRoleRetry}
          >
            Retry verification <span>→</span>
          </button>

          <button
            type="button"
            className="app-secondary-button"
            onClick={handleLogout}
            disabled={actionLoading}
          >
            {actionLoading ? "Signing out..." : "Logout"}
          </button>
        </div>
      </main>
    );
  }

  if (!role) return null;

  // ==================================================
  // AUTHENTICATED APPLICATION
  // ==================================================

  return (
    <div className="app-root">
      <header className="app-topbar">
        <div className="app-topbar-brand">
          <div className="app-topbar-logo">L</div>

          <div className="app-topbar-brand-text">
            <strong>LearnLite <span>AI</span></strong>
            <small>Intelligent Learning Platform</small>
          </div>
        </div>

        <div className="app-topbar-right">
          <div className="app-role-indicator">
            <span className="app-role-dot" />
            {role === "admin" ? "Administrator" : "Student"}
          </div>

          <div className="app-topbar-divider" />

          <div className="app-account">
            <div className="app-account-avatar">
              {(user.displayName || user.email || "U")
                .charAt(0)
                .toUpperCase()}
            </div>

            <div className="app-account-details">
              <strong>{user.displayName || "Welcome"}</strong>
              <span>{user.email || "Signed in"}</span>
            </div>
          </div>

          <button
            type="button"
            className="app-topbar-logout"
            onClick={handleLogout}
            disabled={actionLoading}
          >
            <span>↪</span>
            {actionLoading ? "Signing out..." : "Logout"}
          </button>
        </div>
      </header>

      <div className="app-dashboard-content">
        {role === "admin" ? (
          <AdminDashboard user={user} />
        ) : (
          <StudentDashboard
            user={user}
            onLogout={handleLogout}
          />
        )}
      </div>
    </div>
  );
}
