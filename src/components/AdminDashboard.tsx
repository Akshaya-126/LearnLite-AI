
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { User } from "firebase/auth";

import {
  collection,
  doc,
  getDocs,
} from "firebase/firestore";

import { cloudDb } from "../firebase";

// ==================================================
// TYPES
// ==================================================

type AdminDashboardProps = {
  user: User;
};

type FirestoreData = Record<string, unknown>;

type StudentProfile = {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
};

type AdminLearningRecord = {
  id: string;
  userId: string;
  question: string;
  answer: string;
  topic: string;
  route: string;
  routingReason: string;
  localInferenceTimeMs: number;
  cloudInferenceTimeMs: number;
  latencyMs: number;
  cloudStatus: string;
  status: string;
  syncStatus: string;
  createdAt: string;
};

type AdminLearningSession = {
  id: string;
  userId: string;
  durationSeconds: number;
  startedAt: string;
  endedAt: string;
  syncStatus: string;
};

type AdminQuizAttempt = {
  id: string;
  userId: string;
  topic: string;
  title: string;
  totalQuestions: number;
  correctAnswers: number;
  score: number;
  createdAt: string;
  syncStatus: string;
};

type AdminData = {
  users: StudentProfile[];
  records: AdminLearningRecord[];
  sessions: AdminLearningSession[];
  quizzes: AdminQuizAttempt[];
};

type AdminTab =
  | "overview"
  | "students"
  | "inference"
  | "activity";

type StudentStatistics = {
  requests: number;
  quizzes: number;
  studySeconds: number;
};

const EMPTY_DATA: AdminData = {
  users: [],
  records: [],
  sessions: [],
  quizzes: [],
};

// ==================================================
// HELPERS
// ==================================================

function getString(
  value: unknown,
  fallback = ""
): string {
  return typeof value === "string" ? value : fallback;
}

function getNumber(
  value: unknown,
  fallback = 0
): number {
  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : fallback;
}

function getDateString(value: unknown): string {
  if (!value) return "";

  let date: Date | null = null;

  if (typeof value === "string") {
    date = new Date(value);
  } else if (typeof value === "number") {
    // Supports Unix timestamps in seconds or milliseconds.
    date = new Date(
      value < 100000000000 ? value * 1000 : value
    );
  } else if (value instanceof Date) {
    date = value;
  } else if (typeof value === "object") {
    const timestamp = value as {
      toDate?: () => Date;
      seconds?: number;
    };

    if (typeof timestamp.toDate === "function") {
      date = timestamp.toDate();
    } else if (typeof timestamp.seconds === "number") {
      date = new Date(timestamp.seconds * 1000);
    }
  }

  if (!date || Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toISOString();
}

function formatDate(value: string): string {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(value: string): string {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number): string {
  const safeSeconds = Math.max(
    0,
    Math.floor(seconds)
  );

  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor(
    (safeSeconds % 3600) / 60
  );

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  if (minutes > 0) {
    return `${minutes}m`;
  }

  return `${safeSeconds}s`;
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "S"
  );
}

function getRoute(data: FirestoreData): string {
  const route = getString(
    data.route || data.inferenceSource
  ).toUpperCase();

  if (route.includes("LOCAL")) return "LOCAL";
  if (route.includes("CLOUD")) return "CLOUD";

  return "UNKNOWN";
}

function normalizeLearningRecord(
  id: string,
  userId: string,
  data: FirestoreData
): AdminLearningRecord {
  const localTime = getNumber(
    data.localInferenceTimeMs
  );

  const cloudTime = getNumber(
    data.cloudInferenceTimeMs
  );

  return {
    id,
    userId,
    question: getString(
      data.question,
      "Untitled request"
    ),
    answer: getString(data.answer),
    topic: getString(data.topic, "General"),
    route: getRoute(data),
    routingReason: getString(data.routingReason),
    localInferenceTimeMs: localTime,
    cloudInferenceTimeMs: cloudTime,
    latencyMs: getNumber(
      data.latencyMs,
      localTime + cloudTime
    ),
    cloudStatus: getString(data.cloudStatus),
    status: getString(data.status),
    syncStatus: getString(
      data.syncStatus,
      "unknown"
    ).toLowerCase(),
    createdAt: getDateString(data.createdAt),
  };
}

function normalizeSession(
  id: string,
  userId: string,
  data: FirestoreData
): AdminLearningSession {
  return {
    id,
    userId,
    durationSeconds: getNumber(data.durationSeconds),
    startedAt: getDateString(data.startedAt),
    endedAt: getDateString(data.endedAt),
    syncStatus: getString(
      data.syncStatus,
      "unknown"
    ).toLowerCase(),
  };
}

function normalizeQuiz(
  id: string,
  userId: string,
  data: FirestoreData
): AdminQuizAttempt {
  return {
    id,
    userId,
    topic: getString(data.topic, "General"),
    title: getString(data.title, "Quiz"),
    totalQuestions: getNumber(data.totalQuestions),
    correctAnswers: getNumber(data.correctAnswers),
    score: getNumber(data.score),
    createdAt: getDateString(
      data.createdAt || data.completedAt
    ),
    syncStatus: getString(
      data.syncStatus,
      "unknown"
    ).toLowerCase(),
  };
}

// ==================================================
// SMALL UI COMPONENTS
// ==================================================

function MetricCard({
  label,
  value,
  description,
  icon,
}: {
  label: string;
  value: string | number;
  description: string;
  icon: string;
}) {
  return (
    <div className="admin-metric-card">
      <div className="admin-metric-top">
        <span className="admin-metric-label">
          {label}
        </span>

        <span className="admin-metric-icon">
          {icon}
        </span>
      </div>

      <div className="admin-metric-value">
        {value}
      </div>

      <div className="admin-metric-description">
        {description}
      </div>
    </div>
  );
}

function StatusBadge({
  status,
}: {
  status: string;
}) {
  const normalized = status.toLowerCase();

  let className = "admin-status-neutral";
  let label = status || "Unknown";

  if (
    normalized === "synced" ||
    normalized === "completed" ||
    normalized === "success" ||
    normalized === "local"
  ) {
    className = "admin-status-success";
  } else if (
    normalized === "pending" ||
    normalized === "processing"
  ) {
    className = "admin-status-pending";
  } else if (
    normalized === "failed" ||
    normalized === "error" ||
    normalized === "cloud"
  ) {
    className = "admin-status-failed";
  } else if (normalized === "unknown") {
    label = "Unknown";
  }

  return (
    <span
      className={`admin-status-badge ${className}`}
    >
      {label}
    </span>
  );
}

function EmptyState({
  message,
}: {
  message: string;
}) {
  return (
    <div className="admin-empty-state">
      <div className="admin-empty-icon">📊</div>
      <p>{message}</p>
    </div>
  );
}

function SectionTitle({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="admin-section-title">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
    </div>
  );
}

// ==================================================
// MAIN ADMIN DASHBOARD
// ==================================================

export default function AdminDashboard({
  user,
}: AdminDashboardProps) {
  const [data, setData] = useState<AdminData>(
    EMPTY_DATA
  );

  const [activeTab, setActiveTab] =
    useState<AdminTab>("overview");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [studentSearch, setStudentSearch] =
    useState("");

  const [recordSearch, setRecordSearch] =
    useState("");

  // Prevent state updates after unmount and ignore stale requests.
  const mountedRef = useRef(false);
  const requestIdRef = useRef(0);

  // ==================================================
  // LOAD ADMIN DATA
  // ==================================================

  const loadAdminData = useCallback(async () => {
    const currentRequestId = ++requestIdRef.current;

    try {
      setError("");

      // Fetch registered profiles.
      const usersSnapshot = await getDocs(
        collection(cloudDb, "users")
      );

      const users: StudentProfile[] = [];
      const records: AdminLearningRecord[] = [];
      const sessions: AdminLearningSession[] = [];
      const quizzes: AdminQuizAttempt[] = [];

      // Fetch each user's subcollections.
      const studentResults = await Promise.all(
        usersSnapshot.docs.map(async (userDocument) => {
          const userId = userDocument.id;

          const profile =
            userDocument.data() as FirestoreData;

          const role = getString(
            profile.role,
            "student"
          ).toLowerCase();

          const student: StudentProfile = {
            id: userId,
            name: getString(
              profile.name,
              "Unnamed student"
            ),
            email: getString(
              profile.email,
              "No email"
            ),
            role,
            createdAt: getDateString(
              profile.createdAt
            ),
          };

          const userReference = doc(
            cloudDb,
            "users",
            userId
          );

          const [
            learningRecordsSnapshot,
            learningSessionsSnapshot,
            quizAttemptsSnapshot,
          ] = await Promise.all([
            getDocs(
              collection(
                userReference,
                "learningRecords"
              )
            ),
            getDocs(
              collection(
                userReference,
                "learningSessions"
              )
            ),
            getDocs(
              collection(
                userReference,
                "quizAttempts"
              )
            ),
          ]);

          return {
            student,

            records: learningRecordsSnapshot.docs.map(
              (recordDoc) =>
                normalizeLearningRecord(
                  recordDoc.id,
                  userId,
                  recordDoc.data() as FirestoreData
                )
            ),

            sessions: learningSessionsSnapshot.docs.map(
              (sessionDoc) =>
                normalizeSession(
                  sessionDoc.id,
                  userId,
                  sessionDoc.data() as FirestoreData
                )
            ),

            quizzes: quizAttemptsSnapshot.docs.map(
              (quizDoc) =>
                normalizeQuiz(
                  quizDoc.id,
                  userId,
                  quizDoc.data() as FirestoreData
                )
            ),
          };
        })
      );

      studentResults.forEach((result) => {
        users.push(result.student);
        records.push(...result.records);
        sessions.push(...result.sessions);
        quizzes.push(...result.quizzes);
      });

      // Sort newest records first.
      const newestFirst = (
        a: { createdAt?: string; startedAt?: string },
        b: { createdAt?: string; startedAt?: string }
      ) => {
        const dateA = new Date(
          a.createdAt || a.startedAt || ""
        ).getTime();

        const dateB = new Date(
          b.createdAt || b.startedAt || ""
        ).getTime();

        return (
          (Number.isFinite(dateB) ? dateB : 0) -
          (Number.isFinite(dateA) ? dateA : 0)
        );
      };

      records.sort(newestFirst);
      sessions.sort(newestFirst);
      quizzes.sort(newestFirst);

      // Ignore results from an outdated request.
      if (
        !mountedRef.current ||
        currentRequestId !== requestIdRef.current
      ) {
        return;
      }

      setData({
        users,
        records,
        sessions,
        quizzes,
      });
    } catch (err) {
      console.error(
        "Admin dashboard loading error:",
        err
      );

      if (
        mountedRef.current &&
        currentRequestId === requestIdRef.current
      ) {
        setError(
          "Unable to load platform analytics. Check your Firestore permissions and connection."
        );
      }
    }
  }, []);

  // ==================================================
  // INITIAL LOAD
  // ==================================================

  useEffect(() => {
    mountedRef.current = true;

    async function initialize() {
      setLoading(true);

      await loadAdminData();

      if (mountedRef.current) {
        setLoading(false);
      }
    }

    initialize();

    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, [loadAdminData]);

  // ==================================================
  // MANUAL REFRESH
  // ==================================================

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;

    setRefreshing(true);

    try {
      await loadAdminData();
    } finally {
      if (mountedRef.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [loadAdminData, refreshing]);

  // ==================================================
  // STUDENT LOOKUP
  // ==================================================

  const studentMap = useMemo(() => {
    return new Map(
      data.users.map((student) => [
        student.id,
        student,
      ])
    );
  }, [data.users]);

  // ==================================================
  // PRECOMPUTED STUDENT STATISTICS
  // ==================================================

  const studentStatistics = useMemo(() => {
    const statistics = new Map<
      string,
      StudentStatistics
    >();

    data.users.forEach((student) => {
      statistics.set(student.id, {
        requests: 0,
        quizzes: 0,
        studySeconds: 0,
      });
    });

    data.records.forEach((record) => {
      const stats = statistics.get(record.userId);

      if (stats) {
        stats.requests += 1;
      }
    });

    data.quizzes.forEach((quiz) => {
      const stats = statistics.get(quiz.userId);

      if (stats) {
        stats.quizzes += 1;
      }
    });

    data.sessions.forEach((session) => {
      const stats = statistics.get(session.userId);

      if (stats) {
        stats.studySeconds += session.durationSeconds;
      }
    });

    return statistics;
  }, [data]);

  // ==================================================
  // ANALYTICS
  // ==================================================

  const analytics = useMemo(() => {
    const totalStudents = data.users.filter(
      (student) => student.role !== "admin"
    ).length;

    const totalRequests = data.records.length;

    const localRecords = data.records.filter(
      (record) => record.route === "LOCAL"
    );

    const cloudRecords = data.records.filter(
      (record) => record.route === "CLOUD"
    );

    const unknownRequests = data.records.filter(
      (record) => record.route === "UNKNOWN"
    ).length;

    const localRequests = localRecords.length;
    const cloudRequests = cloudRecords.length;

    const localHandlingRate =
      totalRequests > 0
        ? (localRequests / totalRequests) * 100
        : 0;

    const averageLatency = (
      records: AdminLearningRecord[]
    ) => {
      const validRecords = records.filter(
        (record) => record.latencyMs > 0
      );

      if (validRecords.length === 0) return 0;

      return (
        validRecords.reduce(
          (total, record) =>
            total + record.latencyMs,
          0
        ) / validRecords.length
      );
    };

    const averageLocalLatency =
      averageLatency(localRecords);

    const averageCloudLatency =
      averageLatency(cloudRecords);

    const pendingSync =
      data.records.filter(
        (record) => record.syncStatus === "pending"
      ).length +
      data.sessions.filter(
        (session) => session.syncStatus === "pending"
      ).length +
      data.quizzes.filter(
        (quiz) => quiz.syncStatus === "pending"
      ).length;

    const failedSync =
      data.records.filter(
        (record) => record.syncStatus === "failed"
      ).length +
      data.sessions.filter(
        (session) => session.syncStatus === "failed"
      ).length +
      data.quizzes.filter(
        (quiz) => quiz.syncStatus === "failed"
      ).length;

    const totalStudySeconds = data.sessions.reduce(
      (total, session) =>
        total + session.durationSeconds,
      0
    );

    const totalQuizAttempts = data.quizzes.length;

    const averageQuizScore =
      totalQuizAttempts > 0
        ? data.quizzes.reduce(
            (total, quiz) => total + quiz.score,
            0
          ) / totalQuizAttempts
        : 0;

    const totalCorrectAnswers = data.quizzes.reduce(
      (total, quiz) =>
        total + quiz.correctAnswers,
      0
    );

    const totalQuizQuestions = data.quizzes.reduce(
      (total, quiz) =>
        total + quiz.totalQuestions,
      0
    );

    const quizAccuracy =
      totalQuizQuestions > 0
        ? (totalCorrectAnswers /
            totalQuizQuestions) *
          100
        : 0;

    const today = new Date().toDateString();

    const activeToday = new Set(
      data.sessions
        .filter((session) => {
          if (!session.startedAt) return false;

          return (
            new Date(
              session.startedAt
            ).toDateString() === today
          );
        })
        .map((session) => session.userId)
    ).size;

    return {
      totalStudents,
      totalRequests,
      localRequests,
      cloudRequests,
      unknownRequests,
      localHandlingRate,
      averageLocalLatency,
      averageCloudLatency,
      pendingSync,
      failedSync,
      totalStudySeconds,
      totalQuizAttempts,
      averageQuizScore,
      quizAccuracy,
      activeToday,
    };
  }, [data]);

  // ==================================================
  // STUDENT FILTER
  // ==================================================

  const filteredStudents = useMemo(() => {
    const search = studentSearch
      .toLowerCase()
      .trim();

    return data.users
      .filter((student) => student.role !== "admin")
      .filter((student) => {
        if (!search) return true;

        return (
          student.name
            .toLowerCase()
            .includes(search) ||
          student.email
            .toLowerCase()
            .includes(search)
        );
      });
  }, [data.users, studentSearch]);

  // ==================================================
  // INFERENCE FILTER
  // ==================================================

  const filteredRecords = useMemo(() => {
    const search = recordSearch
      .toLowerCase()
      .trim();

    if (!search) return data.records;

    return data.records.filter((record) => {
      const student = studentMap.get(record.userId);

      return (
        record.question
          .toLowerCase()
          .includes(search) ||
        record.topic
          .toLowerCase()
          .includes(search) ||
        record.route
          .toLowerCase()
          .includes(search) ||
        student?.name
          .toLowerCase()
          .includes(search) ||
        student?.email
          .toLowerCase()
          .includes(search)
      );
    });
  }, [
    data.records,
    recordSearch,
    studentMap,
  ]);

  // ==================================================
  // TOP LEARNING TOPICS
  // ==================================================

  const topTopics = useMemo(() => {
    const counts: Record<string, number> = {};

    data.records.forEach((record) => {
      const topic = record.topic || "General";

      counts[topic] = (counts[topic] || 0) + 1;
    });

    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [data.records]);

  // ==================================================
  // LOADING SCREEN
  // ==================================================

  if (loading) {
    return (
      <main className="admin-loading-screen">
        <div className="loading-spinner" />

        <h2>Loading Admin Dashboard</h2>

        <p>Collecting platform analytics...</p>
      </main>
    );
  }

  // ==================================================
  // DASHBOARD
  // ==================================================

  return (
    <main className="admin-dashboard">

      {/* HEADER */}

      <section className="admin-dashboard-header">
        <div>
          <div className="admin-eyebrow">
            LEARNLITE AI · ADMINISTRATION
          </div>

          <h1>Platform Dashboard</h1>

          <p>
            Monitor student activity, hybrid AI inference,
            learning performance and synchronization.
          </p>
        </div>

        <button
          type="button"
          className="admin-refresh-button"
          onClick={handleRefresh}
          disabled={refreshing}
        >
          <span>
            {refreshing ? "↻" : "⟳"}
          </span>

          {refreshing
            ? "Refreshing..."
            : "Refresh data"}
        </button>
      </section>

      {/* ERROR */}

      {error && (
        <div
          className="admin-error-banner"
          role="alert"
        >
          <span>{error}</span>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            Retry
          </button>
        </div>
      )}

      {/* NAVIGATION */}

      <nav className="admin-tabs">
        {(
          [
            ["overview", "Overview"],
            ["students", "Students"],
            ["inference", "AI Inference"],
            ["activity", "Learning Activity"],
          ] as [AdminTab, string][]
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            className={
              activeTab === tab
                ? "admin-tab active"
                : "admin-tab"
            }
            onClick={() => setActiveTab(tab)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* ==========================================
          OVERVIEW
      ========================================== */}

      {activeTab === "overview" && (
        <div className="admin-tab-content">

          <SectionTitle
            title="Platform Overview"
            description="A summary of registered students and platform usage."
          />

          <div className="admin-metrics-grid">
            <MetricCard
              label="Total Students"
              value={analytics.totalStudents}
              description="Registered student accounts"
              icon="👥"
            />

            <MetricCard
              label="Active Today"
              value={analytics.activeToday}
              description="Students with a session today"
              icon="⚡"
            />

            <MetricCard
              label="Learning Requests"
              value={analytics.totalRequests}
              description="Total recorded AI requests"
              icon="💬"
            />

            <MetricCard
              label="Quiz Attempts"
              value={analytics.totalQuizAttempts}
              description="Completed quiz records"
              icon="📝"
            />
          </div>

          <SectionTitle
            title="Hybrid AI Performance"
            description="How learning requests are distributed between local and cloud inference."
          />

          <div className="admin-overview-grid">

            {/* INFERENCE DISTRIBUTION */}

            <div className="admin-panel">
              <h3>Inference Distribution</h3>

              <div className="admin-distribution-total">
                {analytics.totalRequests}
                <span>Total requests</span>
              </div>

              <div className="admin-progress-track">
                <div
                  className="admin-progress-local"
                  style={{
                    width: `${
                      analytics.totalRequests > 0
                        ? (analytics.localRequests /
                            analytics.totalRequests) *
                          100
                        : 0
                    }%`,
                  }}
                />

                <div
                  className="admin-progress-cloud"
                  style={{
                    width: `${
                      analytics.totalRequests > 0
                        ? (analytics.cloudRequests /
                            analytics.totalRequests) *
                          100
                        : 0
                    }%`,
                  }}
                />
              </div>

              <div className="admin-legend">
                <div>
                  <span className="admin-legend-dot local" />
                  <span>Local inference</span>
                  <strong>
                    {analytics.localRequests}
                  </strong>
                </div>

                <div>
                  <span className="admin-legend-dot cloud" />
                  <span>Cloud inference</span>
                  <strong>
                    {analytics.cloudRequests}
                  </strong>
                </div>

                {analytics.unknownRequests > 0 && (
                  <div>
                    <span className="admin-legend-dot unknown" />
                    <span>Unclassified</span>
                    <strong>
                      {analytics.unknownRequests}
                    </strong>
                  </div>
                )}
              </div>

              <div className="admin-insight">
                <strong>
                  {analytics.localHandlingRate.toFixed(1)}%
                </strong>

                <span>
                  of recorded requests were handled locally.
                </span>
              </div>
            </div>

            {/* INFERENCE LATENCY */}

            <div className="admin-panel">
              <h3>Inference Latency</h3>

              <div className="admin-latency-row">
                <div>
                  <span className="admin-latency-dot local" />
                  <span>Average local latency</span>
                </div>

                <strong>
                  {analytics.averageLocalLatency.toFixed(0)} ms
                </strong>
              </div>

              <div className="admin-latency-row">
                <div>
                  <span className="admin-latency-dot cloud" />
                  <span>Average cloud latency</span>
                </div>

                <strong>
                  {analytics.averageCloudLatency.toFixed(0)} ms
                </strong>
              </div>

              <div className="admin-info-note">
                Latency is calculated from the inference
                timing fields stored with each learning
                request.
              </div>
            </div>
          </div>

          {/* LEARNING PERFORMANCE */}

          <SectionTitle
            title="Learning Performance"
            description="Aggregated study time and quiz performance."
          />

          <div className="admin-metrics-grid">
            <MetricCard
              label="Total Study Time"
              value={formatDuration(
                analytics.totalStudySeconds
              )}
              description="Combined recorded session duration"
              icon="⏱️"
            />

            <MetricCard
              label="Average Quiz Score"
              value={`${analytics.averageQuizScore.toFixed(1)}%`}
              description="Average stored quiz score"
              icon="🎯"
            />

            <MetricCard
              label="Quiz Accuracy"
              value={`${analytics.quizAccuracy.toFixed(1)}%`}
              description="Correct answers across recorded quizzes"
              icon="📈"
            />

            <MetricCard
              label="Pending Sync"
              value={analytics.pendingSync}
              description="Records waiting for synchronization"
              icon="🔄"
            />
          </div>

          {/* TOP TOPICS */}

          <SectionTitle
            title="Popular Learning Topics"
            description="Topics appearing most frequently in learning requests."
          />

          <div className="admin-panel">
            {topTopics.length === 0 ? (
              <EmptyState message="No learning topics recorded yet." />
            ) : (
              <div className="admin-topic-list">
                {topTopics.map(([topic, count]) => (
                  <div
                    className="admin-topic-row"
                    key={topic}
                  >
                    <span>{topic}</span>

                    <div className="admin-topic-bar-track">
                      <div
                        className="admin-topic-bar"
                        style={{
                          width: `${
                            (count / topTopics[0][1]) *
                            100
                          }%`,
                        }}
                      />
                    </div>

                    <strong>{count}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==========================================
          STUDENTS
      ========================================== */}

      {activeTab === "students" && (
        <div className="admin-tab-content">

          <SectionTitle
            title="Student Management"
            description="View registered student accounts and their learning activity."
          />

          <div className="admin-student-summary">
            <div>
              <strong>{analytics.totalStudents}</strong>
              <span>Total students</span>
            </div>

            <div>
              <strong>{analytics.activeToday}</strong>
              <span>Active today</span>
            </div>
          </div>

          <div className="admin-table-panel">

            <div className="admin-table-toolbar">
              <h3>Registered Students</h3>

              <input
                type="search"
                className="admin-search-input"
                placeholder="Search by name or email..."
                value={studentSearch}
                onChange={(event) =>
                  setStudentSearch(event.target.value)
                }
              />
            </div>

            {filteredStudents.length === 0 ? (
              <EmptyState message="No students match your search." />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Email</th>
                      <th>Learning Requests</th>
                      <th>Quiz Attempts</th>
                      <th>Study Time</th>
                      <th>Joined</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredStudents.map((student) => {
                      const stats =
                        studentStatistics.get(student.id);

                      return (
                        <tr key={student.id}>
                          <td>
                            <div className="admin-student-cell">
                              <div className="admin-avatar">
                                {getInitials(student.name)}
                              </div>

                              <strong>
                                {student.name}
                              </strong>
                            </div>
                          </td>

                          <td>{student.email}</td>

                          <td>
                            {stats?.requests ?? 0}
                          </td>

                          <td>
                            {stats?.quizzes ?? 0}
                          </td>

                          <td>
                            {formatDuration(
                              stats?.studySeconds ?? 0
                            )}
                          </td>

                          <td>
                            {formatDate(student.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="admin-table-footer">
              Showing {filteredStudents.length} of{" "}
              {analytics.totalStudents} students
            </div>
          </div>
        </div>
      )}

      {/* ==========================================
          AI INFERENCE
      ========================================== */}

      {activeTab === "inference" && (
        <div className="admin-tab-content">

          <SectionTitle
            title="AI Inference Monitoring"
            description="Inspect recorded learning requests and their inference routes."
          />

          <div className="admin-metrics-grid">
            <MetricCard
              label="Local Requests"
              value={analytics.localRequests}
              description="Handled by on-device inference"
              icon="📱"
            />

            <MetricCard
              label="Cloud Requests"
              value={analytics.cloudRequests}
              description="Escalated to cloud inference"
              icon="☁️"
            />

            <MetricCard
              label="Local Handling Rate"
              value={`${analytics.localHandlingRate.toFixed(1)}%`}
              description="Share of requests handled locally"
              icon="⚙️"
            />

            <MetricCard
              label="Failed Sync"
              value={analytics.failedSync}
              description="Records with failed synchronization"
              icon="⚠️"
            />
          </div>

          <div className="admin-table-panel">

            <div className="admin-table-toolbar">
              <h3>Inference Logs</h3>

              <input
                type="search"
                className="admin-search-input"
                placeholder="Search topic, request, student or route..."
                value={recordSearch}
                onChange={(event) =>
                  setRecordSearch(event.target.value)
                }
              />
            </div>

            {filteredRecords.length === 0 ? (
              <EmptyState message="No inference records found." />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Topic</th>
                      <th>Request</th>
                      <th>Route</th>
                      <th>Latency</th>
                      <th>Sync Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredRecords.map((record) => {
                      const student = studentMap.get(
                        record.userId
                      );

                      return (
                        <tr
                          key={`${record.userId}-${record.id}`}
                        >
                          <td>
                            {student?.name ||
                              "Unknown student"}
                          </td>

                          <td>{record.topic}</td>

                          <td>
                            <span
                              className="admin-request-text"
                              title={record.question}
                            >
                              {record.question}
                            </span>
                          </td>

                          <td>
                            <StatusBadge
                              status={record.route}
                            />
                          </td>

                          <td>
                            {record.latencyMs > 0
                              ? `${record.latencyMs.toFixed(0)} ms`
                              : "N/A"}
                          </td>

                          <td>
                            <StatusBadge
                              status={record.syncStatus}
                            />
                          </td>

                          <td>
                            {formatDateTime(
                              record.createdAt
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="admin-table-footer">
              Showing {filteredRecords.length} of{" "}
              {data.records.length} learning records
            </div>
          </div>
        </div>
      )}

      {/* ==========================================
          LEARNING ACTIVITY
      ========================================== */}

      {activeTab === "activity" && (
        <div className="admin-tab-content">

          <SectionTitle
            title="Learning Activity"
            description="Monitor recorded study sessions and quiz attempts across students."
          />

          <div className="admin-metrics-grid">
            <MetricCard
              label="Study Sessions"
              value={data.sessions.length}
              description="Total recorded sessions"
              icon="⏰"
            />

            <MetricCard
              label="Total Study Time"
              value={formatDuration(
                analytics.totalStudySeconds
              )}
              description="Combined student study duration"
              icon="📚"
            />

            <MetricCard
              label="Quiz Attempts"
              value={data.quizzes.length}
              description="Recorded quiz submissions"
              icon="📝"
            />

            <MetricCard
              label="Quiz Accuracy"
              value={`${analytics.quizAccuracy.toFixed(1)}%`}
              description="Overall correct-answer rate"
              icon="🎯"
            />
          </div>

          {/* STUDY SESSIONS */}

          <div className="admin-table-panel">
            <div className="admin-table-toolbar">
              <h3>Recent Study Sessions</h3>
            </div>

            {data.sessions.length === 0 ? (
              <EmptyState message="No study sessions recorded yet." />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Started At</th>
                      <th>Ended At</th>
                      <th>Duration</th>
                      <th>Sync Status</th>
                    </tr>
                  </thead>

                  <tbody>
                    {data.sessions
                      .slice(0, 50)
                      .map((session) => {
                        const student = studentMap.get(
                          session.userId
                        );

                        return (
                          <tr
                            key={`${session.userId}-${session.id}`}
                          >
                            <td>
                              {student?.name ||
                                "Unknown student"}
                            </td>

                            <td>
                              {formatDateTime(
                                session.startedAt
                              )}
                            </td>

                            <td>
                              {formatDateTime(
                                session.endedAt
                              )}
                            </td>

                            <td>
                              {formatDuration(
                                session.durationSeconds
                              )}
                            </td>

                            <td>
                              <StatusBadge
                                status={session.syncStatus}
                              />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* QUIZ ATTEMPTS */}

          <div className="admin-table-panel">
            <div className="admin-table-toolbar">
              <h3>Recent Quiz Attempts</h3>
            </div>

            {data.quizzes.length === 0 ? (
              <EmptyState message="No quiz attempts recorded yet." />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Quiz / Topic</th>
                      <th>Correct Answers</th>
                      <th>Total Questions</th>
                      <th>Score</th>
                      <th>Date</th>
                    </tr>
                  </thead>

                  <tbody>
                    {data.quizzes
                      .slice(0, 50)
                      .map((quiz) => {
                        const student = studentMap.get(
                          quiz.userId
                        );

                        return (
                          <tr
                            key={`${quiz.userId}-${quiz.id}`}
                          >
                            <td>
                              {student?.name ||
                                "Unknown student"}
                            </td>

                            <td>
                              {quiz.title || quiz.topic}
                            </td>

                            <td>
                              {quiz.correctAnswers}
                            </td>

                            <td>
                              {quiz.totalQuestions}
                            </td>

                            <td>
                              <strong>
                                {quiz.score}%
                              </strong>
                            </td>

                            <td>
                              {formatDateTime(
                                quiz.createdAt
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* FOOTER */}

      <footer className="admin-dashboard-footer">
        <span>
          LearnLite AI · Admin Monitoring
        </span>

        <span>
          Signed in as{" "}
          {user.email || "Administrator"}
        </span>
      </footer>
    </main>
  );
}
