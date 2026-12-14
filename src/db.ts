
export type InferenceRoute = "LOCAL" | "CLOUD";

export type CloudStatus =
  | "not_required"
  | "pending"
  | "completed"
  | "failed";

export type SyncStatus = "pending" | "synced";

// ------------------------------------------
// 1. LEARNING RECORD
// ------------------------------------------

export interface LearningRecord {
  id: string;
  userId: string;
  question: string;
  answer: string;
  topic: string;
  taskType: string;
  route: InferenceRoute;
  routingReason: string;
  localInferenceTimeMs: number;
  cloudInferenceTimeMs: number | null;
  cloudStatus: CloudStatus;
  createdAt: string;
  syncStatus: SyncStatus;
}

type LearningRecordUpdates = Partial<
  Omit<LearningRecord, "id" | "userId">
>;

// ------------------------------------------
// 2. LEARNING SESSION
// ------------------------------------------

export interface LearningSession {
  id: string;
  userId: string;
  startedAt: string;
  endedAt: string | null;
  lastActivityAt: string;
  durationSeconds: number;
  activityDate: string;
  syncStatus: SyncStatus;
}

export type LearningSessionUpdates = Partial<
  Omit<LearningSession, "id" | "userId">
>;

// ------------------------------------------
// 3. QUIZ ATTEMPTS
// ------------------------------------------

export interface QuizOption {
  id: string;
  text: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: QuizOption[];
  correctAnswer: string;
  explanation: string;
}

export interface QuizAnswer {
  questionId: string;
  selectedAnswer: string | null;
  isCorrect: boolean;
}

export interface QuizAttempt {
  id: string;
  userId: string;
  topic: string;
  questions: QuizQuestion[];
  answers: QuizAnswer[];
  score: number;
  totalQuestions: number;
  startedAt: string;
  completedAt: string;
  durationSeconds: number;
  syncStatus: SyncStatus;
}

export type QuizAttemptUpdates = Partial<
  Omit<QuizAttempt, "id" | "userId">
>;

// ------------------------------------------
// 4. QUESTION QUEUE
// ------------------------------------------

export type QuestionQueueStatus =
  | "waiting"
  | "processing"
  | "completed"
  | "failed";

export interface QueuedQuestion {
  id: string;
  userId: string;

  // Groups questions submitted together.
  batchId: string;

  question: string;

  status: QuestionQueueStatus;

  // Selected when the question starts processing.
  route: InferenceRoute | null;

  answer: string;
  error: string;

  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export type QueuedQuestionUpdates = Partial<
  Omit<QueuedQuestion, "id" | "userId">
>;

// ------------------------------------------
// DATABASE CONFIGURATION
// ------------------------------------------

const DB_NAME = "EdgePilotDB";
const DB_VERSION = 6;

const LEARNING_STORE = "learningRecords";
const SESSION_STORE = "learningSessions";
const QUIZ_STORE = "quizAttempts";
const QUEUE_STORE = "questionQueue";

const USER_INDEX = "userId";

// ------------------------------------------
// OPEN DATABASE
// ------------------------------------------

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      const transaction = request.transaction;

      if (!transaction) return;

      // Remove the old support-ticket store if present.
      if (db.objectStoreNames.contains("tickets")) {
        db.deleteObjectStore("tickets");
      }

      // Create or reuse learning records.
      let learningStore: IDBObjectStore;

      if (!db.objectStoreNames.contains(LEARNING_STORE)) {
        learningStore = db.createObjectStore(LEARNING_STORE, {
          keyPath: "id",
        });
      } else {
        learningStore = transaction.objectStore(LEARNING_STORE);
      }

      if (!learningStore.indexNames.contains(USER_INDEX)) {
        learningStore.createIndex(USER_INDEX, USER_INDEX, {
          unique: false,
        });
      }

      // Create or reuse learning sessions.
      let sessionStore: IDBObjectStore;

      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        sessionStore = db.createObjectStore(SESSION_STORE, {
          keyPath: "id",
        });
      } else {
        sessionStore = transaction.objectStore(SESSION_STORE);
      }

      if (!sessionStore.indexNames.contains(USER_INDEX)) {
        sessionStore.createIndex(USER_INDEX, USER_INDEX, {
          unique: false,
        });
      }

      // Create or reuse quiz attempts.
      let quizStore: IDBObjectStore;

      if (!db.objectStoreNames.contains(QUIZ_STORE)) {
        quizStore = db.createObjectStore(QUIZ_STORE, {
          keyPath: "id",
        });
      } else {
        quizStore = transaction.objectStore(QUIZ_STORE);
      }

      if (!quizStore.indexNames.contains(USER_INDEX)) {
        quizStore.createIndex(USER_INDEX, USER_INDEX, {
          unique: false,
        });
      }

      // Create or reuse the question queue.
      let queueStore: IDBObjectStore;

      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        queueStore = db.createObjectStore(QUEUE_STORE, {
          keyPath: "id",
        });
      } else {
        queueStore = transaction.objectStore(QUEUE_STORE);
      }

      if (!queueStore.indexNames.contains(USER_INDEX)) {
        queueStore.createIndex(USER_INDEX, USER_INDEX, {
          unique: false,
        });
      }
    };

    request.onsuccess = () => {
      const db = request.result;

      db.onversionchange = () => {
        db.close();
      };

      resolve(db);
    };

    request.onerror = () => {
      reject(request.error);
    };

    request.onblocked = () => {
      reject(
        new Error(
          "Database upgrade is blocked. Close other LearnLite AI tabs and try again."
        )
      );
    };
  });
}

// ------------------------------------------
// VALIDATE USER ID
// ------------------------------------------

function validateUserId(userId: string): void {
  if (!userId || !userId.trim()) {
    throw new Error("A valid signed-in user ID is required.");
  }
}

// ------------------------------------------
// GENERIC DATABASE HELPERS
// ------------------------------------------

type StoredRecord = {
  id: string;
  userId: string;
};

function saveUserRecord<T extends StoredRecord>(
  storeName: string,
  record: T
): Promise<void> {
  validateUserId(record.userId);

  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);

        const request = store.get(record.id);

        request.onsuccess = () => {
          const existing = request.result as T | undefined;

          // Prevent overwriting another user's record.
          if (existing && existing.userId !== record.userId) {
            transaction.abort();
            return;
          }

          store.put(record);
        };

        transaction.oncomplete = () => {
          db.close();
          resolve();
        };

        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };

        transaction.onabort = () => {
          db.close();
          reject(
            transaction.error ||
              new Error("Unable to save this user's record.")
          );
        };
      })
  );
}

function getUserRecords<T extends StoredRecord>(
  storeName: string,
  userId: string
): Promise<T[]> {
  validateUserId(userId);

  return openDatabase().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const transaction = db.transaction(storeName, "readonly");

        const request = transaction
          .objectStore(storeName)
          .index(USER_INDEX)
          .getAll(IDBKeyRange.only(userId));

        request.onsuccess = () => {
          resolve(request.result as T[]);
        };

        transaction.oncomplete = () => {
          db.close();
        };

        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };

        transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      })
  );
}

function updateUserRecord<T extends StoredRecord>(
  storeName: string,
  userId: string,
  id: string,
  updates: Partial<Omit<T, "id" | "userId">>
): Promise<void> {
  validateUserId(userId);

  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);

        const request = store.get(id);

        request.onsuccess = () => {
          const existing = request.result as T | undefined;

          if (!existing || existing.userId !== userId) {
            transaction.abort();
            return;
          }

          store.put({
            ...existing,
            ...updates,
            id: existing.id,
            userId: existing.userId,
          });
        };

        transaction.oncomplete = () => {
          db.close();
          resolve();
        };

        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };

        transaction.onabort = () => {
          db.close();
          reject(
            transaction.error ||
              new Error("Record update was not authorized.")
          );
        };
      })
  );
}

function markUserRecordSynced(
  storeName: string,
  userId: string,
  id: string
): Promise<void> {
  return updateUserRecord(
    storeName,
    userId,
    id,
    { syncStatus: "synced" } as never
  );
}

function getPendingUserRecords<
  T extends StoredRecord & { syncStatus: SyncStatus }
>(
  storeName: string,
  userId: string
): Promise<T[]> {
  return getUserRecords<T>(storeName, userId).then((records) =>
    records.filter((record) => record.syncStatus === "pending")
  );
}

function deleteUserRecord(
  storeName: string,
  userId: string,
  id: string
): Promise<void> {
  validateUserId(userId);

  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);

        const request = store.get(id);

        request.onsuccess = () => {
          const record = request.result as StoredRecord | undefined;

          if (record && record.userId === userId) {
            store.delete(id);
          }
        };

        transaction.oncomplete = () => {
          db.close();
          resolve();
        };

        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };

        transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      })
  );
}

function clearUserRecords(
  storeName: string,
  userId: string
): Promise<void> {
  validateUserId(userId);

  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);

        const request = store
          .index(USER_INDEX)
          .getAllKeys(IDBKeyRange.only(userId));

        request.onsuccess = () => {
          for (const key of request.result) {
            store.delete(key);
          }
        };

        transaction.oncomplete = () => {
          db.close();
          resolve();
        };

        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };

        transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      })
  );
}

// ------------------------------------------
// LEARNING RECORD FUNCTIONS
// ------------------------------------------

export async function saveLearningRecord(
  record: LearningRecord
): Promise<void> {
  return saveUserRecord(LEARNING_STORE, record);
}

export async function getAllLearningRecords(
  userId: string
): Promise<LearningRecord[]> {
  const records = await getUserRecords<LearningRecord>(
    LEARNING_STORE,
    userId
  );

  return records.sort(
    (a, b) =>
      new Date(b.createdAt).getTime() -
      new Date(a.createdAt).getTime()
  );
}

export async function getPendingLearningRecords(
  userId: string
): Promise<LearningRecord[]> {
  return getPendingUserRecords<LearningRecord>(
    LEARNING_STORE,
    userId
  );
}

export async function getPendingCloudRequests(
  userId: string
): Promise<LearningRecord[]> {
  const records = await getAllLearningRecords(userId);

  return records.filter(
    (record) =>
      record.route === "CLOUD" &&
      record.cloudStatus === "pending"
  );
}

export async function updateLearningRecord(
  userId: string,
  id: string,
  updates: LearningRecordUpdates
): Promise<void> {
  return updateUserRecord(
    LEARNING_STORE,
    userId,
    id,
    updates
  );
}

export async function markLearningRecordSynced(
  userId: string,
  id: string
): Promise<void> {
  return markUserRecordSynced(
    LEARNING_STORE,
    userId,
    id
  );
}

export async function deleteLearningRecord(
  userId: string,
  id: string
): Promise<void> {
  return deleteUserRecord(LEARNING_STORE, userId, id);
}

export async function clearLearningHistory(
  userId: string
): Promise<void> {
  return clearUserRecords(LEARNING_STORE, userId);
}

// ------------------------------------------
// LEARNING SESSION FUNCTIONS
// ------------------------------------------

export async function saveLearningSession(
  session: LearningSession
): Promise<void> {
  return saveUserRecord(SESSION_STORE, session);
}

export async function getAllLearningSessions(
  userId: string
): Promise<LearningSession[]> {
  const sessions = await getUserRecords<LearningSession>(
    SESSION_STORE,
    userId
  );

  return sessions.sort(
    (a, b) =>
      new Date(b.startedAt).getTime() -
      new Date(a.startedAt).getTime()
  );
}

export async function getPendingLearningSessions(
  userId: string
): Promise<LearningSession[]> {
  return getPendingUserRecords<LearningSession>(
    SESSION_STORE,
    userId
  );
}

export async function updateLearningSession(
  userId: string,
  id: string,
  updates: LearningSessionUpdates
): Promise<void> {
  return updateUserRecord(
    SESSION_STORE,
    userId,
    id,
    updates
  );
}

export async function markLearningSessionSynced(
  userId: string,
  id: string
): Promise<void> {
  return markUserRecordSynced(
    SESSION_STORE,
    userId,
    id
  );
}

export async function deleteLearningSession(
  userId: string,
  id: string
): Promise<void> {
  return deleteUserRecord(SESSION_STORE, userId, id);
}

// ------------------------------------------
// QUIZ ATTEMPT FUNCTIONS
// ------------------------------------------

export async function saveQuizAttempt(
  attempt: QuizAttempt
): Promise<void> {
  return saveUserRecord(QUIZ_STORE, attempt);
}

export async function getAllQuizAttempts(
  userId: string
): Promise<QuizAttempt[]> {
  const attempts = await getUserRecords<QuizAttempt>(
    QUIZ_STORE,
    userId
  );

  return attempts.sort(
    (a, b) =>
      new Date(b.completedAt).getTime() -
      new Date(a.completedAt).getTime()
  );
}

export async function getPendingQuizAttempts(
  userId: string
): Promise<QuizAttempt[]> {
  return getPendingUserRecords<QuizAttempt>(
    QUIZ_STORE,
    userId
  );
}

export async function updateQuizAttempt(
  userId: string,
  id: string,
  updates: QuizAttemptUpdates
): Promise<void> {
  return updateUserRecord(
    QUIZ_STORE,
    userId,
    id,
    updates
  );
}

export async function markQuizAttemptSynced(
  userId: string,
  id: string
): Promise<void> {
  return markUserRecordSynced(
    QUIZ_STORE,
    userId,
    id
  );
}

export async function deleteQuizAttempt(
  userId: string,
  id: string
): Promise<void> {
  return deleteUserRecord(QUIZ_STORE, userId, id);
}

// ------------------------------------------
// QUESTION QUEUE FUNCTIONS
// ------------------------------------------

export async function saveQueuedQuestion(
  question: QueuedQuestion
): Promise<void> {
  return saveUserRecord(QUEUE_STORE, question);
}

export async function getAllQueuedQuestions(
  userId: string
): Promise<QueuedQuestion[]> {
  const questions = await getUserRecords<QueuedQuestion>(
    QUEUE_STORE,
    userId
  );

  return questions.sort(
    (a, b) =>
      new Date(a.createdAt).getTime() -
      new Date(b.createdAt).getTime()
  );
}

export async function updateQueuedQuestion(
  userId: string,
  id: string,
  updates: QueuedQuestionUpdates
): Promise<void> {
  return updateUserRecord(
    QUEUE_STORE,
    userId,
    id,
    updates
  );
}

export async function deleteQueuedQuestion(
  userId: string,
  id: string
): Promise<void> {
  return deleteUserRecord(QUEUE_STORE, userId, id);
}
