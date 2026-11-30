
import { doc, setDoc } from "firebase/firestore";
import { auth, cloudDb } from "./firebase";

import {
  getPendingLearningRecords,
  markLearningRecordSynced,
  getPendingLearningSessions,
  markLearningSessionSynced,
  getPendingQuizAttempts,
  markQuizAttemptSynced,
  type LearningRecord,
  type LearningSession,
  type QuizAttempt,
} from "./db";

// ------------------------------------------
// VALIDATE CURRENT USER
// ------------------------------------------

function getCurrentUserId(recordUserId: string): string {
  if (!navigator.onLine) {
    throw new Error("No internet connection available.");
  }

  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please log in before synchronizing data.");
  }

  if (recordUserId !== user.uid) {
    throw new Error("You cannot synchronize another user's data.");
  }

  return user.uid;
}

// ------------------------------------------
// SYNC ONE LEARNING RECORD
// ------------------------------------------

export async function syncLearningRecord(
  record: LearningRecord
): Promise<void> {
  const uid = getCurrentUserId(record.userId);

  await setDoc(
    doc(cloudDb, "users", uid, "learningRecords", record.id),
    {
      ...record,
      userId: uid,
      syncStatus: "synced",
      syncedAt: new Date().toISOString(),
    }
  );

  // Mark local record synced only after Firestore succeeds.
  await markLearningRecordSynced(uid, record.id);
}

// ------------------------------------------
// SYNC ONE LEARNING SESSION
// ------------------------------------------

export async function syncLearningSession(
  session: LearningSession
): Promise<void> {
  const uid = getCurrentUserId(session.userId);

  await setDoc(
    doc(cloudDb, "users", uid, "learningSessions", session.id),
    {
      ...session,
      userId: uid,
      syncStatus: "synced",
      syncedAt: new Date().toISOString(),
    }
  );

  await markLearningSessionSynced(uid, session.id);
}

// ------------------------------------------
// SYNC ONE QUIZ ATTEMPT
// ------------------------------------------

export async function syncQuizAttempt(
  attempt: QuizAttempt
): Promise<void> {
  const uid = getCurrentUserId(attempt.userId);

  await setDoc(
    doc(cloudDb, "users", uid, "quizAttempts", attempt.id),
    {
      ...attempt,
      userId: uid,
      syncStatus: "synced",
      syncedAt: new Date().toISOString(),
    }
  );

  await markQuizAttemptSynced(uid, attempt.id);
}

// ------------------------------------------
// SYNC PENDING LEARNING RECORDS
// ------------------------------------------

export async function syncPendingLearningRecords(): Promise<number> {
  if (!navigator.onLine) return 0;

  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please log in before synchronizing data.");
  }

  const records = await getPendingLearningRecords(user.uid);
  let syncedCount = 0;

  for (const record of records) {
    try {
      await syncLearningRecord(record);
      syncedCount++;
    } catch (error) {
      console.error(
        `Failed to synchronize learning record ${record.id}:`,
        error
      );
    }
  }

  return syncedCount;
}

// ------------------------------------------
// SYNC PENDING LEARNING SESSIONS
// ------------------------------------------

export async function syncPendingLearningSessions(): Promise<number> {
  if (!navigator.onLine) return 0;

  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please log in before synchronizing data.");
  }

  const sessions = await getPendingLearningSessions(user.uid);
  let syncedCount = 0;

  for (const session of sessions) {
    try {
      await syncLearningSession(session);
      syncedCount++;
    } catch (error) {
      console.error(
        `Failed to synchronize learning session ${session.id}:`,
        error
      );
    }
  }

  return syncedCount;
}

// ------------------------------------------
// SYNC PENDING QUIZ ATTEMPTS
// ------------------------------------------

export async function syncPendingQuizAttempts(): Promise<number> {
  if (!navigator.onLine) return 0;

  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please log in before synchronizing data.");
  }

  const attempts = await getPendingQuizAttempts(user.uid);
  let syncedCount = 0;

  for (const attempt of attempts) {
    try {
      await syncQuizAttempt(attempt);
      syncedCount++;
    } catch (error) {
      console.error(
        `Failed to synchronize quiz attempt ${attempt.id}:`,
        error
      );
    }
  }

  return syncedCount;
}

// ------------------------------------------
// SYNC ALL PENDING DATA
// ------------------------------------------

export interface SyncResult {
  learningRecords: number;
  learningSessions: number;
  quizAttempts: number;
  total: number;
}

export async function syncAllPendingData(): Promise<SyncResult> {
  const result: SyncResult = {
    learningRecords: 0,
    learningSessions: 0,
    quizAttempts: 0,
    total: 0,
  };

  if (!navigator.onLine) {
    return result;
  }

  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please log in before synchronizing data.");
  }

  result.learningRecords = await syncPendingLearningRecords();
  result.learningSessions = await syncPendingLearningSessions();
  result.quizAttempts = await syncPendingQuizAttempts();

  result.total =
    result.learningRecords +
    result.learningSessions +
    result.quizAttempts;

  return result;
}
