
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import ReactMarkdown from "react-markdown";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth";
import remarkGfm from "remark-gfm";

import {
  localModel,
  cloudModel,
} from "../firebase";

import {
  getAllLearningRecords,
  getPendingCloudRequests,
  saveLearningRecord,
  updateLearningRecord,
  getAllLearningSessions,
  saveLearningSession,
  getAllQuizAttempts,
  saveQuizAttempt,
  getAllQueuedQuestions,
  saveQueuedQuestion,
  updateQueuedQuestion,
  type QueuedQuestion,
  type LearningRecord,
  type LearningSession,
  type QuizAttempt,
  type QuizQuestion,
  type QuizAnswer,
} from "../db";

import {
  syncAllPendingData,
  syncLearningRecord,
  syncLearningSession,
  syncQuizAttempt,
} from "../sync";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

// =====================================================
// TYPES
// =====================================================

type Page = "dashboard" | "learn" | "quiz" | "history";

type RouteDecision = {
  route: "LOCAL" | "CLOUD";
  taskType: string;
  reason: string;
  topic: string;
};

type QuizPayload = {
  questions: QuizQuestion[];
};

type GeneratedQuiz = {
  id: string;
  topic: string;
  status: "waiting" | "generating" | "ready" | "failed";
  questions: QuizQuestion[];
  error: string;
  createdAt: string;
};

type StudentDashboardProps = {
  user: User;
  onLogout: () => void;
};

// All AI calls share one promise-based lock so queue processing, pending
// cloud retries, Ask AI, and quiz generation never run model calls in parallel.
let inferenceChain: Promise<void> = Promise.resolve();

function runInferenceSequentially<T>(task: () => Promise<T>): Promise<T> {
  const current = inferenceChain.then(task, task);
  inferenceChain = current.then(
    () => undefined,
    () => undefined
  );
  return current;
}

// =====================================================
// HELPERS
// =====================================================

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "An unexpected error occurred.";
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return date.toLocaleString();
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getTopic(question: string): string {
  const text = question.toLowerCase();

  const topics: Record<string, string[]> = {
    Python: ["python", "loop", "list", "tuple", "dictionary"],

    "Machine Learning": [
      "machine learning",
      "supervised",
      "unsupervised",
      "regression",
      "classification",
    ],

    "Deep Learning": [
      "deep learning",
      "neural network",
      "cnn",
      "rnn",
      "backpropagation",
    ],

    "Data Structures": [
      "array",
      "stack",
      "queue",
      "linked list",
      "tree",
      "graph",
    ],

    "Artificial Intelligence": [
      "artificial intelligence",
      "generative ai",
      "llm",
      "transformer",
      "embedding",
    ],

    Mathematics: [
      "mathematics",
      "equation",
      "derivative",
      "integral",
      "probability",
    ],
  };

  for (const [topic, keywords] of Object.entries(topics)) {
    if (keywords.some((keyword) => text.includes(keyword))) {
      return topic;
    }
  }

  return "General Learning";
}

function decideRoute(question: string): RouteDecision {
  const text = question.toLowerCase();

  const complexPatterns = [
    "step by step derivation",
    "derive mathematically",
    "prove mathematically",
    "compare and justify",
    "analyze this research paper",
    "research paper analysis",
    "debug this code",
    "debug the following",
    "find the error in this code",
    "multi-step numerical",
    "advanced numerical",
    "in-depth analysis",
  ];

  const requiresCloud = complexPatterns.some((pattern) =>
    text.includes(pattern)
  );

  const topic = getTopic(question);

  if (requiresCloud) {
    return {
      route: "CLOUD",
      taskType: "Advanced reasoning",
      reason:
        "This request appears to require deeper, multi-step reasoning.",
      topic,
    };
  }

  return {
    route: "LOCAL",
    taskType: "Routine learning",
    reason:
      "This is a routine learning task suitable for on-device inference.",
    topic,
  };
}

function makeQuizTitle(question: string): string {
  const clean = question.replace(/\s+/g, " ").trim();

  return clean.length > 58
    ? `${clean.slice(0, 58)}...`
    : clean;
}


function parseQuizResponse(raw: string): QuizQuestion[] {
  const cleaned = raw
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");

  if (start === -1 || end === -1) {
    throw new Error(
      "The AI did not return valid quiz JSON. Please try again."
    );
  }

  // Remove trailing commas before closing } or ]
  const jsonText = cleaned
    .slice(start, end + 1)
    .replace(/,\s*([}\]])/g, "$1");

  let parsed: QuizPayload;

  try {
    parsed = JSON.parse(jsonText) as QuizPayload;
  } catch {
    console.error("Invalid quiz JSON from AI:", cleaned);

    throw new Error(
      "The AI returned malformed quiz data. Please generate the quiz again."
    );
  }

  if (
    !Array.isArray(parsed.questions) ||
    parsed.questions.length !== 5
  ) {
    throw new Error(
      "The generated quiz must contain exactly five questions."
    );
  }

  return parsed.questions.map((question, index) => {
    if (
      typeof question.question !== "string" ||
      !Array.isArray(question.options) ||
      question.options.length !== 4
    ) {
      throw new Error(
        `Question ${index + 1} has an invalid structure.`
      );
    }

    const options = question.options.map(
      (option, optionIndex) => {
        const text =
          typeof option === "string"
            ? option
            : option.text;

        return {
          id:
            typeof option === "string"
              ? String.fromCharCode(65 + optionIndex)
              : String(
                  option.id ||
                    String.fromCharCode(65 + optionIndex)
                ),
          text: String(text || ""),
        };
      }
    );

    const rawCorrect = String(
      question.correctAnswer || ""
    ).trim();

    const matchingOption =
      options.find(
        (option) =>
          option.id.toLowerCase() ===
          rawCorrect.toLowerCase()
      ) ||
      options.find(
        (option) =>
          option.text.toLowerCase() ===
          rawCorrect.toLowerCase()
      );

    const letterIndex = ["A", "B", "C", "D"].indexOf(
      rawCorrect.toUpperCase()
    );

    const correctOption =
      matchingOption ||
      (letterIndex >= 0
        ? options[letterIndex]
        : undefined);

    if (!correctOption) {
      throw new Error(
        `Question ${index + 1} has an invalid correct answer.`
      );
    }

    return {
      id: String(
        question.id || `question-${index + 1}`
      ),
      question: question.question,
      options,
      correctAnswer: correctOption.id,
      explanation: String(
        question.explanation ||
          "Review the concept and try again."
      ),
    };
  });
}

async function extractDocumentText(file: File): Promise<string> {
  const maxFileSize = 10 * 1024 * 1024;

  if (file.size > maxFileSize) {
    throw new Error("Please choose a document smaller than 10 MB.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase();

  if (extension === "txt") {
    return (await file.text()).trim();
  }

  if (extension === "docx") {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value.trim();
  }

  if (extension === "pdf") {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
    }).promise;

    const pageTexts: string[] = [];

    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const textContent = await page.getTextContent();

        const pageText = textContent.items
          .map((item) => {
            if ("str" in item && typeof item.str === "string") {
              return item.str;
            }
            return "";
          })
          .join(" ");

        pageTexts.push(pageText);
      }
    } finally {
      await pdf.cleanup();
    }

    return pageTexts.join("\n").trim();
  }

  throw new Error("Unsupported file type. Please upload a PDF, DOCX, or TXT file.");
}

function formatStudyDuration(seconds: number): string {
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

// =====================================================
// REUSABLE COMPONENTS
// =====================================================

function MarkdownContent({
  content,
}: {
  content: string;
}) {
  return (
    <div className="markdown-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function StatCard({
  title,
  value,
  description,
}: {
  title: string;
  value: string | number;
  description: string;
}) {
  return (
    <div className="ll-card">
      <div className="ll-muted">{title}</div>

      <div className="ll-stat-value">
        {value}
      </div>

      <div className="ll-small-muted">
        {description}
      </div>
    </div>
  );
}

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <div className="ll-section-heading">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className="ll-primary-button"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

// =====================================================
// STUDENT DASHBOARD
// =====================================================

export default function StudentDashboard({
  user,
}: StudentDashboardProps) {
  const [page, setPage] = useState<Page>("dashboard");

  const [records, setRecords] = useState<LearningRecord[]>([]);
  const [sessions, setSessions] = useState<LearningSession[]>([]);
  const [quizzes, setQuizzes] = useState<QuizAttempt[]>([]);

  const [selectedQuiz, setSelectedQuiz] =
    useState<QuizAttempt | null>(null);


  const [loading, setLoading] = useState(false);

  const [isOnline, setIsOnline] = useState(
    navigator.onLine
  );

  const [error, setError] = useState("");
  const [status, setStatus] = useState("Ready to learn");

  // AI learning state.

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");

  // Uploaded document state. Text is extracted in the browser.
  const [documentName, setDocumentName] = useState("");
  const [documentText, setDocumentText] = useState("");
  const [documentConsent, setDocumentConsent] = useState(false);
  const [documentLoading, setDocumentLoading] = useState(false);

  const [route, setRoute] = useState<
    "LOCAL" | "CLOUD" | null
  >(null);

  // Quiz state.

  const [quizTopic, setQuizTopic] = useState("");

  const [quizQuestions, setQuizQuestions] =
    useState<QuizQuestion[]>([]);

  const [quizIndex, setQuizIndex] = useState(0);

  const [selectedOption, setSelectedOption] =
    useState<string | null>(null);

  const [quizAnswers, setQuizAnswers] =
    useState<QuizAnswer[]>([]);

  const [answerRevealed, setAnswerRevealed] =
    useState(false);

  const [quizStartedAt, setQuizStartedAt] =
    useState("");

  const [quizFinished, setQuizFinished] =
    useState(false);

  const [lastQuizScore, setLastQuizScore] =
    useState<number | null>(null);

  const [quizHistory, setQuizHistory] =
    useState<QuizAttempt | null>(null);

  // Separate topic-based quiz queue. Generated quizzes are shown on Quick Quiz.
  const [quizStackDraft, setQuizStackDraft] = useState("");
  const [quizStackStagedTopics, setQuizStackStagedTopics] = useState<string[]>([]);
  const [generatedQuizzes, setGeneratedQuizzes] = useState<GeneratedQuiz[]>([]);
  const [quizQueueBusy, setQuizQueueBusy] = useState(false);
  const quizQueueWorkerRef = useRef(false);

  // History detail state.

  const [selectedRecord, setSelectedRecord] =
    useState<LearningRecord | null>(null);

  const [historySearch, setHistorySearch] = useState("");
  const [historyFilter, setHistoryFilter] =
    useState("ALL");

  // Multi-question queue state. Each line entered by the student becomes
  // one independently routed question in the persistent IndexedDB queue.
  const [queueDraft, setQueueDraft] = useState("");
  const [queueStagedQuestions, setQueueStagedQuestions] = useState<string[]>([]);
  const [queuedQuestions, setQueuedQuestions] =
    useState<QueuedQuestion[]>([]);
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [queueBusy, setQueueBusy] = useState(false);
  const queueWorkerRef = useRef(false);
  const queueNotificationRef = useRef(false);

  // ===================================================
  // NETWORK STATE
  // ===================================================

  useEffect(() => {
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);

    window.addEventListener("online", online);
    window.addEventListener("offline", offline);

    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, []);

  // ===================================================
  // LOAD STUDENT DATA
  // ===================================================

  const refreshData = useCallback(async () => {
    if (!user) return;

    try {
      const [
        newRecords,
        newSessions,
        newQuizzes,
      ] = await Promise.all([
        getAllLearningRecords(user.uid),
        getAllLearningSessions(user.uid),
        getAllQuizAttempts(user.uid),
      ]);

      setRecords(newRecords);
      setSessions(newSessions);
      setQuizzes(newQuizzes);
    } catch (err) {
      console.error(
        "Unable to load learning data:",
        err
      );

      setError(getErrorMessage(err));
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void refreshData();
    }
  }, [user, refreshData]);

  // ===================================================
  // PERSISTENT QUESTION QUEUE
  // ===================================================

  const refreshQueue = useCallback(async () => {
    if (!user) return;
    const stored = await getAllQueuedQuestions(user.uid);
    // A tab may have closed while an item was marked processing. Reset it
    // to waiting so the next app session can safely resume the queue.
    const recovered: QueuedQuestion[] = [];
    for (const item of stored) {
      if (item.status === "processing") {
        await updateQueuedQuestion(user.uid, item.id, { status: "waiting", route: null, startedAt: null });
        recovered.push({ ...item, status: "waiting", route: null, startedAt: null });
      } else {
        recovered.push(item);
      }
    }
    setQueuedQuestions(recovered);
    setQueueLoaded(true);
  }, [user]);

  useEffect(() => {
    void refreshQueue().catch((err) => {
      console.error("Unable to load question queue:", err);
      setError(`Unable to load question queue: ${getErrorMessage(err)}`);
    });
  }, [refreshQueue]);

  function addQuestionToStack() {
    const questionText = queueDraft.trim();
    if (!questionText) return;

    setQueueStagedQuestions((previous) => [...previous, questionText]);
    setQueueDraft("");
    setStatus(`Question ${queueStagedQuestions.length + 1} added. You can enter the next question.`);
  }

  async function submitQuestionStack() {
    if (!user || queueBusy) return;

    const questions = [
      ...queueStagedQuestions,
      ...(queueDraft.trim() ? [queueDraft.trim()] : []),
    ];

    if (questions.length === 0) return;

    const batchId = crypto.randomUUID();
    const batchStartTime = Date.now();

    try {
      for (const [index, text] of questions.entries()) {
        const item: QueuedQuestion = {
          id: crypto.randomUUID(),
          userId: user.uid,
          batchId,
          question: text,
          status: "waiting",
          route: null,
          answer: "",
          error: "",
          // Unique increasing timestamps preserve the exact insertion order,
          // even when all items are submitted in the same batch.
          createdAt: new Date(batchStartTime + index).toISOString(),
          startedAt: null,
          completedAt: null,
        };
        await saveQueuedQuestion(item);
      }

      setQueueDraft("");
      setQueueStagedQuestions([]);
      queueNotificationRef.current = false;
      await refreshQueue();
      setStatus(`${questions.length} question${questions.length === 1 ? "" : "s"} submitted. Processing will begin in order.`);
    } catch (err) {
      setError(`Could not submit questions: ${getErrorMessage(err)}`);
    }
  }

  async function retryFailedQueueItems() {
    if (!user) return;
    try {
      const failed = queuedQuestions.filter((item) => item.status === "failed");
      for (const item of failed) {
        await updateQueuedQuestion(user.uid, item.id, {
          status: "waiting",
          route: null,
          error: "",
          startedAt: null,
          completedAt: null,
        });
      }
      await refreshQueue();
      setStatus(`${failed.length} failed question${failed.length === 1 ? "" : "s"} returned to the queue`);
    } catch (err) {
      setError(`Could not retry failed questions: ${getErrorMessage(err)}`);
    }
  }

  const processQuestionQueue = useCallback(async () => {
    if (!user || !queueLoaded || queueWorkerRef.current) return;
    queueWorkerRef.current = true;
    setQueueBusy(true);

    try {
      let items = await getAllQueuedQuestions(user.uid);
      items = items.sort((a, b) => {
        const timeDifference = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return timeDifference !== 0 ? timeDifference : a.id.localeCompare(b.id);
      });

      for (const item of items) {
        if (item.status !== "waiting") continue;

        const decision = decideRoute(item.question);
        if (decision.route === "CLOUD" && !navigator.onLine) {
          setStatus("A queued question needs Cloud AI. Queue paused until internet is available.");
          break;
        }

        const startedAt = new Date().toISOString();
        await updateQueuedQuestion(user.uid, item.id, { status: "processing", route: decision.route, startedAt, error: "" });
        setQueuedQuestions((previous) => previous.map((q) => q.id === item.id ? { ...q, status: "processing", route: decision.route, startedAt, error: "" } : q));
        setStatus(`Processing queued question ${items.indexOf(item) + 1} of ${items.length} using ${decision.route} AI...`);

        try {
          const start = performance.now();
          const prompt = decision.route === "LOCAL"
            ? `You are LearnLite AI, a student learning assistant.\n\nExplain the question accurately in beginner-friendly language. Use clear headings and a logical step-by-step structure. Explain difficult ideas fully and include relevant examples. Use equations or code when they help understanding. Provide enough detail; do not artificially shorten the explanation.\n\nStudent question:\n${item.question}`
            : `You are LearnLite AI, an advanced educational assistant.\n\nAnswer accurately and explain complex concepts in a clear, logical sequence. Show the important reasoning steps. Include relevant examples, equations, or code where appropriate. State uncertainty when information is insufficient; do not invent facts. Provide a sufficiently detailed explanation.\n\nStudent question:\n${item.question}`;
          const result = await runInferenceSequentially(() =>
            decision.route === "LOCAL"
              ? localModel.generateContent(prompt)
              : cloudModel.generateContent(prompt)
          );
          const generatedAnswer = result.response.text();
          const elapsed = Math.round(performance.now() - start);
          const createdAt = new Date().toISOString();
          const record: LearningRecord = {
            id: crypto.randomUUID(),
            userId: user.uid,
            question: item.question,
            answer: generatedAnswer,
            topic: decision.topic,
            taskType: decision.taskType,
            route: decision.route,
            routingReason: decision.reason,
            localInferenceTimeMs: decision.route === "LOCAL" ? elapsed : 0,
            cloudInferenceTimeMs: decision.route === "CLOUD" ? elapsed : null,
            cloudStatus: decision.route === "CLOUD" ? "completed" : "not_required",
            createdAt,
            syncStatus: "pending",
          };

          await saveLearningRecord(record);
          await updateQueuedQuestion(user.uid, item.id, { status: "completed", route: decision.route, answer: generatedAnswer, error: "", completedAt: new Date().toISOString() });
          if (navigator.onLine) {
            try { await syncLearningRecord(record); }
            catch (syncError) { console.warn("Queued answer saved locally; sync will retry:", syncError); }
          }
          setQueuedQuestions((previous) => previous.map((q) => q.id === item.id ? { ...q, status: "completed", route: decision.route, answer: generatedAnswer, error: "", completedAt: new Date().toISOString() } : q));
          await refreshData();
        } catch (err) {
          const message = getErrorMessage(err);
          await updateQueuedQuestion(user.uid, item.id, { status: "failed", error: message, completedAt: new Date().toISOString() });
          setQueuedQuestions((previous) => previous.map((q) => q.id === item.id ? { ...q, status: "failed", error: message, completedAt: new Date().toISOString() } : q));
          console.error("Queued question failed:", item.question, err);
        }
      }

      await refreshQueue();
      await refreshData();
      const latest = await getAllQueuedQuestions(user.uid);
      const unfinished = latest.some((item) => item.status === "waiting" || item.status === "processing");
      if (!unfinished && latest.some((item) => item.status === "completed")) {
        setStatus("All queued questions have been processed");
        if ("Notification" in window && Notification.permission === "granted" && !queueNotificationRef.current) {
          new Notification("LearnLite AI", { body: "All queued questions have been processed. Your answers are ready on the dashboard." });
          queueNotificationRef.current = true;
        }
      }
    } catch (err) {
      console.error("Question queue processing error:", err);
      setError(`Queue processing error: ${getErrorMessage(err)}`);
    } finally {
      queueWorkerRef.current = false;
      setQueueBusy(false);
    }
  }, [user, queueLoaded, refreshQueue, refreshData]);

  useEffect(() => {
    if (!queueLoaded || !isOnline && queuedQuestions.some((item) => item.status === "waiting" && decideRoute(item.question).route === "CLOUD")) return;
    if (queuedQuestions.some((item) => item.status === "waiting")) {
      void processQuestionQueue();
    }
  }, [queueLoaded, queuedQuestions, isOnline, processQuestionQueue]);

  // ===================================================
  // ACTIVE LEARNING SESSION TRACKER
  // ===================================================

  useEffect(() => {
    if (!user) return;

    const now = new Date();

    let session: LearningSession = {
      id: crypto.randomUUID(),
      userId: user.uid,
      startedAt: now.toISOString(),
      endedAt: null,
      lastActivityAt: now.toISOString(),
      durationSeconds: 0,
      activityDate: localDateKey(now),
      syncStatus: "pending",
    };

    let lastActivityTime = Date.now();
    let lastTick = Date.now();
    let saving = false;

    const activityEvents = [
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
      "pointerdown",
    ] as const;

    const markActivity = () => {
      lastActivityTime = Date.now();

      session = {
        ...session,
        lastActivityAt: new Date().toISOString(),
      };
    };

    activityEvents.forEach((event) => {
      window.addEventListener(
        event,
        markActivity,
        { passive: true }
      );
    });

    const saveCurrentSession = async () => {
      if (saving) return;

      saving = true;

      try {
        await saveLearningSession(session);

        setSessions((previous) => {
          const exists = previous.some(
            (item) => item.id === session.id
          );

          const updated = exists
            ? previous.map((item) =>
                item.id === session.id
                  ? session
                  : item
              )
            : [session, ...previous];

          return updated.sort(
            (a, b) =>
              new Date(b.startedAt).getTime() -
              new Date(a.startedAt).getTime()
          );
        });

        if (navigator.onLine) {
          await syncLearningSession(session);
        }
      } catch (err) {
        console.error(
          "Session save/sync failed:",
          err
        );
      } finally {
        saving = false;
      }
    };

    const interval = window.setInterval(() => {
      const currentTime = Date.now();

      const elapsed = Math.min(
        Math.max(
          0,
          Math.round(
            (currentTime - lastTick) / 1000
          )
        ),
        20
      );

      lastTick = currentTime;

      const visible =
        document.visibilityState === "visible";

      const recentlyActive =
        currentTime - lastActivityTime <= 60_000;

      if (visible && recentlyActive) {
        session = {
          ...session,
          durationSeconds:
            session.durationSeconds + elapsed,
          lastActivityAt: new Date(
            lastActivityTime
          ).toISOString(),
        };
      }

      void saveCurrentSession();
    }, 15_000);

    const handleVisibility = () => {
      if (
        document.visibilityState === "visible"
      ) {
        lastActivityTime = Date.now();
        lastTick = Date.now();
      }

      void saveCurrentSession();
    };

    document.addEventListener(
      "visibilitychange",
      handleVisibility
    );

    void saveCurrentSession();

    return () => {
      window.clearInterval(interval);

      activityEvents.forEach((event) => {
        window.removeEventListener(
          event,
          markActivity
        );
      });

      document.removeEventListener(
        "visibilitychange",
        handleVisibility
      );

      session = {
        ...session,
        endedAt: new Date().toISOString(),
      };

      void saveCurrentSession();
    };
  }, [user?.uid]);

  // ===================================================
  // OFFLINE SYNC
  // ===================================================

  const synchronize = useCallback(async () => {
    if (!user || !navigator.onLine) return;

    try {
      setStatus(
        "Synchronizing offline learning data..."
      );

      const result = await syncAllPendingData();

      console.info(
        "LearnLite synchronization:",
        result
      );

      await refreshData();

      setStatus(
        result.total > 0
          ? `${result.total} records synchronized`
          : "All learning data is synchronized"
      );
    } catch (err) {
      console.error(
        "Synchronization failed:",
        err
      );

      setStatus(
        "Synchronization will be retried"
      );
    }
  }, [user, refreshData]);

  useEffect(() => {
    if (user && isOnline) {
      void synchronize();
    }
  }, [user, isOnline, synchronize]);

  // ===================================================
  // RETRY PENDING CLOUD REQUESTS
  // ===================================================

  useEffect(() => {
    if (!user || !isOnline) return;

    let cancelled = false;

    async function processPendingRequests() {
      if (!user) return;

      try {
        const pending =
          await getPendingCloudRequests(user.uid);

        for (const record of pending) {
          if (cancelled) return;

          try {
            const start = performance.now();

            const result =
              await runInferenceSequentially(() =>
                cloudModel.generateContent(
                `You are LearnLite AI, an advanced educational assistant.

Explain the student's question accurately and clearly.
Break down difficult concepts into understandable steps.
Use examples, equations, or code where appropriate.
Do not invent facts.

Student question:
${record.question}`
                )
              );

            const cloudAnswer =
              result.response.text();

            const elapsed = Math.round(
              performance.now() - start
            );

            await updateLearningRecord(
              user.uid,
              record.id,
              {
                answer: cloudAnswer,
                cloudInferenceTimeMs: elapsed,
                cloudStatus: "completed",
              }
            );

            const updatedRecord: LearningRecord = {
              ...record,
              answer: cloudAnswer,
              cloudInferenceTimeMs: elapsed,
              cloudStatus: "completed",
              syncStatus: "pending",
            };

            await syncLearningRecord(updatedRecord);
          } catch (err) {
            console.error(
              "Pending cloud request failed:",
              err
            );

            await updateLearningRecord(
              user.uid,
              record.id,
              {
                cloudStatus: "failed",
              }
            );
          }
        }

        if (!cancelled) {
          await refreshData();
        }
      } catch (err) {
        console.error(
          "Unable to process pending cloud requests:",
          err
        );
      }
    }

    void processPendingRequests();

    return () => {
      cancelled = true;
    };
  }, [user?.uid, isOnline, refreshData]);

  // ===================================================
  // DOCUMENT UPLOAD
  // ===================================================

  async function handleDocumentUpload(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];

    // Allow selecting the same file again after removing it.
    event.target.value = "";

    if (!file) return;

    setDocumentLoading(true);
    setError("");
    setDocumentName("");
    setDocumentText("");
    setDocumentConsent(false);

    try {
      const extractedText = await extractDocumentText(file);

      if (!extractedText) {
        throw new Error(
          "No readable text was found. Scanned PDFs may need OCR before they can be used."
        );
      }

      // Keep the prompt bounded to avoid sending extremely large documents.
      const maxCharacters = 60000;
      const clippedText = extractedText.slice(0, maxCharacters);

      setDocumentName(file.name);
      setDocumentText(clippedText);
      setStatus(
        extractedText.length > maxCharacters
          ? "Document ready (text shortened to fit the AI context)"
          : "Document ready to use"
      );
    } catch (err) {
      setError(`Unable to read document: ${getErrorMessage(err)}`);
      setStatus("Document could not be processed");
    } finally {
      setDocumentLoading(false);
    }
  }

  function removeDocument() {
    setDocumentName("");
    setDocumentText("");
    setDocumentConsent(false);
    setStatus("Document removed");
  }

  // ===================================================
  // ASK LEARNLITE AI
  // ===================================================

  async function askLearnLite(routeOverride?: "LOCAL" | "CLOUD") {
    if (
      !question.trim() ||
      loading ||
      !user
    ) {
      return;
    }

    const questionText = question.trim();

    const decision = decideRoute(questionText);
    const selectedRoute = routeOverride || decision.route;

    if (documentText && !documentConsent) {
      setError(
        "Please confirm that you want LearnLite AI to use the extracted text from your uploaded document."
      );
      return;
    }

    // Do not queue a new cloud request when the device is offline.
    // Keep the question in the text box so the student can retry or use local AI.
    if (selectedRoute === "CLOUD" && !navigator.onLine) {
      setRoute("CLOUD");
      setError(
        "This question requires Cloud AI, but an internet connection is unavailable. Connect to the internet and try again, or choose 'Try with on-device AI' for a simpler explanation."
      );
      setStatus("Cloud AI unavailable while offline");
      return;
    }

    const documentContext =
      documentText && documentConsent
        ? `\n\nStudent-provided document: ${documentName}\nUse the following extracted document text as context. Base the answer on it where relevant, and say when the document does not contain the requested information.\n\n${documentText}`
        : "";

    setLoading(true);
    setError("");
    setAnswer("");
    setRoute(selectedRoute);

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    let generatedAnswer = "";
    let localTime = 0;
    let cloudTime: number | null = null;

    let cloudStatus:
      LearningRecord["cloudStatus"] =
        "not_required";

    try {
      if (selectedRoute === "LOCAL") {
        setStatus(
          "Preparing on-device inference..."
        );

        const start = performance.now();

        const result =
          await runInferenceSequentially(() =>
            localModel.generateContent(
            `You are LearnLite AI, a student learning assistant.

Explain the question accurately in beginner-friendly language.
Use clear headings and a logical step-by-step structure.
Explain difficult ideas fully and include relevant examples.
Use equations or code when they help understanding.
Provide enough detail for the student to understand the topic; do not artificially shorten the explanation.

Student question:
${questionText}${documentContext}`
            )
          );

        generatedAnswer =
          result.response.text();

        localTime = Math.round(
          performance.now() - start
        );

        setStatus(
          "Answered using on-device AI"
        );
      } else {
        // Connectivity was checked immediately before entering this branch.
        setStatus(
          "Escalating to cloud intelligence..."
        );

        const start = performance.now();

        const result =
          await runInferenceSequentially(() =>
            cloudModel.generateContent(
            `You are LearnLite AI, an advanced educational assistant.

Answer accurately and explain complex concepts in a clear, logical sequence.
Show the important reasoning steps. Include relevant examples, equations, or code where appropriate.
State uncertainty when information is insufficient; do not invent facts.
Provide a sufficiently detailed explanation rather than artificially shortening it.

Student question:
${questionText}${documentContext}`
            )
          );

        generatedAnswer =
          result.response.text();

        cloudTime = Math.round(
          performance.now() - start
        );

        cloudStatus = "completed";

        setStatus(
          "Answered using cloud AI"
        );
      }

      const record: LearningRecord = {
        id,
        userId: user.uid,
        question: questionText,
        answer: generatedAnswer,
        topic: decision.topic,
        taskType: decision.taskType,
        route: selectedRoute,
        routingReason:
          selectedRoute === decision.route
            ? decision.reason
            : "The student chose on-device AI because cloud processing was unavailable.",
        localInferenceTimeMs: localTime,
        cloudInferenceTimeMs: cloudTime,
        cloudStatus,
        createdAt,
        syncStatus: "pending",
      };

      // Show the completed answer immediately. Local persistence and cloud
      // synchronization should not delay the student's ability to read it.
      setAnswer(generatedAnswer);
      setQuestion("");
      setStatus(
        selectedRoute === "LOCAL"
          ? "Answered using on-device AI · Saving learning history..."
          : "Answered using cloud AI · Saving learning history..."
      );

      // Save and synchronize independently so a history/network issue does
      // not hide an answer that the model has already generated.
      void (async () => {
        try {
          await saveLearningRecord(record);
          await refreshData();

          if (navigator.onLine) {
            await syncLearningRecord(record);
            await refreshData();
          }

          setStatus(
            navigator.onLine
              ? "Answer saved and learning data synchronized"
              : "Answer saved on this device; sync will resume when online"
          );
        } catch (saveError) {
          console.error(
            "Learning history save/sync failed:",
            saveError
          );
          setStatus(
            "Answer generated, but saving history failed. Please try synchronizing again."
          );
        }
      })();
    } catch (err) {
      const message = getErrorMessage(err);

      if (selectedRoute === "CLOUD") {
        setError(
          !navigator.onLine
            ? "Your internet connection was lost while contacting Cloud AI. Reconnect and try again, or choose 'Try with on-device AI' for a simpler explanation."
            : `Cloud AI could not complete the request: ${message}. Please try again or use on-device AI.`
        );
        setStatus("Cloud AI request unsuccessful");
      } else {
        setError(message);
        setStatus("Unable to complete request");
      }
    } finally {
      setLoading(false);
    }
  }

  // ===================================================
  // QUIZ STACK + GENERATION
  // ===================================================

  async function generateQuizQuestions(topic: string): Promise<QuizQuestion[]> {
    const result = await runInferenceSequentially(() =>
      localModel.generateContent(
        `Create a clear, accurate educational multiple-choice quiz at beginner-to-intermediate level.
Write unambiguous questions, plausible options, and useful explanations.

Topic: ${topic}

Return ONLY valid JSON with no Markdown code fences or extra text.

Required JSON structure:
{
  "questions": [
    {
      "id": "q1",
      "question": "Question text",
      "options": [
        {"id": "A", "text": "Option A"},
        {"id": "B", "text": "Option B"},
        {"id": "C", "text": "Option C"},
        {"id": "D", "text": "Option D"}
      ],
      "correctAnswer": "A",
      "explanation": "Short explanation"
    }
  ]
}

Rules:
- Generate exactly five questions.
- Every question must have exactly four options.
- correctAnswer must be one of A, B, C, or D.
- Only one option must be correct.
- Questions must be beginner-to-intermediate level.
- Do not include the answer in the question or option text.
- Explanations must be clear and educational.`
      )
    );

    return parseQuizResponse(result.response.text());
  }

  function addQuizTopicToStack() {
    const topic = quizStackDraft.trim();
    if (!topic || quizQueueBusy) return;

    setQuizStackStagedTopics((previous) => [...previous, topic]);
    setQuizStackDraft("");
    setStatus(`Quiz topic ${quizStackStagedTopics.length + 1} added to the Quiz Stack.`);
  }

  async function submitQuizStack() {
    if (quizQueueWorkerRef.current || quizQueueBusy) return;

    const topics = [
      ...quizStackStagedTopics,
      ...(quizStackDraft.trim() ? [quizStackDraft.trim()] : []),
    ];
    if (topics.length === 0) return;

    quizQueueWorkerRef.current = true;
    setQuizQueueBusy(true);
    setQuizStackDraft("");
    setQuizStackStagedTopics([]);

    const newItems: GeneratedQuiz[] = topics.map((topic, index) => ({
      id: crypto.randomUUID(),
      topic,
      status: "waiting",
      questions: [],
      error: "",
      createdAt: new Date(Date.now() + index).toISOString(),
    }));

    setGeneratedQuizzes((previous) => [...previous, ...newItems]);
    setError("");

    try {
      for (const item of newItems) {
        setGeneratedQuizzes((previous) => previous.map((quiz) =>
          quiz.id === item.id ? { ...quiz, status: "generating", error: "" } : quiz
        ));
        setStatus(`Generating quiz ${newItems.indexOf(item) + 1} of ${newItems.length}: ${item.topic}`);

        try {
          const questions = await generateQuizQuestions(item.topic);
          setGeneratedQuizzes((previous) => previous.map((quiz) =>
            quiz.id === item.id ? { ...quiz, status: "ready", questions } : quiz
          ));
        } catch (generationError) {
          const message = getErrorMessage(generationError);
          setGeneratedQuizzes((previous) => previous.map((quiz) =>
            quiz.id === item.id ? { ...quiz, status: "failed", error: message } : quiz
          ));
        }
      }

      setStatus("Quiz Stack processing finished. Ready quizzes are available on the Quick Quiz page.");
    } finally {
      quizQueueWorkerRef.current = false;
      setQuizQueueBusy(false);
    }
  }

  function startGeneratedQuiz(item: GeneratedQuiz) {
    if (item.status !== "ready" || item.questions.length !== 5) return;

    setQuizTopic(item.topic);
    setQuizQuestions(item.questions);
    setQuizAnswers([]);
    setQuizIndex(0);
    setSelectedOption(null);
    setAnswerRevealed(false);
    setQuizFinished(false);
    setLastQuizScore(null);
    setQuizHistory(null);
    setQuizStartedAt(new Date().toISOString());
    setError("");
    setPage("quiz");
    setStatus(`Started quiz: ${item.topic}`);
  }

  // ===================================================
  // QUIZ ANSWER SUBMISSION
  // ===================================================

  function submitQuizAnswer() {
    if (
      !selectedOption ||
      answerRevealed ||
      !quizQuestions[quizIndex]
    ) {
      return;
    }

    const current = quizQuestions[quizIndex];

    const correct =
      selectedOption === current.correctAnswer;

    const answerItem: QuizAnswer = {
      questionId: current.id,
      selectedAnswer: selectedOption,
      isCorrect: correct,
    };

    setQuizAnswers((previous) => [
      ...previous.filter(
        (item) => item.questionId !== current.id
      ),
      answerItem,
    ]);

    setAnswerRevealed(true);
  }

  async function finishQuiz(
    finalAnswers: QuizAnswer[]
  ) {
    if (
      !user ||
      quizQuestions.length !== 5
    ) {
      return;
    }

    const score = finalAnswers.filter(
      (item) => item.isCorrect
    ).length;

    const started =
      quizStartedAt || new Date().toISOString();

    const completed =
      new Date().toISOString();

    const duration = Math.max(
      0,
      Math.round(
        (new Date(completed).getTime() -
          new Date(started).getTime()) /
          1000
      )
    );

    const attempt: QuizAttempt = {
      id: crypto.randomUUID(),
      userId: user.uid,
      topic: quizTopic,
      questions: quizQuestions,
      answers: finalAnswers,
      score,
      totalQuestions: quizQuestions.length,
      startedAt: started,
      completedAt: completed,
      durationSeconds: duration,
      syncStatus: "pending",
    };

    try {
      await saveQuizAttempt(attempt);

      setLastQuizScore(score);
      setQuizFinished(true);
      setQuizHistory(attempt);

      await refreshData();

      if (navigator.onLine) {
        await syncQuizAttempt(attempt);
        await refreshData();
      }

      setStatus(
        navigator.onLine
          ? "Quiz completed and synchronized"
          : "Quiz completed and saved offline"
      );
    } catch (err) {
      setError(
        `Unable to save quiz attempt: ${getErrorMessage(err)}`
      );
    }
  }

  function nextQuizQuestion() {
    if (!answerRevealed) return;

    if (
      quizIndex === quizQuestions.length - 1
    ) {
      const finalAnswers = quizQuestions.map(
        (question) => {
          const existing = quizAnswers.find(
            (answerItem) =>
              answerItem.questionId === question.id
          );

          return (
            existing || {
              questionId: question.id,
              selectedAnswer: null,
              isCorrect: false,
            }
          );
        }
      );

      void finishQuiz(finalAnswers);
      return;
    }

    setQuizIndex((previous) => previous + 1);
    setSelectedOption(null);
    setAnswerRevealed(false);
  }

  // ===================================================
  // STUDY ANALYTICS
  // ===================================================

  const studyStats = useMemo(() => {
    const validSessions = sessions.filter(
      (session) => session.durationSeconds > 0
    );

    const today = localDateKey(new Date());

    const totalSeconds = validSessions.reduce(
      (sum, session) =>
        sum + Math.max(0, session.durationSeconds),
      0
    );

    const todaySeconds = validSessions
      .filter(
        (session) =>
          session.activityDate === today
      )
      .reduce(
        (sum, session) =>
          sum + Math.max(0, session.durationSeconds),
        0
      );

    const activeDays = new Set(
      validSessions.map(
        (session) => session.activityDate
      )
    ).size;

    return {
      totalSeconds,
      todaySeconds,
      activeDays,
      sessionCount: validSessions.length,
    };
  }, [sessions]);

  // ===================================================
  // QUIZ ANALYTICS
  // ===================================================

  const quizStats = useMemo(() => {
    const totalAttempts = quizzes.length;

    const totalQuestions = quizzes.reduce(
      (sum, quiz) =>
        sum + quiz.totalQuestions,
      0
    );

    const totalCorrect = quizzes.reduce(
      (sum, quiz) => sum + quiz.score,
      0
    );

    const averageScore = totalQuestions
      ? Math.round(
          (totalCorrect / totalQuestions) * 100
        )
      : 0;

    const bestScore = quizzes.length
      ? Math.max(
          ...quizzes.map((quiz) =>
            quiz.totalQuestions > 0
              ? Math.round(
                  (quiz.score / quiz.totalQuestions) *
                    100
                )
              : 0
          )
        )
      : 0;

    return {
      totalAttempts,
      totalQuestions,
      averageScore,
      bestScore,
    };
  }, [quizzes]);

  // ===================================================
  // HISTORY FILTERING
  // ===================================================

  const filteredRecords = useMemo(() => {
    const search =
      historySearch.toLowerCase().trim();

    return records.filter((record) => {
      const matchesSearch =
        !search ||
        record.question
          .toLowerCase()
          .includes(search) ||
        record.topic
          .toLowerCase()
          .includes(search) ||
        record.answer
          .toLowerCase()
          .includes(search);

      const matchesFilter =
        historyFilter === "ALL" ||
        record.route === historyFilter;

      return (
        matchesSearch && matchesFilter
      );
    });
  }, [
    records,
    historySearch,
    historyFilter,
  ]);

  const sortedQuizzes = useMemo(
    () =>
      [...quizzes].sort(
        (a, b) =>
          new Date(b.completedAt).getTime() -
          new Date(a.completedAt).getTime()
      ),
    [quizzes]
  );

  // ===================================================
  // STUDENT NAVIGATION
  // ===================================================

  const navItems: {
    id: Page;
    icon: string;
    label: string;
  }[] = [
    {
      id: "dashboard",
      icon: "▦",
      label: "Dashboard",
    },
    {
      id: "learn",
      icon: "✦",
      label: "Ask AI",
    },
    {
      id: "quiz",
      icon: "◈",
      label: "Quick Quiz",
    },
    {
      id: "history",
      icon: "◷",
      label: "Learning History",
    },
  ];

  // ===================================================
  // STUDENT DASHBOARD PAGE
  // ===================================================

  function Dashboard() {
    return (
      <>
        <div className="ll-page-title-row">
          <SectionHeading
            title="Dashboard"
            subtitle="Manage your learning, queued questions, and quiz performance."
          />

          <span
            className={`ll-network ${
              isOnline ? "online" : "offline"
            }`}
          >
            {isOnline ? "● Online" : "● Offline"}
          </span>
        </div>

        {/* PERSONAL LEARNING OVERVIEW */}

        <div
          className="ll-card"
          style={{ marginBottom: 20 }}
        >
          <div className="ll-card-heading">
            <div>
              <h3>Personal Learning Overview</h3>
              <p>
                Your study activity and learning
                consistency
              </p>
            </div>
            <button
              className="ll-text-button"
              onClick={() => setPage("history")}
            >
              View learning history →
            </button>
          </div>

          <div className="ll-stat-grid">
            <StatCard
              title="Total Study Time"
              value={formatStudyDuration(
                studyStats.totalSeconds
              )}
              description="Total recorded active learning time"
            />

            <StatCard
              title="Today's Study Time"
              value={formatStudyDuration(
                studyStats.todaySeconds
              )}
              description="Active learning recorded today"
            />

            <StatCard
              title="Active Days"
              value={studyStats.activeDays}
              description="Days with recorded study activity"
            />

            <StatCard
              title="Learning Sessions"
              value={studyStats.sessionCount}
              description="Recorded study sessions"
            />
          </div>
        </div>

        {/* QUIZ PERFORMANCE */}

        <div
          className="ll-card"
          style={{ marginBottom: 20 }}
        >
          <div className="ll-card-heading">
            <div>
              <h3>Quiz Performance</h3>
              <p>
                Track your assessment results and
                progress
              </p>
            </div>

            <button
              className="ll-text-button"
              onClick={() => setPage("history")}
            >
              View quiz history →
            </button>
          </div>

          <div className="ll-stat-grid">
            <StatCard
              title="Quizzes Attempted"
              value={quizStats.totalAttempts}
              description="Completed quizzes"
            />

            <StatCard
              title="Average Accuracy"
              value={`${quizStats.averageScore}%`}
              description="Overall correct-answer percentage"
            />

            <StatCard
              title="Best Accuracy"
              value={`${quizStats.bestScore}%`}
              description="Your highest quiz score"
            />

            <StatCard
              title="Questions Answered"
              value={quizStats.totalQuestions}
              description="Questions across completed quizzes"
            />
          </div>


        </div>

        {/* MULTI-QUESTION BACKGROUND QUEUE */}

        <div className="ll-card" style={{ marginBottom: 20 }}>
          <div className="ll-card-heading">
            <div>
              <h3>Question Processing Queue</h3>
              <p>Submit multiple questions. LearnLite processes them one at a time and saves each answer.</p>
            </div>
            <span className={`ll-route-tag ${queueBusy ? "cloud" : "local"}`}>
              {queueBusy ? "Processing" : "Ready"}
            </span>
          </div>

          <label htmlFor="learnlite-queue-input" style={{ display: "block", fontWeight: 600, marginBottom: 8 }}>
            Enter your question
          </label>
          <input
            id="learnlite-queue-input"
            type="text"
            value={queueDraft}
            onChange={(event) => setQueueDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addQuestionToStack();
              }
            }}
            placeholder="Type your first question here..."
            style={{ width: "100%", boxSizing: "border-box", padding: 12, borderRadius: 10, border: "1px solid var(--ll-border, #d8deea)", font: "inherit", marginBottom: 10 }}
            disabled={queueBusy}
          />

          {queueStagedQuestions.length > 0 && (
            <div style={{ border: "1px solid var(--ll-border, #e1e6ef)", borderRadius: 10, padding: 12, marginBottom: 12 }}>
              <strong>{queueStagedQuestions.length} question{queueStagedQuestions.length === 1 ? "" : "s"} added to this stack</strong>
              <ol style={{ margin: "8px 0 0", paddingLeft: 22 }}>
                {queueStagedQuestions.map((question, index) => (
                  <li key={`${index}-${question}`} style={{ marginBottom: 4 }}>{question}</li>
                ))}
              </ol>
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 16 }}>
            <PrimaryButton
              onClick={addQuestionToStack}
              disabled={!queueDraft.trim() || queueBusy}
            >
              Next question →
            </PrimaryButton>
            <PrimaryButton
              onClick={() => void submitQuestionStack()}
              disabled={(!queueDraft.trim() && queueStagedQuestions.length === 0) || queueBusy}
            >
              Submit {queueStagedQuestions.length + (queueDraft.trim() ? 1 : 0)} question{queueStagedQuestions.length + (queueDraft.trim() ? 1 : 0) === 1 ? "" : "s"}
            </PrimaryButton>
            <button
              type="button"
              className="ll-text-button"
              onClick={() => {
                if ("Notification" in window && Notification.permission === "default") {
                  void Notification.requestPermission().then((permission) => {
                    setStatus(permission === "granted" ? "Completion notifications enabled" : "Notifications were not enabled");
                  });
                } else if ("Notification" in window && Notification.permission === "granted") {
                  setStatus("Completion notifications are already enabled");
                } else {
                  setStatus("Browser notifications are unavailable or blocked");
                }
              }}
            >
              Enable completion notification
            </button>
            {queuedQuestions.some((item) => item.status === "failed") && (
              <button type="button" className="ll-text-button" onClick={() => void retryFailedQueueItems()}>
                Retry failed questions
              </button>
            )}
            <span className="ll-small-muted">{queuedQuestions.length} total queued</span>
          </div>

          {queuedQuestions.length === 0 ? (
            <div className="ll-empty-state">
              <strong>No questions in the queue</strong>
              <p>Type a question, select Next question to add another, then Submit when your list is complete.</p>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              <div className="ll-stat-grid">
                <StatCard title="Waiting" value={queuedQuestions.filter((item) => item.status === "waiting").length} description="Waiting to be processed" />
                <StatCard title="Processing" value={queuedQuestions.filter((item) => item.status === "processing").length} description="Currently being answered" />
                <StatCard title="Completed" value={queuedQuestions.filter((item) => item.status === "completed").length} description="Answers saved" />
                <StatCard title="Failed" value={queuedQuestions.filter((item) => item.status === "failed").length} description="Can be reviewed and retried" />
              </div>
              {queuedQuestions.slice().sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()).map((item, index) => (
                <div key={item.id} style={{ border: "1px solid var(--ll-border, #e1e6ef)", borderRadius: 10, padding: 12, display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <strong>#{index + 1} · {item.question}</strong>
                    <p className="ll-small-muted" style={{ margin: "6px 0 0" }}>
                      {item.status === "completed" ? `Completed · ${item.route ?? "Route not recorded"}` : item.status === "processing" ? `Processing · ${item.route ?? "Choosing route"}` : item.status === "failed" ? `Failed · ${item.error || "Unknown error"}` : "Waiting"}
                    </p>
                    {item.status === "completed" && item.answer && (
                      <details style={{ marginTop: 8 }}>
                        <summary style={{ cursor: "pointer" }}>View answer</summary>
                        <div style={{ marginTop: 8 }}><MarkdownContent content={item.answer} /></div>
                      </details>
                    )}
                  </div>
                  <span className={`ll-route-tag ${item.status === "completed" ? "local" : item.status === "failed" ? "cloud" : ""}`}>{item.status}</span>
                </div>
              ))}
            </div>
          )}
          <p className="ll-small-muted" style={{ marginTop: 12 }}>
            Processing continues while this app remains open in the browser, including when you switch tabs or minimize the window where the browser allows it. If the browser suspends the page or the computer sleeps, processing resumes when the app becomes active again.
          </p>
        </div>

        {/* SEPARATE QUIZ TOPIC STACK */}
        <div className="ll-card" style={{ marginBottom: 20 }}>
          <div className="ll-card-heading">
            <div>
              <h3>Quiz Stack</h3>
              <p>Add topics in order. LearnLite generates one five-question quiz at a time.</p>
            </div>
            <span className={`ll-route-tag ${quizQueueBusy ? "cloud" : "local"}`}>
              {quizQueueBusy ? "Generating" : "Ready"}
            </span>
          </div>

          <label htmlFor="learnlite-quiz-stack-input" style={{ display: "block", fontWeight: 600, marginBottom: 8 }}>
            Enter a quiz topic
          </label>
          <input
            id="learnlite-quiz-stack-input"
            type="text"
            value={quizStackDraft}
            onChange={(event) => setQuizStackDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addQuizTopicToStack();
              }
            }}
            placeholder="Example: Python loops, Machine Learning, CNN"
            disabled={quizQueueBusy}
            style={{ width: "100%", boxSizing: "border-box", padding: 12, borderRadius: 10, border: "1px solid var(--ll-border, #d8deea)", font: "inherit", marginBottom: 10 }}
          />

          {quizStackStagedTopics.length > 0 && (
            <div style={{ border: "1px solid var(--ll-border, #e1e6ef)", borderRadius: 10, padding: 12, marginBottom: 12 }}>
              <strong>{quizStackStagedTopics.length} topic{quizStackStagedTopics.length === 1 ? "" : "s"} in this Quiz Stack</strong>
              <ol style={{ margin: "8px 0 0", paddingLeft: 22 }}>
                {quizStackStagedTopics.map((topic, index) => (
                  <li key={`${index}-${topic}`} style={{ marginBottom: 4 }}>{topic}</li>
                ))}
              </ol>
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <PrimaryButton onClick={addQuizTopicToStack} disabled={!quizStackDraft.trim() || quizQueueBusy}>
              Next topic →
            </PrimaryButton>
            <PrimaryButton onClick={() => void submitQuizStack()} disabled={(!quizStackDraft.trim() && quizStackStagedTopics.length === 0) || quizQueueBusy}>
              {quizQueueBusy ? "Generating quizzes..." : `Submit ${quizStackStagedTopics.length + (quizStackDraft.trim() ? 1 : 0)} topic${quizStackStagedTopics.length + (quizStackDraft.trim() ? 1 : 0) === 1 ? "" : "s"}`}
            </PrimaryButton>
          </div>
          <p className="ll-small-muted" style={{ marginTop: 10 }}>
            Quiz topics are processed in the order you add them. Generated quizzes appear in Quick Quiz with a Start Quiz button.
          </p>
        </div>

      </>
    );
  }

  // ===================================================
  // ASK AI PAGE
  // ===================================================

  function LearnPage() {
    return (
      <>
        <SectionHeading
          title="Ask LearnLite AI"
          subtitle="Get learning support with hybrid on-device and cloud intelligence."
        />

        <div className="ll-card ll-learn-card">
          <div className="ll-document-upload">
            <label className="ll-field">
              Upload learning material (optional)
              <input
                type="file"
                accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                onChange={(event) => void handleDocumentUpload(event)}
                disabled={loading || documentLoading}
              />
            </label>

            <p className="ll-small-muted">
              Supported formats: PDF, DOCX, and TXT. Files are read in your browser; scanned PDFs may require OCR.
            </p>

            {documentLoading && (
              <p className="ll-muted">Reading document...</p>
            )}

            {documentName && (
              <div className="ll-document-selected">
                <strong>{documentName}</strong>
                <button
                  type="button"
                  className="ll-text-button"
                  onClick={removeDocument}
                  disabled={loading}
                >
                  Remove
                </button>
              </div>
            )}

            {documentName && (
              <label className="ll-document-consent">
                <input
                  type="checkbox"
                  checked={documentConsent}
                  onChange={(event) => setDocumentConsent(event.target.checked)}
                  disabled={loading}
                />
                <span>
                  I agree to let LearnLite AI use the extracted text from this document to answer my question. If Cloud AI is selected, this text may be sent to the cloud AI service.
                </span>
              </label>
            )}
          </div>

          <label className="ll-field">
            Your question

            <textarea
              value={question}
              onChange={(e) =>
                setQuestion(e.target.value)
              }
              placeholder="Ask anything about your studies..."
              disabled={loading}
            />
          </label>

          <div className="ll-learn-footer">
            <div>
              <span className="ll-muted">
                {status}
              </span>

              <p className="ll-small-muted">
                {isOnline
                  ? "Internet connection available"
                  : "Offline mode: simple questions can use on-device AI; cloud questions need internet"}
              </p>
            </div>

            <PrimaryButton
              onClick={() =>
                void askLearnLite()
              }
              disabled={
                loading ||
                documentLoading ||
                !question.trim() ||
                Boolean(documentName && !documentConsent)
              }
            >
              {loading
                ? "Processing..."
                : "Ask LearnLite →"}
            </PrimaryButton>
          </div>
        </div>

        {route && (
          <div className="ll-card ll-route-card">
            <strong>
              Selected route:{" "}
              {route === "LOCAL"
                ? "On-device AI"
                : "Cloud AI"}
            </strong>

            <p>
              {route === "LOCAL"
                ? "The request was selected for on-device inference."
                : "The request was selected for advanced cloud reasoning."}
            </p>
          </div>
        )}

        {error && (
          <div className="ll-error">
            {error}
          </div>
        )}

        {route === "CLOUD" && error && question.trim() && (
          <div className="ll-card">
            <p>
              Cloud AI is unavailable. You can retry after checking your connection, or ask a simpler question using the on-device model. Your question will remain in the text box.
            </p>
            <PrimaryButton
              onClick={() => void askLearnLite("LOCAL")}
              disabled={loading || documentLoading || Boolean(documentName && !documentConsent)}
            >
              Try with on-device AI
            </PrimaryButton>
          </div>
        )}

        {answer && (
          <div className="ll-card ll-answer-card">
            <div className="ll-card-heading">
              <h3>AI Explanation</h3>

              <span
                className={`ll-route-tag ${
                  route === "LOCAL"
                    ? "local"
                    : "cloud"
                }`}
              >
                {route || "AI"}
              </span>
            </div>

            <MarkdownContent content={answer} />
          </div>
        )}
      </>
    );
  }

  // ===================================================
  // QUICK QUIZ PAGE
  // ===================================================

  function QuizPage() {
    const currentQuestion =
      quizQuestions[quizIndex];

    return (
      <>
        <SectionHeading
          title="Quick Quiz"
          subtitle="Create quiz topics, track generation, and attempt your generated quizzes."
        />

        {/* The same Quiz Stack is available from Dashboard and Quick Quiz. */}
        <div className="ll-card" style={{ marginBottom: 20 }}>
          <div className="ll-card-heading">
            <div>
              <h3>Quiz Stack</h3>
              <p>Add topics one by one. LearnLite generates one five-question quiz at a time.</p>
            </div>
            <span className={`ll-route-tag ${quizQueueBusy ? "cloud" : "local"}`}>
              {quizQueueBusy ? "Generating" : "Ready"}
            </span>
          </div>

          <label htmlFor="learnlite-quick-quiz-stack-input" style={{ display: "block", fontWeight: 600, marginBottom: 8 }}>
            Enter a quiz topic
          </label>
          <input
            id="learnlite-quick-quiz-stack-input"
            type="text"
            value={quizStackDraft}
            onChange={(event) => setQuizStackDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addQuizTopicToStack();
              }
            }}
            placeholder="Example: Python loops, Machine Learning, CNN"
            disabled={quizQueueBusy}
            style={{ width: "100%", boxSizing: "border-box", padding: 12, borderRadius: 10, border: "1px solid var(--ll-border, #d8deea)", font: "inherit", marginBottom: 10 }}
          />

          {quizStackStagedTopics.length > 0 && (
            <div style={{ border: "1px solid var(--ll-border, #e1e6ef)", borderRadius: 10, padding: 12, marginBottom: 12 }}>
              <strong>{quizStackStagedTopics.length} topic{quizStackStagedTopics.length === 1 ? "" : "s"} in this Quiz Stack</strong>
              <ol style={{ margin: "8px 0 0", paddingLeft: 22 }}>
                {quizStackStagedTopics.map((topic, index) => (
                  <li key={`${index}-${topic}`} style={{ marginBottom: 4 }}>{topic}</li>
                ))}
              </ol>
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <PrimaryButton onClick={addQuizTopicToStack} disabled={!quizStackDraft.trim() || quizQueueBusy}>
              Next topic →
            </PrimaryButton>
            <PrimaryButton onClick={() => void submitQuizStack()} disabled={(!quizStackDraft.trim() && quizStackStagedTopics.length === 0) || quizQueueBusy}>
              {quizQueueBusy ? "Generating quizzes..." : `Submit ${quizStackStagedTopics.length + (quizStackDraft.trim() ? 1 : 0)} topic${quizStackStagedTopics.length + (quizStackDraft.trim() ? 1 : 0) === 1 ? "" : "s"}`}
            </PrimaryButton>
          </div>
          <p className="ll-small-muted" style={{ marginTop: 10 }}>
            Topics added here are shared with the Dashboard Quiz Stack and are processed in the order submitted.
          </p>
        </div>

        <div className="ll-card">
          <div className="ll-card-heading">
            <div>
              <h3>Generated Quizzes</h3>
              <p>Completed quizzes appear here with a button to start attempting them.</p>
            </div>
          </div>

          {generatedQuizzes.length === 0 ? (
            <div className="ll-empty-state">
              <strong>No generated quizzes yet</strong>
              <p>Add a topic to the Quiz Stack above and submit it. Once generation finishes, the quiz will appear here with a Start Quiz button.</p>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              {generatedQuizzes.map((item, index) => (
                <div key={item.id} style={{ border: "1px solid var(--ll-border, #e1e6ef)", borderRadius: 10, padding: 14, display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <strong>#{index + 1} · {item.topic}</strong>
                    <p className="ll-small-muted" style={{ margin: "6px 0 0" }}>
                      {item.status === "ready" ? "Ready · 5 questions generated" : item.status === "generating" ? "Generating five questions..." : item.status === "failed" ? `Generation failed · ${item.error}` : "Waiting in quiz queue"}
                    </p>
                  </div>
                  {item.status === "ready" ? (
                    <PrimaryButton onClick={() => startGeneratedQuiz(item)}>Start Quiz</PrimaryButton>
                  ) : (
                    <span className={`ll-route-tag ${item.status === "failed" ? "cloud" : "local"}`}>{item.status}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div className="ll-error">
            {error}
          </div>
        )}

        {quizQuestions.length > 0 &&
          !quizFinished &&
          currentQuestion && (
            <div className="ll-card ll-question-card">
              <div className="ll-quiz-topline">
                <span>
                  Question {quizIndex + 1} of 5
                </span>

                <span>{quizTopic}</span>
              </div>

              <div className="ll-quiz-progress">
                <div
                  style={{
                    width: `${
                      ((quizIndex + 1) / 5) * 100
                    }%`,
                  }}
                />
              </div>

              <h2>
                {currentQuestion.question}
              </h2>

              <div className="ll-quiz-options">
                {currentQuestion.options.map(
                  (option) => {
                    const isSelected =
                      selectedOption === option.id;

                    const isCorrect =
                      answerRevealed &&
                      option.id ===
                        currentQuestion.correctAnswer;

                    const isWrong =
                      answerRevealed &&
                      isSelected &&
                      option.id !==
                        currentQuestion.correctAnswer;

                    return (
                      <button
                        key={option.id}
                        className={[
                          "ll-quiz-option",
                          isSelected ? "selected" : "",
                          isCorrect ? "correct" : "",
                          isWrong ? "incorrect" : "",
                        ].join(" ")}
                        onClick={() => {
                          if (!answerRevealed) {
                            setSelectedOption(
                              option.id
                            );
                          }
                        }}
                        disabled={answerRevealed}
                      >
                        <span className="ll-option-letter">
                          {option.id}
                        </span>

                        <span>{option.text}</span>

                        {isCorrect && (
                          <span className="ll-option-result">
                            ✓
                          </span>
                        )}

                        {isWrong && (
                          <span className="ll-option-result">
                            ✕
                          </span>
                        )}
                      </button>
                    );
                  }
                )}
              </div>

              {answerRevealed && (
                <div className="ll-explanation">
                  <strong>
                    {selectedOption ===
                    currentQuestion.correctAnswer
                      ? "Correct answer!"
                      : "Not quite. Here's the correct answer."}
                  </strong>

                  <p>
                    {currentQuestion.explanation}
                  </p>
                </div>
              )}

              <div className="ll-quiz-actions">
                <span className="ll-muted">
                  {answerRevealed
                    ? `${
                        quizAnswers.filter(
                          (item) => item.isCorrect
                        ).length
                      } correct so far`
                    : "Select one answer"}
                </span>

                {!answerRevealed ? (
                  <PrimaryButton
                    onClick={submitQuizAnswer}
                    disabled={!selectedOption}
                  >
                    Submit answer
                  </PrimaryButton>
                ) : (
                  <PrimaryButton
                    onClick={nextQuizQuestion}
                  >
                    {quizIndex === 4
                      ? "Finish quiz"
                      : "Next question →"}
                  </PrimaryButton>
                )}
              </div>
            </div>
          )}

        {quizFinished &&
          lastQuizScore !== null && (
            <div className="ll-card ll-quiz-result">
              <div className="ll-result-icon">
                {lastQuizScore >= 4
                  ? "★"
                  : lastQuizScore >= 3
                    ? "✓"
                    : "✦"}
              </div>

              <h2>Quiz completed!</h2>

              <div className="ll-result-score">
                {lastQuizScore}/5
              </div>

              <p>
                {lastQuizScore === 5
                  ? "Excellent work! You answered every question correctly."
                  : lastQuizScore >= 3
                    ? "Good effort! Review the explanations to improve further."
                    : "Keep practicing. Revisiting the topic will help strengthen your understanding."}
              </p>

              <div className="ll-result-details">
                <span>
                  Accuracy: {lastQuizScore * 20}%
                </span>

                <span>
                  Topic: {quizTopic}
                </span>

                <span>
                  Duration:{" "}
                  {quizHistory?.durationSeconds ?? 0}{" "}
                  seconds
                </span>
              </div>

              <PrimaryButton
                onClick={() => {
                  setQuizQuestions([]);
                  setQuizAnswers([]);
                  setQuizFinished(false);
                  setLastQuizScore(null);
                  setSelectedOption(null);
                  setAnswerRevealed(false);
                  setQuizTopic("");
                  setQuizStartedAt("");
                }}
              >
                Back to generated quizzes
              </PrimaryButton>
            </div>
          )}
      </>
    );
  }

  // ===================================================
  // QUIZ REVIEW
  // ===================================================

  function QuizReviewPage({
    quiz,
  }: {
    quiz: QuizAttempt;
  }) {
    const accuracy = quiz.totalQuestions
      ? Math.round(
          (quiz.score / quiz.totalQuestions) * 100
        )
      : 0;

    return (
      <>
        <button
          className="ll-text-button ll-back-button"
          onClick={() => setSelectedQuiz(null)}
        >
          ← Back to learning history
        </button>

        <div className="ll-card">
          <div className="ll-card-heading">
            <div>
              <span className="ll-muted">
                Quiz review
              </span>

              <h2>{quiz.topic}</h2>

              <p>
                {formatDate(quiz.completedAt)}
              </p>
            </div>

            <span className="ll-route-tag local">
              {accuracy}% accuracy
            </span>
          </div>

          <div
            className="ll-stat-grid"
            style={{ marginTop: 20 }}
          >
            <StatCard
              title="Your score"
              value={`${quiz.score}/${quiz.totalQuestions}`}
              description="Correct answers"
            />

            <StatCard
              title="Accuracy"
              value={`${accuracy}%`}
              description="Quiz performance"
            />

            <StatCard
              title="Duration"
              value={formatStudyDuration(
                quiz.durationSeconds
              )}
              description="Time taken"
            />
          </div>
        </div>

        {quiz.questions.map(
          (question, index) => {
            const submittedAnswer =
              quiz.answers.find(
                (item) =>
                  item.questionId === question.id
              );

            const selectedAnswer =
              submittedAnswer?.selectedAnswer ??
              null;

            const isCorrect =
              submittedAnswer?.isCorrect ?? false;

            const selectedOptionText =
              question.options.find(
                (option) =>
                  option.id === selectedAnswer
              )?.text ?? "Not answered";

            const correctOptionText =
              question.options.find(
                (option) =>
                  option.id === question.correctAnswer
              )?.text ?? question.correctAnswer;

            return (
              <div
                className="ll-card"
                key={question.id}
                style={{ marginTop: 16 }}
              >
                <div className="ll-card-heading">
                  <h3>
                    Question {index + 1}
                  </h3>

                  <span
                    className={`ll-route-tag ${
                      isCorrect ? "local" : "cloud"
                    }`}
                  >
                    {isCorrect
                      ? "Correct"
                      : "Incorrect"}
                  </span>
                </div>

                <h3
                  style={{
                    margin: "14px 0",
                  }}
                >
                  {question.question}
                </h3>

                <div
                  style={{
                    display: "grid",
                    gap: 10,
                  }}
                >
                  {question.options.map(
                    (option) => {
                      const correct =
                        option.id ===
                        question.correctAnswer;

                      const chosen =
                        option.id === selectedAnswer;

                      return (
                        <div
                          key={option.id}
                          style={{
                            padding: 12,
                            borderRadius: 9,
                            border: correct
                              ? "1px solid #86c99b"
                              : chosen
                                ? "1px solid #e6a2a2"
                                : "1px solid #e7ecf3",
                            background: correct
                              ? "#effaf2"
                              : chosen
                                ? "#fff4f4"
                                : "#fff",
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 12,
                          }}
                        >
                          <span>
                            <strong
                              style={{
                                marginRight: 8,
                              }}
                            >
                              {option.id}.
                            </strong>

                            {option.text}
                          </span>

                          {correct && (
                            <strong
                              style={{
                                color: "#16803c",
                              }}
                            >
                              Correct answer
                            </strong>
                          )}

                          {chosen && !correct && (
                            <strong
                              style={{
                                color: "#c24141",
                              }}
                            >
                              Your answer
                            </strong>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>

                <div style={{ marginTop: 16 }}>
                  <p className="ll-muted">
                    Your answer:{" "}
                    <strong>
                      {selectedOptionText}
                    </strong>
                  </p>

                  <p className="ll-muted">
                    Correct answer:{" "}
                    <strong>
                      {correctOptionText}
                    </strong>
                  </p>
                </div>

                <div
                  className="ll-explanation"
                  style={{ marginTop: 14 }}
                >
                  <strong>Explanation</strong>

                  <p>{question.explanation}</p>
                </div>
              </div>
            );
          }
        )}
      </>
    );
  }

  // ===================================================
  // LEARNING HISTORY PAGE
  // ===================================================

  function HistoryPage() {
    if (selectedQuiz) {
      return (
        <QuizReviewPage quiz={selectedQuiz} />
      );
    }

    if (selectedRecord) {
      return (
        <>
          <button
            className="ll-text-button ll-back-button"
            onClick={() =>
              setSelectedRecord(null)
            }
          >
            ← Back to learning history
          </button>

          <div className="ll-card ll-history-detail">
            <div className="ll-card-heading">
              <div>
                <span className="ll-muted">
                  {selectedRecord.topic}
                </span>

                <h2>
                  {makeQuizTitle(
                    selectedRecord.question
                  )}
                </h2>
              </div>

              <span
                className={`ll-route-tag ${
                  selectedRecord.route === "LOCAL"
                    ? "local"
                    : "cloud"
                }`}
              >
                {selectedRecord.route} AI
              </span>
            </div>

            <p className="ll-small-muted">
              {formatDate(
                selectedRecord.createdAt
              )}
            </p>

            <div className="ll-history-question">
              <h3>Your question</h3>

              <p>{selectedRecord.question}</p>
            </div>

            <div className="ll-history-answer">
              <h3>AI explanation</h3>

              {selectedRecord.cloudStatus ===
              "pending" ? (
                <p className="ll-pending">
                  Waiting for cloud analysis.
                  Reconnect to the internet to
                  receive the explanation.
                </p>
              ) : (
                <MarkdownContent
                  content={selectedRecord.answer}
                />
              )}
            </div>

            <div className="ll-record-metadata">
              <span>
                Task: {selectedRecord.taskType}
              </span>

              <span>
                Local latency:{" "}
                {selectedRecord.localInferenceTimeMs}{" "}
                ms
              </span>

              <span>
                Cloud latency:{" "}
                {selectedRecord.cloudInferenceTimeMs ??
                  "—"}
                {selectedRecord.cloudInferenceTimeMs !==
                null
                  ? " ms"
                  : ""}
              </span>

              <span>
                Sync: {selectedRecord.syncStatus}
              </span>
            </div>
          </div>
        </>
      );
    }

    return (
      <>
        <SectionHeading
          title="Learning History"
          subtitle="Review your saved questions, AI explanations, and quiz attempts."
        />

        <div className="ll-card ll-history-controls">
          <input
            value={historySearch}
            onChange={(e) =>
              setHistorySearch(e.target.value)
            }
            placeholder="Search questions or topics..."
          />

          <select
            value={historyFilter}
            onChange={(e) =>
              setHistoryFilter(e.target.value)
            }
          >
            <option value="ALL">
              All inference types
            </option>

            <option value="LOCAL">
              Local AI
            </option>

            <option value="CLOUD">
              Cloud AI
            </option>
          </select>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="ll-card ll-empty-state">
            <strong>
              No matching learning records
            </strong>

            <p>
              Try another search or ask your first
              question.
            </p>
          </div>
        ) : (
          <div className="ll-history-list">
            {filteredRecords.map((record) => (
              <button
                key={record.id}
                className="ll-history-card"
                onClick={() => {
                  setSelectedQuiz(null);
                  setSelectedRecord(record);
                }}
              >
                <div className="ll-card-heading">
                  <div>
                    <strong>
                      {makeQuizTitle(
                        record.question
                      )}
                    </strong>

                    <p>{record.topic}</p>
                  </div>

                  <span
                    className={`ll-route-tag ${
                      record.route === "LOCAL"
                        ? "local"
                        : "cloud"
                    }`}
                  >
                    {record.route}
                  </span>
                </div>

                <span className="ll-small-muted">
                  {formatDate(record.createdAt)}
                </span>

                <span className="ll-history-open">
                  View explanation →
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="ll-card ll-quiz-history">
          <div className="ll-card-heading">
            <div>
              <h3>Completed Quizzes</h3>

              <p>
                Your saved quiz attempts and results
              </p>
            </div>
          </div>

          {sortedQuizzes.length === 0 ? (
            <div className="ll-empty-state">
              <strong>
                No completed quizzes yet
              </strong>

              <p>
                Your completed quizzes will appear
                here.
              </p>

              <PrimaryButton
                onClick={() => setPage("quiz")}
              >
                Generate a quiz
              </PrimaryButton>
            </div>
          ) : (
            sortedQuizzes.map((quiz) => {
              const accuracy =
                quiz.totalQuestions
                  ? Math.round(
                      (quiz.score /
                        quiz.totalQuestions) *
                        100
                    )
                  : 0;

              return (
                <div
                  className="ll-quiz-history-row"
                  key={quiz.id}
                >
                  <div>
                    <strong>{quiz.topic}</strong>

                    <p>
                      {formatDate(
                        quiz.completedAt
                      )}
                    </p>

                    <span className="ll-small-muted">
                      {formatStudyDuration(
                        quiz.durationSeconds
                      )}{" "}
                      · {accuracy}% accuracy
                    </span>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                    }}
                  >
                    <strong>
                      {quiz.score}/
                      {quiz.totalQuestions}
                    </strong>

                    <button
                      className="ll-text-button"
                      onClick={() => {
                        setSelectedRecord(null);
                        setSelectedQuiz(quiz);
                      }}
                    >
                      Review →
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </>
    );
  }

  // ===================================================
  // STUDENT APPLICATION LAYOUT
  // ===================================================

  return (
    <div className="ll-app">
      <aside className="ll-sidebar">
        <div className="ll-sidebar-brand">
          <div className="ll-brand">
            LearnLite <span>AI</span>
          </div>

          <p>Learn anywhere. Learn offline.</p>
        </div>

        <div className="ll-nav-label">
          WORKSPACE
        </div>

        <nav className="ll-navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`ll-nav-button ${
                page === item.id ? "active" : ""
              }`}
              onClick={() => {
                setPage(item.id);
                setSelectedRecord(null);
                setSelectedQuiz(null);
                setError("");
              }}
            >
              <span className="ll-nav-icon">
                {item.icon}
              </span>

              {item.label}
            </button>
          ))}
        </nav>

        
      </aside>

      <main className="ll-main">
        <div className="ll-mobile-header">
          <div className="ll-brand">
            LearnLite <span>AI</span>
          </div>

          <span
            className={`ll-network ${
              isOnline ? "online" : "offline"
            }`}
          >
            {isOnline ? "Online" : "Offline"}
          </span>
        </div>

        {page === "dashboard" && Dashboard()}

        {page === "learn" && LearnPage()}

        {page === "quiz" && QuizPage()}

        {page === "history" && <HistoryPage />}

        <footer className="ll-footer">
          LearnLite AI · Offline-first hybrid
          learning assistant
        </footer>
      </main>
    </div>
  );
}
